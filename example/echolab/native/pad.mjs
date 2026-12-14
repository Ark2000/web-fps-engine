// Standard gamepad order used by the shared input and menu systems.
const keys=['a','b','x','y','leftShoulder','rightShoulder','leftTrigger','rightTrigger',
  'back','start','leftStick','rightStick','dpadUp','dpadDown','dpadLeft','dpadRight','guide']
export function readPad(state,axes,buttons) {
  state.axes[0]=axes.leftStickX||0
  state.axes[1]=axes.leftStickY||0
  state.axes[2]=axes.rightStickX||0
  state.axes[3]=axes.rightStickY||0
  for(let i=0;i<keys.length;i++){
    const k=keys[i]
    const x=i===6||i===7?Math.max(0,axes[k]||0):+(!!buttons[k])
    state.buttons[i].value=x;state.buttons[i].pressed=x>.5
  }
  return state
}
export function attachPad(controller,g) {
  const state={connected:true,index:0,mapping:'standard',axes:[0,0,0,0],buttons:keys.map(()=>({pressed:false,value:0}))}
  let handle,axes,buttons
  const connected=[state],none=[]
  const add=({device})=>{
    if(handle&&!handle.closed)return
    try{
      handle=controller.openDevice(device)
      axes=handle.axes
      buttons=handle.buttons
    }catch(e){console.warn('Controller unavailable',e.message)}
  }
  const remove=({device})=>{
    if(!handle||handle.device.id!==device.id)return
    if(!handle.closed)handle.close()
    handle=null
    g.input.releaseAll()
    const next=controller.devices[0]
    if(next)add({device:next})
  }
  controller.on('deviceAdd',add)
  controller.on('deviceRemove',remove)
  if(controller.devices.length)add({device:controller.devices[0]})
  const previous=Object.getOwnPropertyDescriptor(navigator,'getGamepads')
  Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>{
    if(!handle||handle.closed||document.hidden)return none
    readPad(state,axes,buttons)
    return connected
  }})
  return ()=>{
    controller.off('deviceAdd',add)
    controller.off('deviceRemove',remove)
    if(handle&&!handle.closed)handle.close()
    if(previous)Object.defineProperty(navigator,'getGamepads',previous)
    else delete navigator.getGamepads
  }
}
