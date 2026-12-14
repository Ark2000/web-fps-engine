import {bg,buffer,drawQuad} from './gpu.mjs'

// The automatic preset can temporarily reproject adjacent mirror views
// using their depth. Repeated slow frames engage it. Do not toggle the
// reflection path on individual hitches, menus or scene transitions.
export class MirrorBudget {
  constructor(){this.reset()}
  reset(){this.pressure=false;this.strikes=0;this.recovery=0}
  update(automatic,dt){
    if(!automatic||!(dt>0)||dt>.05){this.reset();return false}
    if(!this.pressure){
      this.strikes=dt>.00915?Math.min(5,this.strikes+2):Math.max(0,this.strikes-1)
      if(this.strikes===5)this.pressure=true
    }else{
      this.recovery=Math.max(0,this.recovery+(dt<.00835?1:-1))
      if(this.recovery>=36)this.reset()
    }
    return this.pressure
  }
}

// The ground is a rough, distorted mirror. On small camera movements
// project the preceding reflected depth back to the *current* eye. The
// result never becomes history, so errors cannot accumulate over time.
const shader=`
struct Params { toPrev:mat4x4f, toCurrent:mat4x4f }
@group(0) @binding(0) var<uniform> p:Params;
@group(0) @binding(1) var scene:texture_2d<f32>;
@group(0) @binding(2) var zMap:texture_depth_2d;
@group(0) @binding(3) var s:sampler;
struct Vary { @builtin(position) clip:vec4f,@location(0) pos:vec2f }
@vertex fn vs(@builtin(vertex_index) i:u32)->Vary {
  let xy=vec2f(f32((i<<1u)&2u),f32(i&2u))*2.0-1.0;
  return Vary(vec4f(xy,0,1),xy);
}
fn uv(a:vec2f)->vec2f{return a*vec2f(.5,-.5)+.5;}
@fragment fn fs(v:Vary)->@location(0) vec4f {
  let a=p.toPrev*vec4f(v.pos,1,1);
  let initial=a.xy/a.w;
  let size=vec2i(textureDimensions(zMap));
  let id=clamp(vec2i(uv(initial)*vec2f(size)),vec2i(0),size-1);
  let z=textureLoad(zMap,id,0);
  let b=p.toCurrent*vec4f(initial,z*2.0-1.0,1.0);
  let delta=clamp(v.pos-b.xy/max(.01,b.w),vec2f(-.045),vec2f(.045));
  return textureSampleLevel(scene,s,uv(initial+delta),0);
}
`
export class MirrorHistory {
  constructor(r){
    this.r=r
    const {api,device}=r
    this.current=new api.Matrix4()
    this.toPrev=new api.Matrix4()
    this.toCurrent=new api.Matrix4()
    this.data=new Float32Array(32)
    this.params=buffer(device,'mirror transforms',128,GPUBufferUsage.UNIFORM)
    const module=device.createShaderModule({label:'reflect previous depth',code:shader})
    this.pipeline=device.createRenderPipeline({layout:'auto',
      vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:'fs',targets:[{format:r.hdrFormat}]}})
  }
  resize(dst){
    const r=this.r
    this.dst=dst
    this.bind=bg(r.device,this.pipeline.getBindGroupLayout(0),[
      {buffer:this.params},r.mirror.image,r.mirror.z,r.textures.clamp])
    this.valid=false
  }
  project(enc,camera,dt,ts){
    const {g,device,mirror,flip}=this.r
    const prev=mirror.data,l=g.lab,e=camera.matrixWorld.elements
    const active=g.s.kit.mode
    // Only an adjacent full render may be used. Sudden lighting changes,
    // screen transitions and rapid turns all demand fresh geometry.
    const use=this.r.stats.mirrorBudget && this.valid && dt>0 && dt<.0167 &&
      g.top===this.top && g.s===this.state && active===this.mode && g.s.blackout===this.blackout &&
      this.duty===l.duty.intensity && camera.projectionMatrix.elements[5]===this.lens &&
      Math.abs(prev[43]-l.live.door.position.x-1.564)<.0002 &&
      Math.abs(prev[23]-l.ceilingLight.intensity/l.ceilingLight.userData.base)<.02 &&
      Math.abs(prev[47]-l.flash.spot.intensity)<.025*(1+prev[47]) &&
      Math.abs(this.flame-l.flame.intensity)<.12*(1+this.flame) &&
      (prev[16]-e[12])**2+(prev[17]+e[13])**2+(prev[18]-e[14])**2<.025**2 &&
      e[0]*prev[20]-e[1]*prev[21]+e[2]*prev[22]>.99975 &&
      -e[8]*prev[28]+e[9]*prev[29]-e[10]*prev[30]>.99975
    this.valid=!use
    if(!use){
      this.top=g.top;this.state=g.s;this.mode=active;this.blackout=g.s.blackout
      this.duty=l.duty.intensity;this.lens=camera.projectionMatrix.elements[5]
      this.flame=l.flame.intensity
      return false
    }
    this.current.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(flip)
    this.toPrev.copy(this.current).invert().premultiply(mirror.vp)
    this.toCurrent.copy(this.toPrev).invert()
    this.toPrev.toArray(this.data)
    this.toCurrent.toArray(this.data,16)
    device.queue.writeBuffer(this.params,0,this.data)
    drawQuad(enc,this.dst,this.pipeline,this.bind,ts?.('mirror'))
    return true
  }
  dispose(){this.params.destroy()}
}
