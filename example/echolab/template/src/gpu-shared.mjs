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
const stride=32
const capacity=3072
const white = { image:{width:1,height:1,data:new Uint8Array([255,255,255,255])},version:0,isDataTexture:true }
const shader=`
  @group(0) @binding(0) var source:texture_2d<f32>;
  @group(0) @binding(1) var tap:sampler;
  struct Vertex { @builtin(position) p:vec4f,@location(0) uv:vec2f }
  @vertex fn vs(@builtin(vertex_index) i:u32)->Vertex{
    let xy=vec2f(f32((i<<1u)&2u),f32(i&2u));
    return Vertex(vec4f(xy*vec2f(2,-2)+vec2f(-1,1),0,1),xy);
  }
  @fragment fn fs(v:Vertex)->@location(0) vec4f { return textureSampleLevel(source,tap,v.uv,0.0); }
`

export const vertexFormat={arrayStride:32,attributes:[
  {shaderLocation:0,offset:0,format:'float32x3'},
  {shaderLocation:1,offset:12,format:'float32x3'},
  {shaderLocation:2,offset:24,format:'float32x2'},
]}

export function texels(t,createCanvas) {
  const img=t.image,{width:w,height:h}=img
  if(t.isDataTexture)return img.data
  let c=img
  if (!img.getContext) {
    c=createCanvas(w,h)
    c.getContext('2d').drawImage(img,0,0,w,h)
  }
  return c.getContext('2d').getImageData(0,0,w,h).data
}

export class TextureLibrary {
  constructor(device,layout,createCanvas) {
    this.createCanvas=createCanvas
    this.device=device
    this.layout=layout
    this.cache=new Map()
    this.clamp=device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear'})
    this.repeat=device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear',
      addressModeU:'repeat',addressModeV:'repeat',maxAnisotropy:1})
    const module=device.createShaderModule({code:shader})
    this.mip=device.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'vs'},
      fragment:{module,entryPoint:'fs',targets:[{format:'rgba8unorm-srgb'}]}})
    this.mipLayout=this.mip.getBindGroupLayout(0)
  }
  get(map) {
    const key=map||white
    let e=this.cache.get(key)
    if(e && e.version===key.version)return e
    const device=this.device
    const {width:w,height:h}=key.image
    if(!e) {
      const mips=key.generateMipmaps?Math.floor(Math.log2(Math.max(w,h)))+1:1
      const texture=device.createTexture({size:[w,h],format:'rgba8unorm-srgb',mipLevelCount:mips,
        usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT})
      const view=texture.createView()
      const bind=bg(device,this.layout,[view,key.wrapS===1000?this.repeat:this.clamp])
      e={texture,view,bind,mips}
      this.cache.set(key,e)
    }
    e.version=key.version
    device.queue.writeTexture({texture:e.texture},texels(key,this.createCanvas),{bytesPerRow:4*w},[w,h])
    if(e.mips>1){
      const encoder=device.createCommandEncoder()
      let a=e.texture.createView({baseMipLevel:0,mipLevelCount:1})
      for(let i=1;i<e.mips;i++){
        const b=e.texture.createView({baseMipLevel:i,mipLevelCount:1})
        drawQuad(encoder,b,this.mip,bg(device,this.mipLayout,[a,this.clamp]))
        a=b
      }
      device.queue.submit([encoder.finish()])
    }
    return e
  }
  dispose(){for(const e of this.cache.values())e.texture.destroy()}
}

// The laboratory graph is stable. Dirty transforms propagate in parent
// order so moving a hinge updates its descendants once. Visibility changes
// also invalidate hidden subtrees before they become renderable again.
export class SceneTransforms {
  constructor(){
    this.nodes=[]
  }
  add(o,parent){
    const slot={o,parent,p:o.position,q:o.quaternion,s:o.scale,
      local:o.matrix,world:o.matrixWorld,auto:o.matrixAutoUpdate,
      visible:false,dirty:true,revision:0,source:-1,
      x:NaN,y:NaN,z:NaN,qx:NaN,qy:NaN,qz:NaN,qw:NaN,sx:NaN,sy:NaN,sz:NaN}
    this.nodes.push(slot)
    return slot
  }
  update(all){
    for(const t of this.nodes){
      const {o,parent,p,q,s}=t
      const before=t.visible
      t.visible=all||(o.visible&&(!parent||parent.visible))
      if(!t.visible)continue
      const changed=t.auto&&(p.x!==t.x||p.y!==t.y||p.z!==t.z||
        q.x!==t.qx||q.y!==t.qy||q.z!==t.qz||q.w!==t.qw||s.x!==t.sx||s.y!==t.sy||s.z!==t.sz)
      const rev=parent?parent.revision:0
      t.dirty=changed||!before||t.source!==rev||o.matrixWorldNeedsUpdate
      if(!t.dirty)continue
      t.source=rev;t.revision++
      if(changed){
        t.x=p.x;t.y=p.y;t.z=p.z;t.qx=q.x;t.qy=q.y;t.qz=q.z;t.qw=q.w
        t.sx=s.x;t.sy=s.y;t.sz=s.z
        t.local.compose(p,q,s)
      }
      if(o.matrixWorldAutoUpdate){
        if(parent)t.world.multiplyMatrices(parent.world,t.local)
        else t.world.copy(t.local)
        if(o.isCamera)o.matrixWorldInverse.copy(t.world).invert()
      }
      o.matrixWorldNeedsUpdate=false
    }
  }
}

// Indexed static geometry and unit shapes share a single pair of buffers.
// Matrices and materials occupy one tightly packed table per frame.
export class MeshBank {
  constructor(device,api,textures) {
    this.device=device
    this.api=api
    this.textures=textures
    this.verts=buffer(device,'vertices',32*800000,GPUBufferUsage.VERTEX)
    this.indices=buffer(device,'indices',4*1800000,GPUBufferUsage.INDEX)
    this.table=buffer(device,'instance data',capacity*stride*4,GPUBufferUsage.STORAGE)
    this.cache=new Map()
    this.vertexCount=this.indexCount=0
    this.unit=new api.Sphere()
  }
  geometry(g){
    let saved=this.cache.get(g)
    if(saved)return saved
    const {position,normal,uv}=g.attributes
    const verts=new Float32Array(position.count*8)
    const idx=g.index?Uint32Array.from(g.index.array):Uint32Array.from({length:position.count},(_,i)=>i)
    for(let i=0,k=0;i<position.count;i++){
      verts[k++]=position.getX(i);verts[k++]=position.getY(i);verts[k++]=position.getZ(i)
      verts[k++]=normal?.getX(i)??0;verts[k++]=normal?.getY(i)??0;verts[k++]=normal?.getZ(i)??1
      verts[k++]=uv?.getX(i)??0;verts[k++]=uv?.getY(i)??0
    }
    if((this.vertexCount+position.count)*32>this.verts.size || (this.indexCount+idx.length)*4>this.indices.size)
      throw Error('Mesh bank full')
    this.device.queue.writeBuffer(this.verts,this.vertexCount*32,verts)
    this.device.queue.writeBuffer(this.indices,this.indexCount*4,idx)
    if(!g.boundingSphere)g.computeBoundingSphere()
    saved={first:this.indexCount,base:this.vertexCount,count:idx.length,bounds:g.boundingSphere}
    this.cache.set(g,saved)
    this.vertexCount+=position.count;this.indexCount+=idx.length
    return saved
  }
  catalog(scene,g) {
    const entries=[]
    let slots=0
    // The two world roots have identity transforms. Do not force every
    // immobile descendant to multiply its matrix again when a door moves.
    if(g){
      scene.updateMatrixWorld(true)
      scene.matrixAutoUpdate=false
    }
    const excluded=new Set(g?.lab.floor.reflection.excludeObjects||[])
    const transforms=entries.transforms=g?new SceneTransforms():null
    const visit=(o,staticPart,model,pocket,skip,ancestors,parent)=>{
      const transform=transforms?.add(o,parent)
      staticPart ||=o===g?.lab.static
      model ||=o===g?.body.root
      pocket ||=!!o.isClippingGroup
      skip ||=excluded.has(o)
      if(o.material){
        const geo=this.geometry(o.geometry)
        const wet=o.material.isMeshStandardNodeMaterial && excluded.has(o)
        const simple=o.material.isMeshBasicMaterial || o.isSprite
        const flags=(model?4:0)|(wet?8:0)|(pocket?16:0)|(o.isSprite?32:0)
        const texture=this.textures.get(o.material.map)
        const self=o.isInstancedMesh
        const slot=entries.length
        const fixed=staticPart && !o.matrixAutoUpdate && ancestors.every(a=>!a.matrixAutoUpdate||a===g.lab.northWing||a===g.lab.archiveWing)
        entries.push({node:o,geo,staticPart,model,pocket,skip,flags,texture,ancestors,self,fixed,slot,transform,
          revision:-1,material:null,materialVersion:-1,source:null,layer:-1,twoSided:false,
          casts:!model&&!wet&&!self&&!simple&&!o.material.transparent&&!o.material.alphaTest,
          bounds:new this.api.Sphere(),count:0,id:slots,batchSize:0})
        slots+=self?o.instanceMatrix.count:1
      }
      if(o.children.length) {
        const path=ancestors.concat(o)
        for(const child of o.children)visit(child,staticPart,model,pocket,skip,path,transform)
      }
    }
    visit(scene,false,false,false,false,[])
    if(slots>capacity)throw Error('Instance table full')
    entries.slots=slots
    entries.rows=new Float32Array(slots*stride)
    entries.revisions=new Uint32Array(Math.ceil(entries.length/32))
    return entries
  }
  upload(scene,list,all=false) {
    if(list.transforms)list.transforms.update(all)
    else scene.updateMatrixWorld()
    const data=list.rows
    for(const e of list) {
      const o=e.node
      const m=o.material
      e.count=0
      if(!all){
        if(!m.visible||m.opacity<=.0001)continue
        if(e.transform){
          if(!e.transform.visible)continue
        }else{
        if(!o.visible)continue
        let hidden=false
        for(const a of e.ancestors)if(!a.visible){hidden=true;break}
        if(hidden)continue
        }
      }
      e.count=e.self?o.count:1
      if(!e.count)continue
      const moved=!e.transform||e.transform.revision!==e.revision
      if(moved){
        e.bounds.copy(e.geo.bounds).applyMatrix4(o.matrixWorld)
        if(e.transform)e.revision=e.transform.revision
        if(!e.self)data.set(o.matrixWorld.elements,e.id*stride)
      }
      const tex=m.map,glow=m.emissive,scale=m.emissiveIntensity??1
      let k=e.id*stride+16
      const fresh=e.material!==m||e.materialVersion!==m.version||tex!==e.source||e.count!==e.batchSize
      if(!fresh&&(!tex||tex.version===e.texture.version)){
        const c=m.color
        data[k]=c.r;data[k+1]=c.g;data[k+2]=c.b;data[k+3]=m.opacity
        if(glow){data[k+4]=glow.r*scale;data[k+5]=glow.g*scale;data[k+6]=glow.b*scale}
        if(e.self)this.instances(e,data)
        continue
      }
      e.material=m;e.materialVersion=m.version;e.source=tex
      const texture=this.textures.get(tex)
      const layer=m.transparent?(m.blending===2?3:2):m.alphaTest>0?1:0
      const twoSided=m.side===2&&!o.isSprite
      if(e.texture!==texture||e.layer!==layer||e.twoSided!==twoSided||e.count!==e.batchSize){
        list.revisions[e.slot>>>5]++
        e.batchSize=e.count;e.texture=texture;e.layer=layer;e.twoSided=twoSided
      }
      const flags=e.flags|(m.isMeshBasicMaterial||o.isSprite?1:0)|(m.emissiveMap?2:0)|(m.roughnessMap?64:0)
      data[k++]=m.color.r;data[k++]=m.color.g;data[k++]=m.color.b;data[k++]=m.opacity
      data[k++]=glow?glow.r*scale:0;data[k++]=glow?glow.g*scale:0;data[k++]=glow?glow.b*scale:0;data[k++]=m.roughness??1
      data[k++]=m.metalness??0;data[k++]=m.bumpMap?m.bumpScale:0;data[k++]=m.alphaTest||0;data[k++]=flags
      data[k++]=1;data[k++]=tex?.flipY?-1:1;data[k++]=0;data[k++]=tex?.flipY?1:0
      if(e.self)this.instances(e,data)
    }
    if(list.slots)this.device.queue.writeBuffer(this.table,0,data.buffer,0,list.slots*stride*4)
    return list.slots
  }
  instances(e,data){
    const src=e.node.instanceMatrix.array,base=e.id*stride
    for(let j=0;j<e.count;j++){
      const k=base+j*stride
      for(let i=0;i<16;i++)data[k+i]=src[j*16+i]
      if(j)data.copyWithin(k+16,base+16,base+32)
    }
  }
  bind(pass){
    pass.setVertexBuffer(0,this.verts)
    pass.setIndexBuffer(this.indices,'uint32')
  }
  dispose(){this.verts.destroy();this.indices.destroy();this.table.destroy()}
}
// A block holds 32 stable mesh slots. A visibility bitset is also the
// exact key to a reusable GPU command bundle. Matrices and light data stay
// live on the GPU. Textures and pipelines invalidate just their own block.
export class Packets {
  constructor(device,bank,record) {
    this.device=device
    this.bank=bank
    this.record=record
    this.output=[]
    this.reset()
  }
  reset() {
    this.cache=[]
    this.bits=new Int32Array(0)
  }
  start(entries) {
    if(this.entries!==entries || !this.bits.length) {
      this.entries=entries
      this.bits=new Int32Array(Math.ceil(entries.length/32))
      this.cache=Array.from(this.bits,()=>({groups:new Map(),revision:-1}))
    }else this.bits.fill(0)
  }
  include(e){this.bits[e.slot>>>5]|=1<<(e.slot&31)}
  execute(pass,context) {
    const list=this.output
    list.length=0
    for(let i=0;i<this.bits.length;i++){
      let mask=this.bits[i]
      if(!mask)continue
      const set=this.cache[i],entries=this.entries
      const revision=entries.revisions[i]
      const cache=set.groups
      if(revision!==set.revision){cache.clear();set.revision=revision}
      let commands=cache.get(mask)
      if(!commands){
        const enc=this.device.createRenderBundleEncoder(this.record.layout)
        this.bank.bind(enc)
        this.record.begin(enc,context)
        let left=mask
        while(left!==0){
          const bit=31-Math.clz32(left&-left)
          const e=entries[(i<<5)+bit]
          this.record.draw(enc,e,context)
          left&=left-1
        }
        commands=enc.finish()
        if(cache.size>=16)cache.delete(cache.keys().next().value)
        cache.set(mask,commands)
      }
      list.push(commands)
    }
    if(list.length)pass.executeBundles(list)
  }
}
