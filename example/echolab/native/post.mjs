import {HudUpload} from './hud.mjs'
import {createCanvas} from '@napi-rs/canvas'
import {bg,buffer,texture,drawQuad} from './gpu.mjs'
const two=n=>String(n|0).padStart(2,'0')

class Stamp {
  constructor(device,meter) {
    this.canvas=createCanvas(512,128)
    this.ctx=this.canvas.getContext('2d')
    this.tex=texture(device,'HUD text',1024,192,'rgba8unorm',GPUTextureUsage.COPY_DST)
    this.strip=createCanvas(1024,64)
    this.stripKey=null
    this.key=''
    this.meter=meter
  }
  readout(host,device,api) {
    const text=host.meterText
    if(!text)return 0
    const size=Math.max(12,Math.min(19,innerWidth*.0115,innerHeight*.024))
    const pad=Math.max(14,innerWidth*.033)
    const key=text+'@'+innerWidth+'x'+innerHeight
    if(this.stripKey!==key){
      this.stripKey=key
      const c=this.strip.getContext('2d')
      c.clearRect(0,0,1024,64)
      c.save()
      c.shadowColor='black';c.shadowOffsetY=1;c.shadowBlur=4
      api.drawText(c,text,pad,19,{font:size+'px '+api.theme.font,color:api.theme.text,
        maxWidth:Math.min(innerWidth*.7,1024-pad-8),maxLines:1})
      c.restore()
      device.queue.writeTexture({texture:this.tex,origin:[0,128]},this.strip.data(),{bytesPerRow:4096},[1024,64])
    }
    return Math.round(innerHeight-pad*.95-size-19)
  }
  update(g,device,shown){
    const stats=g.o.native.stats
    const fps=stats?this.meter.sample(innerWidth,innerHeight):''
    if(!stats)this.meter.reset()
    if(!shown&&!stats)return
    const t=g.s.elapsed+8220
    const key=[shown?Math.floor(t*25):-1,fps,innerWidth,innerHeight].join('/')
    if(this.key===key)return
    this.key=key
    const ctx=this.ctx
    ctx.clearRect(0,0,512,128)
    ctx.save()
    ctx.shadowBlur=4;ctx.shadowColor='black';ctx.shadowOffsetY=1
    ctx.textBaseline='middle';ctx.textAlign='right'
    const px=Math.max(12,Math.min(19,innerWidth*.0115,innerHeight*.024))
    const pad=Math.max(14,innerWidth*.033)
    const x=512-pad,y=Math.min(65,pad*.71+px*.5)
    if(shown){
      const label='REC   '+two(t/3600)+':'+two(t/60%60)+':'+two(t%60)+':'+two((t*25)%25)
      ctx.font=px+'px Consolas, monospace';ctx.fillStyle='#f6f0e5'
      ctx.fillText(label,x,y)
      ctx.fillStyle='#f15e42';ctx.beginPath()
      ctx.arc(x-ctx.measureText(label).width-px,y,px*.24,0,Math.PI*2)
      ctx.fill()
    }
    if(stats){
      ctx.font='bold 18px Consolas, monospace'
      const label=fps
      const width=ctx.measureText(label).width
      const y2=shown?y+35:30
      ctx.fillStyle='#051211dd';ctx.fillRect(x-width-11,y2-16,width+22,32)
      ctx.fillStyle='#aaf7d5';ctx.fillText(label,x,y2)
    }
    ctx.restore()
    device.queue.writeTexture({texture:this.tex},this.canvas.data(),{bytesPerRow:2048},[512,128])
  }
}

export class Post {
  constructor(device,module,format,background,api) {
    this.api=api
    this.device=device
    this.background=background
    this.params=buffer(device,'exposure / grade',192,GPUBufferUsage.UNIFORM)
    this.sampler=device.createSampler({minFilter:'linear',magFilter:'linear'})
    this.data=new Float32Array(48)
    this.bits=new Uint32Array(this.data.buffer)
    this.temp=new api.Vector3()
    this.stamp=new Stamp(device,new api.PerformanceMeter())
    this.hdr=device.features.has('rg11b10ufloat-renderable')?'rg11b10ufloat':'rgba16float'
    this.pipelines={}
    for(const name of ['present','ambient','down','up','prefilter']){
      const fmt=name==='present'?format:name==='ambient'?'rg8unorm':this.hdr
      this.pipelines[name]=device.createRenderPipeline({label:name,layout:'auto',
        vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:name,targets:[{format:fmt}]}})
    }
    this.meter=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'meter'}})
    this.values=buffer(device,'meter',4608,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC)
    this.readback=device.createBuffer({label:'meter readback',size:4608,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
    this.targets=[]
  }
  resize(w,h,hdr,z,item,high,outputW,outputH) {
    for(const t of this.targets)t.destroy()
    this.targets=[]
    this.w=w;this.h=h
    const layer=(label,d,format=this.hdr,extra=0)=>{
      const t=texture(this.device,label,Math.max(1,Math.ceil(w/d)),Math.max(1,Math.ceil(h/d)),format,extra)
      this.targets.push(t)
      return t
    }
    this.hud=texture(this.device,'system UI',outputW,outputH,'rgba8unorm',GPUTextureUsage.COPY_DST)
    this.targets.push(this.hud)
    this.hudRevision=-1
    this.upload=new HudUpload(outputW,outputH)
    const a=layer('indirect visibility and beam',high?2:4,'rg8unorm').createView()
    const bloom=(high?[4,8,16,8,4]:[5,15,5]).map((d,i)=>layer('bloom '+i,d).createView())
    const u={buffer:this.params},s=this.sampler
    const pass=(name,resources,output)=>{
      const pipeline=this.pipelines[name]
      return {pipeline,bind:bg(this.device,pipeline.getBindGroupLayout(0),resources),output}
    }
    this.occlusion=pass('ambient',[,,u,z],a)
    this.bloom=high?[
      pass('prefilter',[s,hdr,u],bloom[0]),
      pass('down',[s,bloom[0]],bloom[1]),pass('down',[s,bloom[1]],bloom[2]),
      pass('up',[s,bloom[2],,,bloom[1]],bloom[3]),pass('up',[s,bloom[3],,,bloom[0]],bloom[4])
    ]:[
      pass('prefilter',[s,hdr,u],bloom[0]),pass('down',[s,bloom[0]],bloom[1]),
      pass('up',[s,bloom[1],,,bloom[0]],bloom[2])
    ]
    this.final=pass('present',[s,hdr,u,,bloom.at(-1),a,this.hud.createView(),this.stamp.tex.createView(),,this.background])
    this.item=pass('present',[s,item,u,,bloom.at(-1),a,this.hud.createView(),this.stamp.tex.createView(),,this.background])
    this.meterGroup=bg(this.device,this.meter.getBindGroupLayout(0),[s,hdr,u,z,,,,,{buffer:this.values}])
  }
  config(g,dt,t,stage,world,lights,showHud) {
    const {camera:c,fx,pipeline:{autoExposure:ae},native:host}=g.o
    const s=g.settings,m=this.data,v=this.temp
    ae.setPaused(!world || !!host.doc.hidden || host.scene.hasAttribute('aria-busy'))
    ae.update(dt)
    const native=showHud&&host.gpuOverlay
    m[36]=native&&!g.view.paused?g.view.cover:0
    m[37]=g.view.reduced?0:g.view.cut?1:2
    this.hudBytes=0
    if(native&&g.view.holding&&this.hudRevision!==-1){
      // Preserve the last material pass, grading, HUD and lighting up to
      // the closed shutter. Never re-interpret the room as a bag preview.
      this.device.queue.writeBuffer(this.params,0,m)
      return
    }
    const sequence=native&&!g.top&&g.sequence.isPlaying
    const play=native&&!g.top&&!sequence
    m[38]=sequence?.08*g.sequence.weight:0
    m[39]=play&&g.interact.progress?g.interact.progress:0
    m[40]=play&&g.compare?g.compare.progress:-1
    m[41]=+(native&&this.api.fixtures.has(g.top))
    m[42]=play?fx.night.value:0
    m[43]=Math.max(14,this.w*.033)*.71+Math.max(12,Math.min(19,this.w*.0115,this.h*.024))*5.6
    const f=2*Math.tan(c.fov*Math.PI/360)/c.zoom
    const r=2/Math.hypot(c.aspect,1)
    const film=s.film&&!g.hidden&&!g.top&&!g.sequence.isPlaying
    if(showHud){
      if(host.hudRevision!==this.hudRevision){
        if(!this.upload.valid&&host.slices?.patch){
          // A graphics preset can recreate targets between UI paints.
          // Rebuild the whole backing image once before accepting tiles.
          host.slices.reset()
          host.hudKey=null
          g.ui.paint()
        }
        this.hudBytes=host.slices.upload(host,this.upload,this.device.queue,this.hud)
        this.hudRevision=host.hudRevision
      }
      this.stamp.update(g,this.device,film)
    }
    const gain=g.profile.bloom?this.api.laboratoryBloom.strength*(s.reducedFlash?.56:1):0
    m[0]=1/this.w;m[1]=1/this.h;m[2]=c.near;m[3]=c.far
    m[4]=s.brightness*1.14*ae.multiplier;m[5]=g.profile.grain*.062;m[6]=fx.lens.value;m[7]=+s.film
    m[8]=fx.stress.value;m[9]=fx.night.value;m[10]=fx.pulse.value;m[11]=fx.memory.value
    m[12]=t;m[13]=gain;m[14]=+g.profile.ao;m[15]=+stage
    v.copy(lights.pos).applyMatrix4(c.matrixWorldInverse).toArray(m,16)
    m[19]=g.profile.beam?g.lab.flash.spot.intensity/g.lab.flash.intensity:0
    this.bits[46]=+g.profile.aberration
    m[47]=g.profile.vignette
    v.copy(lights.dir).transformDirection(c.matrixWorldInverse).toArray(m,20)
    m[23]=showHud?this.stamp.readout(host,this.device,this.api):0
    m[24]=c.aspect*f;m[25]=f;m[26]=c.aspect*r;m[27]=r
    const e=c.matrixWorld.elements
    for(let i=0;i<4;i++)m[28+i]=e[i*4]*1.55+e[i*4+1]*2.93-e[i*4+2]*1.27
    m[31]-=t*.19
    this.bits[44]=this.upload.mask;this.bits[45]=this.upload.band
    m[32]=+showHud;m[33]=+host.stats;m[34]=+film;m[35]=+(g.top==='title')
    this.device.queue.writeBuffer(this.params,0,m)
  }
  encode(enc,g,world,drawScene,output,ts) {
    const ae=g.o.pipeline.autoExposure
    this.collect=world && drawScene && !this.reading && ae.needsSample
    if(this.collect){
      const meter=enc.beginComputePass()
      meter.setPipeline(this.meter)
      meter.setBindGroup(0,this.meterGroup)
      meter.dispatchWorkgroups(4,3)
      meter.end()
      enc.copyBufferToBuffer(this.values,0,this.readback,0,4608)
    }
    if(drawScene){
      const q=this.occlusion
      drawQuad(enc,q.output,q.pipeline,q.bind,ts?.('contact'))
      if(g.profile.bloom)for(const b of this.bloom)drawQuad(enc,b.output,b.pipeline,b.bind)
    }
    const display=this.data[15]?this.item:this.final
    // Acquire the surface only after scene encoding. DXGI can stall here
    // until the previous frame's swap buffer becomes available.
    drawQuad(enc,typeof output==='function'?output():output,display.pipeline,display.bind,ts?.('grade'))
  }
  submitted(ae){
    if(!this.collect)return
    this.reading=true
    void ae.capture(async()=>{
      await this.readback.mapAsync(GPUMapMode.READ)
      try{return new Float32Array(this.readback.getMappedRange()).slice()}
      finally{this.readback.unmap()}
    }).finally(()=>{this.reading=false})
  }
  dispose(){
    this.stamp.tex.destroy()
    for(const t of this.targets)t.destroy()
    this.params.destroy();this.values.destroy();this.readback.destroy()
  }
}
