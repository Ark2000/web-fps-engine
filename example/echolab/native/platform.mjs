import { createCanvas, Image, Path2D, ImageData, DOMMatrix } from '@napi-rs/canvas'
import { AudioContext, AudioBuffer } from 'node-web-audio-api'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import ffi from 'koffi'
import { chooseSave } from './save-dialog.mjs'

const require=createRequire(import.meta.url)
export const saveDir=path.join(process.env.LOCALAPPDATA||os.homedir(),'EchoLab','07')

function settingsStore(isolated) {
  const memory=new Map()
  if(!isolated)fs.mkdirSync(saveDir,{recursive:true})
  const file=k=>path.join(saveDir,encodeURIComponent(k)+'.json')
  return {
    getItem(k) {
      if (memory.has(k)) return memory.get(k)
      if (isolated || !fs.existsSync(file(k))) return null
      const data=fs.readFileSync(file(k),'utf8')
      memory.set(k,data)
      return data
    },
    setItem(k,v) {
      if(memory.get(k)===v)return
      if(!isolated) {
        const out=file(k),tmp=out+'.'+process.pid+'.tmp'
        fs.writeFileSync(tmp,String(v))
        fs.renameSync(tmp,out)
      }
      memory.set(k,String(v))
    },
    removeItem(k) {
      memory.delete(k)
      if(!isolated) fs.rmSync(file(k),{force:true})
    }
  }
}

// WFE's input system distinguishes capture, target and bubble listeners.
// Deliver each SDL event to just one chain so a menu key cannot reach play.
class Endpoint {
  listeners=new Map()
  addEventListener(type,fn,opts) {
    if(!this.listeners.has(type))this.listeners.set(type,[])
    this.listeners.get(type).push({fn,capture:opts===true||!!opts?.capture})
  }
  removeEventListener(type,fn) {
    const a=this.listeners.get(type)
    if(a)this.listeners.set(type,a.filter(l=>l.fn!==fn))
  }
  fire(e,capture) {
    e.currentTarget=this
    for (const l of this.listeners.get(e.type)||[]) {
      if (capture===l.capture) l.fn(e)
      if(e.immediate)break
    }
  }
}
function route(chain,type,args) {
  const e={type,...args,target:chain.at(-1),timeStamp:performance.now(),
    preventDefault(){this.defaultPrevented=true},
    stopPropagation(){this.stopped=true},
    stopImmediatePropagation(){this.immediate=this.stopped=true},
  }
  for(const node of chain){node.fire(e,true);if(e.stopped)return e}
  for(let i=chain.length-1;i>=0;i--){chain[i].fire(e,false);if(e.stopped)break}
  return e
}

export function enablePhysicalPixels(){
  if(process.platform!=='win32')return
  const lib=ffi.load('user32.dll')
  try { lib.func('__stdcall','SetProcessDpiAwarenessContext','int',['intptr_t'])(-4) }
  catch { lib.func('__stdcall','SetProcessDPIAware','int',[])() }
}

const special={
  40:'Enter',41:'Escape',42:'Backspace',43:'Tab',44:'Space',45:'Minus',46:'Equal',
  47:'BracketLeft',48:'BracketRight',49:'Backslash',51:'Semicolon',52:'Quote',53:'Backquote',
  54:'Comma',55:'Period',56:'Slash',73:'Insert',74:'Home',75:'PageUp',76:'Delete',
  77:'End',78:'PageDown',79:'ArrowRight',80:'ArrowLeft',81:'ArrowDown',82:'ArrowUp',
  86:'NumpadSubtract',87:'NumpadAdd',88:'NumpadEnter',224:'ControlLeft',225:'ShiftLeft',
  226:'AltLeft',228:'ControlRight',229:'ShiftRight',230:'AltRight',
}
export function scan(n) {
  if(n>=4&&n<=29)return 'Key'+String.fromCharCode(61+n)
  if(n>=30&&n<=39)return 'Digit'+((n-29)%10)
  if(n>=89&&n<=98)return 'Numpad'+((n-88)%10)
  if(n>=58&&n<=69)return 'F'+(n-57)
  return special[n]
}

import {HudSlices} from './slices.mjs'

export class Platform {
  constructor({width,height,isolated=false,silent=false}) {
    const win=this.win=new Endpoint(),doc=this.doc=new Endpoint(),s=this.scene=new Endpoint()
    const attrs=new Map(),captured=new Set()
    this.hud=createCanvas(width,height)
    Object.assign(doc,{
      defaultView:win,body:{dataset:{}},hidden:false,visibilityState:'visible',
      getElementById:id=>id==='hud'?this.hud:s,
      createElement:tag=>{
        if(tag==='canvas')return createCanvas(1,1)
        throw Error('Unknown native surface '+tag)
      },
      exitPointerLock:()=>this.setLock(false),
    })
    Object.assign(s,{
      tagName:'CANVAS',style:{},ownerDocument:doc,focus:()=>{},requestPointerLock:async()=>this.setLock(true),
      getBoundingClientRect:()=>({left:0,top:0,width:s.width,height:s.height,right:s.width,bottom:s.height}),
      setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),hasAttribute:k=>attrs.has(k),
      setPointerCapture:id=>captured.add(id),releasePointerCapture:id=>captured.delete(id),
      hasPointerCapture:id=>captured.has(id),
    })
    this.isolated=isolated
    // UI hit tests and wheel deltas are measured against the HUD canvas.
    // The native overlay shares the physical extent of the scene window.
    this.hud.getBoundingClientRect=s.getBoundingClientRect
    const matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}})
    // node-web-audio-api borrows the context across async transitions.
    // Coalesce duplicate requests from unlock and menu changes, serialise
    // a rapid pause/resume, and resolve the listener before any transition.
    class DeviceAudio extends AudioContext {
      constructor(options){
        super(silent ? {...options,sinkId:{type:'none'}} : options)
        void this.listener
        this.pending=Promise.resolve()
      }
      resume(){return this.pending=this.pending.then(()=>this.state==='suspended'?super.resume():undefined)}
      suspend(){return this.pending=this.pending.then(()=>this.state==='running'?super.suspend():undefined)}
      close(){return this.pending=this.pending.then(()=>super.close())}
    }
    const globals={
      document:doc,devicePixelRatio:1,Image,Path2D,ImageData,DOMMatrix,AudioBuffer,
      getComputedStyle:()=>({getPropertyValue:()=>''}),matchMedia,
      AudioContext:DeviceAudio,
    }
    Object.assign(globalThis,globals,{window:win,self:win})
    Object.assign(win,globals,{navigator:globalThis.navigator})
    Object.defineProperty(globalThis,'localStorage',{value:settingsStore(isolated),configurable:true})
    this.resize(width,height)
    this.inputChain=[win,doc,s]
    this.x=width*.5
    this.y=height*.5
    this.buttons=0
    this.hudRevision=0
    this.timecode=true
    this.gpuOverlay=true
    this.liveMeter=false
    this.meterText=''
    this.menuEvent=0
    this.stats=false
  }
  // Only the timecode changes at 25Hz during an otherwise steady walk.
  // Upload that small surface independently. The world and the reticle
  // are composited into every presented frame.
  reuseHUD(ui,descriptor,meter) {
    const g=ui.g
    this.liveMeter=!g.top&&!g.sequence.isPlaying&&!g.touch
    this.meterText=this.liveMeter?meter:''
    const s=ui.surface
    const menu=descriptor.kind!=='hud'&&descriptor.kind!=='inventory'&&descriptor.kind!=='inspect'
    const grip=ui.grip
    const common=[g.top,this.liveMeter?null:meter,ui.noticeText,
      s.hoverId,s.focused,ui.owned.size,g.view.actionLocked,grip?.held,grip?.blocked,
      grip?Math.round(Math.atan2(grip.axisY,grip.axisX)*80):null]
    const key=JSON.stringify([menu?this.menuEvent:descriptor,common])
    const rotating=g.top==='inspect'&&ui.stage.pointers.size>0
    const unchanged=(!ui.invalid||rotating)&&key===this.hudKey&&(!menu||descriptor===this.menu)
    this.menu=menu?descriptor:null
    this.hudKey=key
    if(unchanged)ui.invalid=false
    else{
      this.slices??=new HudSlices(s)
      this.slices.plan(ui,descriptor,common,this.hudRevision)
    }
    return unchanged
  }
  resize(w,h) {
    this.hudKey=null
    this.slices?.reset()
    this.win.innerWidth=globalThis.innerWidth=this.scene.width=this.scene.clientWidth=w
    this.win.innerHeight=globalThis.innerHeight=this.scene.height=this.scene.clientHeight=h
  }
  exportSave(data) {
    const file=chooseSave(true,saveDir)
    if(!file)return false
    fs.writeFileSync(file,data)
    return true
  }
  importSave() {
    const file=chooseSave(false,saveDir)
    if(file)return {size:fs.statSync(file).size,text:()=>fs.promises.readFile(file,'utf8')}
  }
  key(code,down=true,opts={}) {
    this.menuEvent++
    const key=code.startsWith('Key')?code.slice(3).toLowerCase():code.startsWith('Digit')?code.at(-1):code==='Space'?' ':code
    route(this.inputChain,down?'keydown':'keyup',{code,key,repeat:false,...opts})
  }
  pointer(phase,x,y,b=0,dx=x-this.x,dy=y-this.y) {
    if(phase!=='move'||this.buttons)this.menuEvent++
    const bit=[1,4,2,8,16][b]
    if(phase==='down')this.buttons|=bit
    if(phase==='up')this.buttons&=~bit
    this.x=x;this.y=y
    const args={button:b,buttons:this.buttons,pointerId:1,pointerType:'mouse',isPrimary:true,clientX:x,clientY:y,
      movementX:dx,movementY:dy,detail:1}
    const e=route(this.inputChain,'pointer'+phase,args)
    if (!e.defaultPrevented || phase==='up')route(this.inputChain,'mouse'+phase,args)
    if (phase==='up'&&b===0&&!e.defaultPrevented)route(this.inputChain,'click',args)
  }
  wheel(x,y,dy,dx=0) {
    this.menuEvent++
    route(this.inputChain,'wheel',{clientX:x,clientY:y,deltaY:dy,deltaX:dx,deltaMode:0})
  }
  setLock(locked) {
    if (locked===!!this.doc.pointerLockElement)return
    if(this.relative && this.relative(locked?1:0)<0 && locked) {
      route([this.win,this.doc],'pointerlockerror')
      return
    }
    this.doc.pointerLockElement=locked?this.scene:null
    if(locked)this.readMotion?.(this.mx,this.my)
    route([this.win,this.doc],'pointerlockchange')
  }
  readMouse(){
    if(!this.readMotion||!this.doc.pointerLockElement)return
    this.readMotion(this.mx,this.my)
    if(this.mx[0]||this.my[0])this.pointer('move',innerWidth/2,innerHeight/2,0,this.mx[0],this.my[0])
  }
  attach(window,actions) {
    const lib=ffi.load(path.resolve(path.dirname(require.resolve('@kmamal/sdl')),'../../dist/SDL2.dll'))
    this.relative=lib.func('int SDL_SetRelativeMouseMode(int enable)')
    this.readMotion=lib.func('uint32_t SDL_GetRelativeMouseState(_Out_ int *x, _Out_ int *y)')
    this.mx=new Int32Array(1);this.my=new Int32Array(1)
    window.on('keyDown',e=>{
      const code=scan(e.scancode)
      if(!code)return
      if(code==='F11'||(code==='Enter'&&e.alt)){if(!e.repeat)actions.fullscreen();return}
      if(code==='F3'){if(!e.repeat)this.toggleStats();return}
      if(code==='Escape'&&actions.escape?.())return
      this.key(code,true,{repeat:!!e.repeat,ctrlKey:!!e.ctrl,altKey:!!e.alt,shiftKey:!!e.shift})
    })
    window.on('keyUp',e=>{const code=scan(e.scancode);if(code)this.key(code,false)})
    const coords=e=>this.doc.pointerLockElement?[innerWidth/2,innerHeight/2]:[e.x*innerWidth/window.width,e.y*innerHeight/window.height]
    window.on('mouseMove',e=>{if(!this.doc.pointerLockElement)this.pointer('move',...coords(e))})
    window.on('mouseButtonDown',e=>this.pointer('down',...coords(e),e.button-1))
    window.on('mouseButtonUp',e=>this.pointer('up',...coords(e),e.button-1))
    window.on('mouseWheel',e=>this.wheel(this.x,this.y,-e.dy*100,e.dx*100))
    window.on('blur',()=>{this.buttons=0;route([this.win],'blur');actions.blur?.();this.setLock(false)})
    window.on('focus',()=>{actions.focus?.();route([this.win],'focus')})
    window.on('close',()=>{route([this.win],'pagehide');actions.close()})
    window.on('resize',()=>actions.resize())
  }
}
