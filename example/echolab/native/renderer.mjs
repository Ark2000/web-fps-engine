import {bg,buffer,texture,moduleFor,color,zAttachment} from './gpu.mjs'
import {MeshBank,TextureLibrary,vertexFormat} from './resources.mjs'
import {Shadows} from './lights.mjs'
import {Post} from './post.mjs'
import {Occluders} from './occlusion.mjs'
import {worldPackets} from './packets.mjs'
import {SpatialBatches} from './split.mjs'
import {MirrorHistory,MirrorBudget} from './mirror.mjs'
import {Lightmap,rigidFormat} from './lightmap.mjs'

const dark=[.00518,.00972,.00972,1]
const over={operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'}
const blendColor={...over,srcFactor:'src-alpha'}
const additive={...blendColor,dstFactor:'one'}
const order=(a,b)=>a.layer-b.layer || (a.layer<2?a.distance-b.distance:b.distance-a.distance)
const makeStats=()=>({draws:0,triangles:0,mirrorDraws:0,mirrorTris:0,shadowDraws:0,shadowTris:0,frame:0,worldFrames:0})

class View {
  constructor(d,api) {
    this.buffer=buffer(d,'view',320,GPUBufferUsage.UNIFORM)
    this.data=new Float32Array(80)
    this.vp=new api.Matrix4()
    this.frustum=new api.Frustum()
    this.visible=[]
    this.eye=new api.Vector3()
  }
}
export class Renderer {
  static async create(host,api,g,format){
    const d=host.device
    const [world,post]=await Promise.all(['world.wgsl','post.wgsl'].map(f=>moduleFor(d,f)))
    const obj=new Renderer(host,api,g,format,world,post)
    obj.bank.upload(g.o.scene,obj.catalog,true)
    obj.irradiance=new Lightmap(obj,world)
    obj.resize(innerWidth,innerHeight)
    obj.depth=new Occluders(obj,world)
    await api.MeshoptSimplifier?.ready
    obj.spatial=new SpatialBatches(obj.bank,obj.catalog,obj.irradiance.coords)
    obj.irradiance.coords=null
    obj.bake={...obj.lights.bake(obj.catalog),occluders:obj.depth.count,secondary:obj.spatial.detail,atlas:obj.irradiance.bake(obj)}
    await d.queue.onSubmittedWorkDone()
    host.check()
    return obj
  }
  constructor(host,api,g,format,world,post) {
    const d=this.device=host.device
    this.host=host;this.api=api;this.g=g;this.format=format
    // The world uses linear HDR RGB. Only the transparent item viewer
    // requires an alpha plane, which it keeps at full float precision.
    this.hdrFormat=host.info.hdr
    this.main=new View(d,api)
    this.mirror=new View(d,api)
    this.flip=new api.Matrix4().makeScale(1,-1,1)
    this.stats=makeStats()
    this.stamp=0
    const V=GPUShaderStage.VERTEX,F=GPUShaderStage.FRAGMENT
    const tex={texture:{sampleType:'float'}}
    const layout=(list)=>d.createBindGroupLayout({entries:list.map((a,binding)=>({binding,visibility:F,...a}))})
    this.materialLayout=layout([tex,{sampler:{}}])
    this.frameLayout=layout([
      {visibility:V|F,buffer:{type:'read-only-storage'}},{visibility:V|F,buffer:{type:'uniform'}},
      {buffer:{type:'read-only-storage'}},{texture:{sampleType:'depth',viewDimension:'cube-array'}},
      {sampler:{type:'comparison'}},tex,{sampler:{},visibility:V|F},tex,{texture:{sampleType:'depth'}},
      {binding:11,visibility:V|F,...tex},
      {binding:12,visibility:V|F,...tex},{binding:14,visibility:V|F,...tex},
      {binding:15,visibility:V|F,buffer:{type:'uniform'}},{binding:16,visibility:V|F,...tex}
    ])
    this.textures=new TextureLibrary(d,this.materialLayout)
    this.bank=new MeshBank(d,api,this.textures)
    this.lights=new Shadows(d,api,g,this.bank,world)
    this.post=new Post(d,post,format,this.textures.get(g.ui.stage.scene.background).view,api)
    this.catalog=this.bank.catalog(g.o.scene,g)
    this.lens=this.textures.get(g.lab.flash.cookie).view
    this.neutral=texture(d,'unbound reflection',1,1)
    const graph=d.createPipelineLayout({bindGroupLayouts:[this.frameLayout,this.materialLayout]})
    this.programs=[]
    for(let i=0;i<29;i++){
      const layer=i>=24?0:i&3
      const isMirror=i>=24?i===25||i===28:(i&8)!==0
      const twoSided=i<24&&(i&4)!==0
      const blend=layer<2?undefined:{color:layer===3?additive:blendColor,alpha:over}
      const pipeline=d.createRenderPipeline({
        label:'world '+i,layout:graph,vertex:{module:world,entryPoint:i>=27?'vsCurve':i>=24?'vsRigid':'vsWorld',buffers:[i>=24?rigidFormat:vertexFormat]},
        fragment:{module:world,entryPoint:i>=27?'fsCurve':i===26?'fsWet':i>=24?'fsAtlas':layer===1?'fsCutout':'fsWorld',targets:[{format:i>=16&&i<24?'rgba16float':this.hdrFormat,blend}]},
        primitive:{topology:'triangle-list',frontFace:isMirror?'cw':'ccw',cullMode:twoSided?'none':'back'},
        depthStencil:{format:'depth32float',depthWriteEnabled:layer<2,depthCompare:'less-equal'},
      })
      this.programs.push(pipeline)
    }
    this.targets=[]
    this.main.packets=worldPackets(this,this.main,false)
    this.history=new MirrorHistory(this)
    this.budget=new MirrorBudget()
    this.mirror.packets=worldPackets(this,this.mirror,true)
  }
  resize(w,h){
    const g=this.g
    const ratio=g.profile.mirrorScale
    const scale=g.profile.scale
    const outputW=w,outputH=h
    w=Math.max(1,Math.round(w*scale));h=Math.max(1,Math.round(h*scale))
    g.o.pipeline.renderWidth=w;g.o.pipeline.renderHeight=h
    if(this.w===outputW&&this.h===outputH&&this.ratio===ratio&&this.scale===scale&&this.finePost===g.profile.finePost)return
    this.finePost=g.profile.finePost
    const device=this.device
    for(const t of this.targets)t.destroy()
    this.targets=[]
    this.w=outputW;this.h=outputH;this.ratio=ratio;this.scale=scale
    const target=(name,w,h,fmt,flags)=>{
      const t=texture(device,name,w,h,fmt,flags)
      this.targets.push(t)
      return t
    }
    const configure=(v,w,h,name)=>{
      v.w=w;v.h=h
      v.hdr=target(name+' linear HDR',w,h,this.hdrFormat)
      v.image=v.hdr.createView()
      v.depth=target(name+' depth',w,h,'depth32float')
      v.z=v.depth.createView()
    }
    configure(this.main,w,h,'scene')
    configure(this.mirror,Math.round(w*ratio),Math.round(h*ratio),'mirror')
    this.itemImage=this.hdrFormat==='rgba16float'?this.main.image:target('specimen alpha',w,h,'rgba16float').createView()
    this.post.resize(w,h,this.main.image,this.main.z,this.itemImage,this.finePost,outputW,outputH)
    const shadow=this.lights
    const projected=target('current reflected rays',this.mirror.w,this.mirror.h,this.hdrFormat).createView()
    this.history.resize(projected)
    this.budget.reset()
    this.alternate={...this.main}
    this.alternate.packets=worldPackets(this,this.alternate,false)
    for(const view of [this.main,this.mirror,this.alternate]) {
      view.packets.reset()
      view.bind=bg(device,this.frameLayout,[{buffer:this.bank.table},{buffer:view.buffer},{buffer:shadow.grid},
        shadow.map.createView({dimension:'cube-array'}),shadow.sampler,this.lens,this.textures.clamp,
        view===this.main?this.mirror.image:view===this.alternate?projected:this.neutral.createView(),shadow.spot.createView(),,
        ,this.irradiance.a,this.irradiance.b,,this.irradiance.c,{buffer:shadow.grid,size:448},this.irradiance.ids])
    }
    this.drawn=false
  }
  viewData(v,cam,mirror,stage) {
    const {g,api,lights}=this,l=g.lab,m=v.data,h=l.handLight
    const {aperture:gate}=api
    const sign=mirror?-1:1
    v.vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
    if(mirror)v.vp.multiply(this.flip)
    v.frustum.setFromProjectionMatrix(v.vp)
    v.vp.toArray(m)
    const e=cam.matrixWorld.elements
    if(mirror){
      // Horizontal ground can only cover downward rays. Include the
      // largest possible vertical water displacement and the filter edge.
      const q=cam.projectionMatrix.elements
      const horizon=e[5]>0&&q[8]===0&&q[9]===0?
        .5*(1-q[5]*(e[9]+Math.abs(e[1]/q[0]))/e[5]):0
      v.firstRow=Math.max(0,Math.min(v.h-1,Math.floor(v.h*(horizon-.13*.167))-2))
      const a=v.vp.elements,k=1-2*v.firstRow/v.h
      v.frustum.planes[3].setComponents(k*a[3]-a[1],k*a[7]-a[5],k*a[11]-a[9],k*a[15]-a[13]).normalize()
    }
    v.eye.set(e[12],sign*e[13],e[14]).toArray(m,16);m[19]=stage?0:g.o.scene.fog.density
    m[20]=e[0];m[21]=e[1]*sign;m[22]=e[2];m[23]=l.ceilingLight.intensity/l.ceilingLight.userData.base
    m[27]=+g.profile.shadows;m[31]=+g.profile.bump
    m[24]=e[4];m[25]=e[5]*sign;m[26]=e[6]
    m[28]=-e[8];m[29]=-e[9]*sign;m[30]=-e[10]
    const c=l.fill.color,ground=l.fill.groundColor,k=l.fill.intensity
    m[32]=c.r*k;m[33]=c.g*k;m[34]=c.b*k;m[35]=l.scene.environmentIntensity
    m[36]=ground.r*k;m[37]=ground.g*k;m[38]=ground.b*k;m[39]=mirror||stage?0:l.floor.strength.value
    m[40]=1/v.w;m[41]=1/v.h;m[42]=+stage;m[43]=l.live.door.position.x+1.564
    const spot=l.flash.spot
    lights.pos.toArray(m,44);m[47]=spot.intensity
    lights.dir.toArray(m,48);m[51]=Math.tan(spot.angle)
    lights.right.toArray(m,52);m[55]=Math.cos(spot.angle)
    lights.up.toArray(m,56);m[59]=Math.cos(spot.angle*(1-spot.penumbra))
    h.bounce.position.toArray(m,60);m[63]=h.bounce.intensity
    h.wick.position.toArray(m,64);m[67]=h.wick.intensity
    h.bounce.color.toArray(m,68);h.wick.color.toArray(m,72)
    m[76]=gate.right;m[77]=gate.top;m[78]=gate.front;m[79]=gate.back
    this.device.queue.writeBuffer(v.buffer,0,m)
  }
  pass(encoder,v,entries,cam,mirror,stage,ts) {
    this.viewData(v,cam,mirror,stage)
    const list=v.visible
    list.length=0
    const bundles=stage?null:v.packets
    bundles?.start(entries)
    let draws=0,triangles=0
    for(const e of entries){
      if(e.count===0 || (mirror&&e.skip) || (e.node.frustumCulled&&!v.frustum.intersectsSphere(e.bounds)))continue
      draws++
      triangles+=e.geo.count*e.count/3
      if(bundles&&e.layer<2&&!e.self){bundles.include(e);continue}
      e.distance=v.eye.distanceToSquared(e.bounds.center)
      list.push(e)
    }
    list.sort(order)
    const pass=encoder.beginRenderPass({label:mirror?'mirror':'scene',colorAttachments:[color(stage?this.itemImage:v.image,stage?[0,0,0,0]:dark)],
      depthStencilAttachment:zAttachment(v.z),timestampWrites:ts?.(mirror?'mirror':'main')})
    if(mirror&&v.firstRow)pass.setScissorRect(0,v.firstRow,v.w,v.h-v.firstRow)
    if(!mirror&&!stage)this.depth.draw(pass,v,this.stats)
    bundles?.execute(pass)
    if(list.length){
      this.bank.bind(pass)
      pass.setBindGroup(0,v.bind)
    }
    let last=-1,material
    for(const item of list){
      const index=item.layer+(item.twoSided?4:0)+(mirror?8:0)+(stage?16:0)
      if(last!==index){pass.setPipeline(this.programs[index]);last=index}
      if(item.texture!==material){
        pass.setBindGroup(1,item.texture.bind)
        material=item.texture
      }
      const {count,first,base}=item.geo
      pass.drawIndexed(count,item.count,first,base,item.id)
    }
    pass.end()
    if(mirror){this.stats.mirrorDraws=draws;this.stats.mirrorTris=triangles}
    else{this.stats.draws=draws;this.stats.triangles=triangles}
  }
  draw(output,dt,t,{hud=true,ts,finish}={}) {
    const {g,api,device,stats}=this
    if(g.settings.quality!==this.quality||this.scale!==g.profile.scale||this.ratio!==g.profile.mirrorScale||this.finePost!==g.profile.finePost){
      this.quality=g.settings.quality
      this.resize(this.w,this.h)
    }
    const top=g.top
    const stage=top==='bag'||top==='inspect'
    const active=!top||api.fixtures.has(top)
    const world=active&&!g.view.holding
    const drawScene=!g.view.holding&&top!=='title'&&(active||stage||g.ui.needRender||!this.drawn)
    const enc=device.createCommandEncoder()
    stats.depthDraws=stats.depthTris=stats.shadowDraws=stats.shadowTris=stats.mirrorDraws=stats.mirrorTris=stats.draws=stats.triangles=0
    stats.reprojected=false
    stats.mirrorBudget=this.budget.update(drawScene&&!stage&&this.quality==='high',dt)
    if(!drawScene||stage||!g.lab.floor.reflection.enabled)this.history.valid=false
    if(drawScene){
      if(stage){
        const s=g.ui.stage
        if(s.dirty||!this.stageCatalog||this.lastTop!==top)this.stageCatalog=this.bank.catalog(s.scene)
        this.bank.upload(s.scene,this.stageCatalog)
        s.cam.updateMatrixWorld(true)
        this.pass(enc,this.main,this.stageCatalog,s.cam,false,true,ts)
        s.dirty=false
      }else{
        const cam=g.o.camera
        this.bank.upload(g.o.scene,this.catalog)
        const entries=this.spatial.update()
        this.lights.update(enc,g,entries,stats,ts)
        if(g.lab.floor.reflection.enabled&&cam.position.y>.02){
          stats.reprojected=this.history.project(enc,cam,dt,ts)
          if(stats.reprojected){stats.mirrorDraws=1;stats.mirrorTris=1}
          else this.pass(enc,this.mirror,this.spatial.mirror,cam,true,false,ts)
        }else this.history.valid=false
        this.pass(enc,stats.reprojected?this.alternate:this.main,this.catalog,cam,false,false,ts)
        stats.worldFrames++
      }
      this.drawn=true
      g.ui.needRender=false
    }
    this.lastTop=top
    this.post.config(g,dt,t,stage,world,this.lights,hud)
    this.post.encode(enc,g,world,drawScene&&!stage,output,ts)
    finish?.(enc)
    device.queue.submit([enc.finish()])
    this.post.submitted(g.o.pipeline.autoExposure)
    stats.hudBytes=this.post.hudBytes
    stats.frame++
    return stats
  }
  dispose(){
    this.history.dispose()
    this.spatial.dispose()
    this.depth.dispose()
    this.irradiance.dispose()
    this.lights.dispose()
    this.post.dispose()
    this.main.buffer.destroy();this.mirror.buffer.destroy()
    for(const t of this.targets)t.destroy()
    this.neutral.destroy();this.bank.dispose();this.textures.dispose()
  }
}
