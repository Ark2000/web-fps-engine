import ffi from 'koffi'
import {setTimeout as delay} from 'node:timers/promises'

// The scan-out adapter can differ from the GPU doing D3D12 rendering.
// Record only active adapter names and the primary flag, never device IDs.
export function activeDisplays(){
  const enumerate=ffi.load('user32.dll').func('__stdcall','EnumDisplayDevicesW','int',['str16','uint','void *','uint'])
  const list=[]
  const data=Buffer.alloc(840) // DISPLAY_DEVICEW
  for(let i=0;i<64;i++){
    data.fill(0)
    data.writeUInt32LE(data.length)
    if(!enumerate(null,i,data,0))break
    const state=data.readUInt32LE(324)
    if(state&1)list.push({adapter:data.toString('utf16le',68,324).split('\0')[0],primary:!!(state&4)})
  }
  return list
}

// SDL records the size of its hidden creation window before ShowWindow.
// The first Resize/DPI events arrive later. Check the client rectangle of
// the real HWND independently of SDL and the size of the swapchain.
export function windowInfo(win) {
  const user=ffi.load('user32.dll')
  const rect=user.func('__stdcall','GetClientRect','int',['uintptr_t','void *'])
  const position=user.func('__stdcall','ClientToScreen','int',['uintptr_t','void *'])
  const visible=user.func('__stdcall','IsWindowVisible','int',['uintptr_t'])
  const minimized=user.func('__stdcall','IsIconic','int',['uintptr_t'])
  const active=user.func('__stdcall','GetForegroundWindow','uintptr_t',[])
  const activate=user.func('__stdcall','SetForegroundWindow','int',['uintptr_t'])
  const id=win.native.handle.readBigUInt64LE()
  const coords=new Int32Array(4),point=new Int32Array(2)
  const foreground=()=>!win.destroyed&&BigInt(active())===id
  const measure=()=>{
    point.fill(0)
    if(win.destroyed||!rect(id,coords)||!position(id,point))throw Error('Invalid native window')
    return {x:point[0],y:point[1],width:coords[2],height:coords[3],
      visible:!!visible(id)&&!minimized(id),focused:foreground(),fullscreen:win.fullscreen,
      pixels:[win.pixelWidth,win.pixelHeight]}
  }
  measure.foreground=foreground
  measure.activate=()=>foreground()||(!win.destroyed&&!!activate(id))
  return measure
}
export function matchesDesktop(rect,display){
  return rect.visible && rect.fullscreen && rect.x===display.x && rect.y===display.y &&
    rect.width===display.width && rect.height===display.height &&
    rect.width===rect.pixels[0] && rect.height===rect.pixels[1]
}
export async function settle(sdl,window,measure,display,fullscreen){
  if(!window.visible)window.show(true)
  if(fullscreen&&!window.fullscreen)window.setFullscreen(true)
  // SDL's JS wrapper optimistically sets its focused flag. Only the
  // foreground HWND tells us whether Windows actually granted focus.
  measure.activate()
  const start=performance.now()
  let state,matched=0
  do {
    await delay(8)
    void sdl.video.displays
    state=measure()
    const correct=fullscreen?matchesDesktop(state,display):state.visible && state.width===window.pixelWidth&&state.height===window.pixelHeight
    if(correct){
      if(++matched>=2)return state
    }else matched=0
  }while(performance.now()-start<1700)
  throw Error('Window did not settle: '+JSON.stringify({state,display}))
}
export async function awaitForeground(session,timeout=90000){
  const {measure,window:win}=session
  if(!win||measure.foreground())return 0
  const start=performance.now()
  // Offer the real title screen while waiting. No timed frames, no
  // simulated keystrokes and no attempts to take focus from another app.
  win.flash(true)
  try{
    while(!measure.foreground()){
      if(!session.alive())throw Error('Replay interrupted')
      if(performance.now()-start>timeout)throw Error('Fullscreen benchmark needs the game in the foreground')
      await delay(40)
    }
    return Math.round(performance.now()-start)
  }finally{if(!win.destroyed)win.stopFlashing()}
}
export function toggleMode(win,remember){
  if(win.fullscreen){
    const display=win.display.geometry
    const w=remember.w||Math.min(1440,Math.floor(display.width*.82))
    const h=remember.h||Math.min(900,Math.floor(display.height*.82))
    win.setFullscreen(false)
    win.setSizeInPixels(w,h)
    win.setPosition(remember.x??display.x+Math.floor((display.width-w)/2),remember.y??display.y+Math.floor((display.height-h)/2))
  }else{
    Object.assign(remember,{w:win.pixelWidth,h:win.pixelHeight,x:win.x,y:win.y})
    win.setFullscreen(true)
  }
}
