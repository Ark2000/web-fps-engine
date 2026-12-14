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
export function bg(device,layout,resources) {
  return device.createBindGroup({layout,entries:resources.flatMap((resource,binding)=>resource?[{binding,resource}]:[])})
}
export function buffer(device,label,size,usage) {
  return device.createBuffer({label,size:Math.ceil(size/4)*4,usage:usage|GPUBufferUsage.COPY_DST})
}
export function texture(device,label,width,height,format='rgba16float',extra=0) {
  return device.createTexture({label,size:[width,height],format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|extra})
}
export const color=(view,clearValue=[0,0,0,0])=>({view,clearValue,loadOp:'clear',storeOp:'store'})
export const zAttachment=view=>({view,depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'})
export const drawQuad=(enc,target,pipeline,bindGroup,timestampWrites)=>{
  const pass=enc.beginRenderPass({colorAttachments:[color(target)],timestampWrites})
  pass.setPipeline(pipeline)
  pass.setBindGroup(0,bindGroup)
  pass.draw(3)
  pass.end()
}
