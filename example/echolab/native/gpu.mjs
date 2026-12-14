import dawn from '@kmamal/gpu'
import { readFileSync } from 'node:fs'
import { acquireFrameTimer } from './timer.mjs'
export async function openGPU({adapter,backend='d3d12',expect}={}) {
  const timer=await acquireFrameTimer()
  Object.assign(globalThis,dawn)
  const gpu=dawn.create(['backend='+backend,...(adapter?['adapter='+adapter]:[])])
  try {
    const a=await gpu.requestAdapter({powerPreference:'high-performance'})
    if(!a)throw Error('GPU adapter unavailable for '+backend)
    const {vendor,architecture,description,device:name,isFallbackAdapter}=a.info
    const info={backend,vendor,architecture,description,device:name,isFallbackAdapter,timer:timer.info}
    if(isFallbackAdapter || (expect&&!JSON.stringify(info).toLowerCase().includes(expect.toLowerCase())))
      throw Error('Unexpected adapter '+JSON.stringify(info))
    const timestamps=a.features.has('timestamp-query')
    const features=['timestamp-query','rg11b10ufloat-renderable'].filter(k=>a.features.has(k))
    const device=await a.requestDevice({requiredFeatures:features})
    info.hdr=device.features.has('rg11b10ufloat-renderable')?'rg11b10ufloat':'rgba16float'
    const errors=[]
    device.addEventListener('uncapturederror',e=>{if(errors.length<8){errors.push(e.error.message);console.error(e.error.message)}})
    device.lost.then(e=>{if(e.reason!=='destroyed')errors.push('Device lost: '+e.message)})
    return {gpu,device,info,errors,timestamps,check(){if(errors.length)throw Error(errors.join('\n'))},
      surface(window,mode){return dawn.renderGPUDeviceToWindow({window,device,presentMode:mode,format:'bgra8unorm'})},
      dispose(){device.destroy();timer.release()}}
  }catch(e){timer.release();throw e}
}
export async function moduleFor(device,file) {
  const code=readFileSync(new URL(file,import.meta.url),'utf8')
  const mod=device.createShaderModule({code,label:file})
  const info=await mod.getCompilationInfo()
  for(const m of info.messages){
    console.error(file,m.lineNum,m.linePos,m.type,m.message)
    if(m.type==='error')throw Error(m.message)
  }
  return mod
}
export {bg,buffer,texture,color,zAttachment,drawQuad} from '../template/src/gpu-shared.mjs'
