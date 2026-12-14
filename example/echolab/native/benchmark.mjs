import { performance } from 'node:perf_hooks'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { Trace,yieldFrame,profile1080,profile1600,meetsBudget } from './metrics.mjs'
import { runExercises } from './exercise.mjs'
import { matchesDesktop,awaitForeground } from './window.mjs'
import { Capture } from './capture.mjs'
import { writeFileSync,mkdirSync } from 'node:fs'

const toRad=Math.PI
export const stages=[
  {id:'cabinet',pose:[4.427,.565,toRad-.53547,-.10,true],sweep:112,tilt:43,actor:true},
  {id:'laboratory',pose:[.28,3.357,.074,-.042],sweep:535,tilt:60,strafe:true},
  {id:'flashlight',pose:[.14,2.855,.18,-.061],sweep:465,tilt:64,strafe:true,mode:'torch',open:true},
  {id:'lantern',pose:[.26,2.21,.12,-.09],sweep:339,tilt:88,strafe:true,mode:'lantern',open:true,blackout:true},
  {id:'lighter',pose:[.18,-6.56,.47,-.13],sweep:374,tilt:68,strafe:true,mode:'lighter',open:true,blackout:true},
  {id:'passage',pose:[.32,-7.8,2.86,-.08],sweep:221,tilt:74,strafe:true,mode:'torch',open:true,actor:true},
]
export const inputs=['../template/src/gpu-shared.mjs','lab.bundle.mjs','world.wgsl','post.wgsl','mirror.mjs','gpu.mjs','lights.mjs','post.mjs','resources.mjs','renderer.mjs',
    'run.mjs','benchmark.mjs','metrics.mjs','platform.mjs','events.mjs','packets.mjs','occlusion.mjs','window.mjs','exercise.mjs','slices.mjs','split.mjs','lightmap.mjs','hud.mjs','pad.mjs','capture.mjs','timer.mjs','save-dialog.mjs','package.json']
export function fingerprint() {
  const h=createHash('sha256')
  for(const file of inputs)h.update(file).update(fs.readFileSync(new URL(file,import.meta.url)))
  return h.digest('hex')
}

export function prepare(g,stage) {
  g.input.releaseAll()
  g.start(true)
  if(stage.open) {
    Object.assign(g.s.progress,{door:1,unlocked:true,fuse:true,power:true,radio:true})
    g.slidingDoor.target=g.slidingDoor.value=1
  }
  const [x,z,yaw,pitch,crouch=false]=stage.pose
  g.place({x,z,yaw,pitch,crouch})
  g.s.blackout=!!stage.blackout
  if(stage.mode)g.equip(stage.mode)
  if(stage.actor){
    if(stage.id==='cabinet')g.threat.spawn(-.48,3.07,120)
    else g.threat.spawn(-.59,-3.27,120)
    g.threat.ai.yaw=stage.id==='cabinet'?2:Math.PI
  }
  g.o.pipeline.autoExposure.reset()
  for(let i=0;i<45;i++)g.frame(1/60,g.now+1/60)
  if(!g.input.locked)throw Error('Replay needs captured mouse input')
}
function shotPosition(g){
  const c=g.o.camera
  return [c.position.x,c.position.y,c.position.z,g.fp.state.yaw,g.fp.state.pitch].map(x=>+x.toFixed(4))
}

function replay(ui,stage) {
  let mx=0,my=0,held=null
  return elapsed=>{
    const t=elapsed*1.63
    const x=stage.sweep*Math.sin(t),y=stage.tilt*Math.sin(.7*t)
    ui.pointer('move',innerWidth*.5,innerHeight*.5,0,x-mx,y-my)
    mx=x;my=y
    if(stage.strafe){
      const key=Math.sin(t*2+.22)>0?'KeyD':'KeyA'
      if(key!==held){
        if(held)ui.key(held,false)
        held=key;ui.key(key)
      }
    }
  }
}

export async function benchmark(session,options) {
  const {host,game:g,renderer:r,platform:ui,screen,window,output,submit,alive}=session
  const {device}=host
  const out=options.out
  mkdirSync(out,{recursive:true})
  const live=!!screen && !options.hidden
  let foregroundWaitMs=0
  if(live&&window.fullscreen&&!session.measure.foreground()){
    console.log('Ready. Select the Echo Lab window to start the fullscreen test.')
    g.frame(1/60,g.now+1/60)
    const ctx=ui.hud.getContext('2d'),w=session.width,h=session.height
    ctx.save()
    ctx.fillStyle='#0d1819'
    ctx.fillRect(0,h/2-49,w,98)
    ctx.textBaseline='middle';ctx.textAlign='center'
    ctx.font='bold 23px "Microsoft YaHei UI", sans-serif'
    ctx.fillStyle='#ffd299'
    ctx.fillText('请切回游戏窗口，自动开始全屏测试。Esc 退出',w/2,h/2)
    ctx.restore()
    ui.hudRevision++
    r.draw(output,1/60,g.now)
    submit()
    ui.hudKey=null
    foregroundWaitMs=await awaitForeground(session)
  }
  const active=stages.filter(s=>!options.scene||options.scene.split(',').includes(s.id))
  if(!active.length)throw Error('Select a test scene')
  const sizes={output:[session.width,session.height],scene:[r.main.hdr.width,r.main.hdr.height],depth:[r.main.depth.width,r.main.depth.height],
    mirror:[r.mirror.hdr.width,r.mirror.hdr.height],format:r.format,hdr:r.main.hdr.format,scale:1,dynamicResolution:false,upscaler:false}
  const mode=!screen?'offscreen':options.hidden?'hidden-swapchain':window.fullscreen?'fullscreen':'windowed'
  const legacy=session.width===profile1600.width&&session.height===profile1600.height
  const {width,height,target}=legacy?profile1600:profile1080
  const dimensions=[width,height]
  const report={build:fingerprint(),time:new Date().toISOString(),machine:os.hostname(),cpu:os.cpus()[0].model,node:process.version,
    gpu:host.info,display:session.display,client:session.measure?.(),mode,presentMode:screen?session.vsync:null,sizes,settings:g.settings,
    seconds:options.seconds,warmup:options.warmup,rawTimestamps:host.timestamps,foregroundWaitMs,focusCheck:'GetForegroundWindow',
    target,dimensions,mirrorEveryFrame:true,mirrorPolicy:'geometry, or adjacent depth reprojection on auto under load',
    loadingMs:Math.round(performance.now()-session.started),bake:r.bake,phases:[]}
  console.log('Run',report.build,report.mode,report.gpu.device,report.sizes)
  const capture=options.shots?new Capture(device,session.width,session.height,r.format):null
  for(let run=1;run<=options.repeat;run++)for(const stage of active) {
    const name=String(run).padStart(2,'0')+'-'+stage.id
    prepare(g,stage)
    if(!g.sound.engine)throw Error('Audio graph inactive')
    const audio={state:g.sound.engine.ctx.state,rate:g.sound.engine.ctx.sampleRate,sink:options.silent?'silent':'hardware'}
    const trace=new Trace(host,options.seconds,target)
    const renderOpts={ts:trace.ts,finish:trace.finish}
    let pending=null
    const late=()=>{
      if(!screen){
        const next=device.queue.onSubmittedWorkDone()
        const wait=pending
        pending=next
        return wait
      }
    }
    await device.queue.onSubmittedWorkDone()
    const warm=performance.now()
    let last=warm-8,i=0
    do {
      const now=performance.now()
      const dt=Math.max(.00001,Math.min(.1,(now-last)/1000))
      last=now
      g.frame(dt,g.now+dt)
      r.draw(output,dt,g.now)
      submit()
      const wait=late()
      if(wait)await wait
      await yieldFrame()
      host.check()
      if(!alive())throw Error('Replay interrupted')
    }while(++i<8||performance.now()-warm<options.warmup*1000)
    await device.queue.onSubmittedWorkDone()
    const warmMs=performance.now()-warm
    if(capture && run===1){
      r.draw(capture.view,1/120,g.now)
      // Keep the starting pose on a private target. A CPU PNG encode
      // between warmup and timing would leave the device idle.
      await device.queue.onSubmittedWorkDone()
    }
    const startPose=shotPosition(g)
    const rawStart=r.stats.worldFrames
    const driver=replay(ui,stage)
    const audioAt=g.sound.engine.ctx.currentTime
    const clock=g.s.elapsed
    const aeStart=g.o.pipeline.autoExposure.snapshot().samples
    const measuredAt=Date.now()
    const start=performance.now()
    last=start-4
    let focused=0
    do {
      const now=performance.now()
      const dt=Math.max(.00001,Math.min(.1,(now-last)/1000))
      last=now
      driver((now-start)/1000)
      g.frame(dt,g.now+dt)
      const sim=performance.now()
      if(g.top || g.s.kit.mode!==(stage.mode??'none'))throw Error('Unexpected gameplay state '+g.top+' '+g.s.kit.mode)
      const target=output
      const stats=r.draw(target,dt,g.now,renderOpts)
      const render=performance.now()
      submit()
      trace.frame(now,sim,render,performance.now(),stats)
      if(live&&session.measure.foreground())focused++
      const wait=late()
      if(wait)await wait
      await yieldFrame()
      host.check()
      if(!alive())throw Error('Replay interrupted')
    }while(performance.now()-start<options.seconds*1000)
    await device.queue.onSubmittedWorkDone()
    const end=performance.now()
    const audioDelta=g.sound.engine.ctx.currentTime-audioAt
    const ae=g.o.pipeline.autoExposure.snapshot()
    const worldFrames=r.stats.worldFrames-rawStart
    if(worldFrames!==trace.count)throw Error('Every measured frame must advance and draw the world')
    if(ae.error)throw Error(ae.error)
    const {result,trace:columns}=await trace.report(end)
    trace.dispose()
    if(capture&&run===1)await capture.save(path.join(out,stage.id+'.png'))
    host.check()
    const phase={name,client:session.measure?.(),id:stage.id,mode:g.s.kit.mode,blackout:g.s.blackout,startPose,endPose:shotPosition(g),
      measuredAt,gameSeconds:g.s.elapsed-clock,worldFrames,focused,exposureReadings:ae.samples-aeStart,audio:{...audio,seconds:audioDelta},
      warmMs,warmFrames:i,...result}
    report.phases.push(phase)
    console.log(name,phase.fps,'fps, p99',phase.p99ms,'ms, min 1s',phase.worstSecond,'GPU',phase.summary.gpuMs?.mean,'CPU',phase.summary.cpuMs.mean,'draws',Math.round(phase.summary.draws.mean))
    writeFileSync(path.join(out,name+'.json'),JSON.stringify({build:report.build,phase,columns}))
    writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2))
  }
  if(options.extra&&screen)report.exercises=await runExercises(session,report,options,capture)
  const phases=report.phases
  report.frames=phases.reduce((a,p)=>a+p.frames,0)
  report.ms=phases.reduce((a,p)=>a+p.ms,0)
  report.fps=1000*report.frames/report.ms
  report.minSceneFps=Math.min(...phases.map(p=>p.fps))
  report.minSecondFps=Math.min(...phases.map(p=>p.worstSecond??0))
  const exercises=report.exercises||[]
  const acceptedDevice=!legacy||(/5060/i.test(host.info.device+' '+host.info.description)&&report.gpu.vendor==='nvidia')
  const all=[...phases,...exercises]
  report.eligible=mode==='fullscreen' && acceptedDevice && report.presentMode==='immediate'
    && !host.info.isFallbackAdapter && host.info.backend==='d3d12' && report.seconds>=8
    && active.length===stages.length && !sizes.upscaler && !sizes.dynamicResolution && sizes.scale===1
    && [sizes.output,sizes.scene,sizes.depth].every(([w,h])=>w===dimensions[0]&&h===dimensions[1]) && !options.silent
    && matchesDesktop(report.client,report.display) && report.client.focused && report.rawTimestamps
    && all.every(p=>matchesDesktop(p.client,report.display)&&p.client.focused&&p.focused>=p.frames*.99)
    && phases.every(p=>p.audio.seconds>0&&p.exposureReadings>0&&p.worldFrames===p.frames
      && p.gameSeconds>p.ms*.0009 && p.summary.gpuMs?.mean>0)
  const onBudget=p=>meetsBudget(p,target)
  report.pass=report.eligible&&all.every(onBudget)
  report.reasons=all.flatMap(p=>{
    const reasons=[]
    if(!p.client?.focused||p.focused<p.frames*.99)reasons.push(p.name+' foreground '+p.focused+'/'+p.frames+' end '+p.client?.focused)
    if(!onBudget(p))reasons.push(p.name+' below '+target+' fps')
    return reasons
  })
  writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2))
  console.log('Overall',report.fps.toFixed(2),'fps, minimum stage',report.minSceneFps,'1s low',report.minSecondFps,
    report.eligible?(report.pass?'PASS':'BELOW TARGET'):'DIAGNOSTIC')
  capture?.dispose()
  return report
}
