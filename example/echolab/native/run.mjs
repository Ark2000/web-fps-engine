import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {Platform,enablePhysicalPixels,saveDir} from './platform.mjs'
import {openGPU} from './gpu.mjs'
import {Renderer} from './renderer.mjs'
import {Capture} from './capture.mjs'
import {benchmark} from './benchmark.mjs'
import {yieldFrame} from './metrics.mjs'
import {attachPad} from './pad.mjs'
import {windowInfo,settle,toggleMode} from './window.mjs'

export function optionsFor(args){
  const options={}
  for(const n of ['benchmark','throughput','hidden','window','silent','stats','shots','vsync','probe','help','extra'])options[n]={type:'boolean'}
  for(const n of ['width','height','seconds','warmup','repeat','out','expect','adapter','backend','scene','display','frames'])options[n]={type:'string'}
  const {values:v}=parseArgs({args,options})
  const positive=(key,fallback,cap)=>{
    const x=Number(v[key]??fallback)
    if(!Number.isFinite(x)||x<=0||x>cap)throw Error('Invalid option '+key)
    return x
  }
  const bench=v.benchmark||v.throughput
  return {...v,benchmark:!!bench,isolated:!!(bench||v.probe||v.frames),
    fullscreen:!v.window&&!v.throughput&&!v.hidden,
    width:Math.round(positive('width',bench?1920:1440,8192)),
    height:Math.round(positive('height',bench?1080:900,8192)),
    seconds:positive('seconds',10,180),repeat:Math.floor(positive('repeat',1,20)),warmup:positive('warmup',1.5,30),
    out:path.resolve(v.out||path.join(saveDir,'runs',new Date().toISOString().replace(/[:.]/g,'-'))),
    frames:v.frames?positive('frames',1,10000000):Infinity,
    display:Number(v.display||0),
  }
}
export async function openSession(options) {
  const started=performance.now()
  enablePhysicalPixels()
  const sdl=options.throughput?null:(await import('@kmamal/sdl')).default
  const desktop=sdl?.video.displays[options.display]
  if(sdl&&!desktop)throw Error('Display unavailable')
  const display=desktop?{name:desktop.name,hz:desktop.frequency,...desktop.geometry}:null
  const host=await openGPU({adapter:options.adapter,expect:options.expect,backend:options.backend})
  let win,screen,dest,r,g,measure,detachPad,closed=false,resizing=false
  const windowed={}
  const vsync=options.vsync?'fifo':'immediate'
  const cleanup=async()=>{
    detachPad?.()
    if(g) {
      g.input.unlock()
      await g.sound.engine?.ctx.close().catch(()=>{})
    }
    await host.device.queue.onSubmittedWorkDone().catch(()=>{})
    r?.dispose()
    dest?.dispose()
    host.dispose()
    if(win&&!win.destroyed)win.destroy()
  }
  try{
    const width=options.fullscreen?display.width:options.width
    const height=options.fullscreen?display.height:options.height
    if(options.fullscreen&&options.benchmark&&(width!==options.width||height!==options.height))
      throw Error('Fullscreen desktop '+width+'x'+height+' does not match requested '+options.width+'x'+options.height)
    console.log('Device',JSON.stringify(host.info),'display',JSON.stringify(display))
    if(options.probe){await cleanup();return}
    const platform=new Platform({width,height,isolated:options.isolated,silent:options.silent})
    const api=await import('./lab.bundle.mjs')
    g=await api.createLab(platform)
    if(options.stats)platform.stats=true
    // The render targets are allocated at the physical swapchain size.
    // Prepare all level resources before exposing the application window.
    r=await Renderer.create(host,api,g,'bgra8unorm')
    if(!sdl)dest=new Capture(host.device,width,height,'bgra8unorm')
    else{
      win=sdl.video.createWindow({title:'回声实验室    /    ECHO LAB   ·   07',display:desktop,webgpu:true,
        width,height,
        fullscreen:options.fullscreen,visible:!options.hidden,skipTaskbar:!!options.hidden,resizable:!options.benchmark})
      measure=windowInfo(win)
      if(!options.hidden)console.log('Client',JSON.stringify(await settle(sdl,win,measure,display,options.fullscreen)))
      if(win.pixelWidth!==width||win.pixelHeight!==height){
        if(options.benchmark)throw Error('Incorrect window size '+win.pixelWidth+'x'+win.pixelHeight)
        platform.resize(win.pixelWidth,win.pixelHeight)
        g.o.engine.system.resize(innerWidth,innerHeight)
        r.resize(innerWidth,innerHeight)
      }
      screen=host.surface(win,vsync)
      if(screen.getPreferredFormat()!==r.format)throw Error('Unexpected swapchain format '+screen.getPreferredFormat())
      if(options.benchmark){
        win.on('close',()=>{closed=true})
        win.on('keyDown',e=>{if(e.scancode===41)closed=true})
        win.on('resize',()=>{if(win.pixelWidth!==width||win.pixelHeight!==height)closed=true})
      }else {
        detachPad=attachPad(sdl.controller,g)
        platform.attach(win,{
          close(){closed=true},
          fullscreen(){toggleMode(win,windowed);resizing=true},
          resize(){resizing=true},
          escape(){if(g.top==='title'){closed=true;return true}return false},
          blur(){platform.doc.hidden=true;platform.doc.visibilityState='hidden'},
          focus(){platform.doc.hidden=false;platform.doc.visibilityState='visible'},
        })
      }
    }
    const session={game:g,renderer:r,api,platform,host,started,display,vsync,window:win,screen,dest,measure,
      get width(){return r.w},get height(){return r.h},
      alive:()=>!closed&&!win?.destroyed,
      async rescale(){
        if(!resizing || !win || win.minimized || !win.pixelWidth || !win.pixelHeight)return
        resizing=false
        await host.device.queue.onSubmittedWorkDone()
        screen.resize()
        platform.resize(win.pixelWidth,win.pixelHeight)
        g.o.engine.system.resize(innerWidth,innerHeight)
        r.resize(innerWidth,innerHeight)
      },
      output(){
        if(!screen)return dest.view
        const texture=screen.getCurrentTexture()
        if(texture.width!==r.w||texture.height!==r.h)throw Error('Swapchain and scene size diverged')
        return texture.createView()
      },
      submit(){screen?.swap()},
      cleanup,
    }
    console.log("EchoLab ready",width,height)
    return session
  }catch(e){await cleanup();throw e}
}
export async function play(session,options){
  const {game:g,renderer,platform,host,window}=session
  let last=performance.now(),frames=0
  while(session.alive() && frames<options.frames) {
    if(window?.minimized){
      await new Promise(r=>setTimeout(r,80));last=performance.now();continue
    }
    await session.rescale()
    if(!session.alive())break
    const now=performance.now(),dt=Math.min(.1,Math.max(.00001,(now-last)/1000))
    last=now
    platform.readMouse()
    g.frame(dt,g.now+dt)
    renderer.draw(session.output,dt,g.now)
    session.submit()
    host.check()
    frames++
    await yieldFrame()
  }
  if(!options.isolated)g.checkpoint()
}
async function main(){
  const options=optionsFor(process.argv.slice(2))
  if(options.help){console.log('Echo Lab [--window --width 1440 --height 900] [--vsync] [--stats] [--benchmark | --throughput] [--seconds 10 --repeat 3 --out directory]');return}
  const session=await openSession(options)
  if(!session)return
  try{
    if(options.benchmark)await benchmark(session,options)
    else await play(session,options)
    session.host.check()
  }finally{await session.cleanup()}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().then(()=>process.exit(0)).catch(e=>{
  console.error(e)
  if(e.message==='Replay interrupted')process.exit(2)
  try{fs.mkdirSync(saveDir,{recursive:true});fs.writeFileSync(path.join(saveDir,'error.log'),new Date().toISOString()+'\n'+e.stack)}catch{}
  process.exit(1)
})
