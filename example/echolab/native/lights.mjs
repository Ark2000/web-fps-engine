import { buffer, bg, texture, zAttachment } from './gpu.mjs'
import { vertexFormat } from './resources.mjs'
import { shadowPackets } from './packets.mjs'
const faces=[
  [[0,0,1],[0,1,0],[1,0,0]], [[0,0,-1],[0,1,0],[-1,0,0]],
  [[1,0,0],[0,0,1],[0,1,0]], [[1,0,0],[0,0,-1],[0,-1,0]],
  // Direct3D cube lookup uses (world.x, world.y, -world.z).
  [[1,0,0],[0,1,0],[0,0,-1]], [[-1,0,0],[0,1,0],[0,0,1]],
]
const nearest=(p,a)=>Math.max(0,a-p,p-a-1)
export function lightGrid(lights,grid){
  for(let z=0,c=0;z<30;z++)for(let y=0;y<6;y++)for(let x=0;x<16;x++){
    let mask=0
    for(let i=0;i<lights.length;i++) {
      const {position:p,distance:r}=lights[i]
      const d=nearest(p.x,x-8)**2+nearest(p.y,y-1)**2+nearest(p.z,z-20)**2
      if(d<=r*r)mask|=1<<i
    }
    grid[c++]=mask
  }
}

export class Shadows {
  constructor(device,api,g,bank,mod) {
    this.d=device;this.bank=bank
    this.packets=[]
    const {Vector3}=api
    this.pos=new Vector3()
    this.dir=new Vector3()
    this.right=new Vector3()
    this.up=new Vector3()
    this.y=new Vector3(0,1,0)
    this.lastFlame=new Vector3(1e5,1e5,1e5)
    this.all=g.o.scene
    const l=g.lab
    const fixed=[...l.bulbs,l.duty,l.beacon,l.red,l.hall]
    if(fixed.length!==13)throw Error('Expected 13 permanent fixtures')
    this.lights=[...fixed,l.flame]
    this.data=new Float32Array(14*8+2880)
    lightGrid(fixed,new Uint32Array(this.data.buffer,14*8*4))
    this.grid=buffer(device,'room light clusters',this.data.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.UNIFORM)
    device.queue.writeBuffer(this.grid,0,this.data)
    this.map=device.createTexture({label:'local light depth',size:[512,512,84],format:'depth32float',
      usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING})
    this.spot=texture(device,'torch depth',1024,1024,'depth32float')
    this.views=Array.from({length:84},(_,i)=>this.map.createView({dimension:'2d',baseArrayLayer:i,arrayLayerCount:1}))
    this.views.push(this.spot.createView())
    this.sampler=device.createSampler({compare:'less-equal',minFilter:'linear',magFilter:'linear'})
    this.cameras=new Float32Array(85*64)
    this.buff=buffer(device,'shadow views',this.cameras.byteLength,GPUBufferUsage.UNIFORM)
    const layout=device.createBindGroupLayout({entries:[
      {binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:'read-only-storage'}},
      {binding:9,visibility:GPUShaderStage.VERTEX,buffer:{type:'uniform',hasDynamicOffset:true,minBindingSize:64}}
    ]})
    this.bind=bg(device,layout,[{buffer:bank.table},,,,,,,,,{buffer:this.buff,size:64}])
    const graph=device.createPipelineLayout({bindGroupLayouts:[layout]})
    const pipeline=(entryPoint,format)=>device.createRenderPipeline({label:entryPoint,layout:graph,
      vertex:{module:mod,entryPoint,buffers:[format]},
      fragment:entryPoint==='vsShadow'?{module:mod,entryPoint:'fsMovingDepth',targets:[]}:undefined,
      primitive:{topology:'triangle-list',cullMode:'none'},
      depthStencil:{depthWriteEnabled:true,depthCompare:'less',format:'depth32float'}})
    this.pipe=pipeline('vsShadow',vertexFormat)
    this.fixed=pipeline('vsFixedShadow',{arrayStride:12,attributes:[{shaderLocation:0,offset:0,format:'float32x3'}]})
  }
  cubeTransforms(i) {
    const p=this.lights[i].position
    const near=i===13?.009:.05
    for(let j=0;j<6;j++) {
      const [x,y,z]=faces[j]
      const k=(i*6+j)*64
      p.toArray(this.cameras,k);this.cameras[k+3]=near
      this.cameras.set(x,k+4);this.cameras.set(y,k+8);this.cameras.set(z,k+12)
      this.cameras[k+15]=20/(20-near)
    }
  }
  draw(enc,index,entries,permanent,range,stats){
    const pass=enc.beginRenderPass({colorAttachments:[],depthStencilAttachment:zAttachment(this.views[index]),
      timestampWrites:this.ts?.('shadow')})
    this.ts=undefined
    const bundles=permanent?null:(this.packets[index]??=shadowPackets(this,index))
    if(bundles)bundles.start(entries.items)
    else{
      this.bank.bind(pass)
      pass.setPipeline(this.pipe)
      pass.setBindGroup(0,this.bind,[index*256])
    }
    const k=index*64,m=this.cameras
    const vx=m[k],vy=m[k+1],vz=m[k+2]
    const side=Math.sqrt(1+m[k+4]**2+m[k+5]**2+m[k+6]**2)
    const visible=b=>{
      const c=b.center,x=c.x-vx,y=c.y-vy,z=c.z-vz,r=b.radius
      if(x*x+y*y+z*z>(range+r)**2)return false
      const depth=x*m[k+12]+y*m[k+13]+z*m[k+14]
      if(depth<=-r)return false
      const radius=depth+side*r
      return Math.abs(x*m[k+4]+y*m[k+5]+z*m[k+6])<=radius &&
        Math.abs(x*m[k+8]+y*m[k+9]+z*m[k+10])<=radius
    }
    if(!permanent){
      pass.setPipeline(this.fixed)
      pass.setBindGroup(0,this.bind,[index*256])
      pass.setVertexBuffer(0,entries.positions)
      pass.setIndexBuffer(entries.indices,entries.format)
      // The index stream follows the cells, so consecutive visible spans
      // merge across any number of distinct materials in a single draw.
      let begin=0,end=0
      for(const cell of entries.segments){
        if(!cell.e.count||!visible(cell.bounds))continue
        if(cell.first!==end){
          if(end>begin){pass.drawIndexed(end-begin,1,begin);stats.shadowDraws++}
          begin=cell.first
        }
        end=cell.first+cell.count
        stats.shadowTris+=cell.count/3
      }
      if(end>begin){pass.drawIndexed(end-begin,1,begin);stats.shadowDraws++}
    }
    for(const e of (permanent?entries:entries.live)){
      if(!e.count||!e.casts||(permanent&&!e.staticPart)||!visible(e.bounds))continue
      const a=e.geo
      if(bundles)bundles.include(e)
      else pass.drawIndexed(a.count,e.count,a.first,a.base,e.id)
      stats.shadowDraws++;stats.shadowTris+=a.count*e.count/3
    }
    bundles?.execute(pass)
    pass.end()
  }
  bake(entries) {
    const encoder=this.d.createCommandEncoder()
    for(let i=0;i<13;i++)this.cubeTransforms(i)
    this.d.queue.writeBuffer(this.buff,0,this.cameras)
    const stats={shadowDraws:0,shadowTris:0}
    for(let i=0;i<13;i++)for(let f=0;f<6;f++)this.draw(encoder,i*6+f,entries,true,this.lights[i].distance,stats)
    this.d.queue.submit([encoder.finish()])
    return stats
  }
  sync(nominal=false){
    for(let i=0,k=0;i<14;i++){
      const {position:p,color:c,intensity,distance:r,decay:exp,userData}=this.lights[i]
      const w=nominal?(userData.base??intensity):intensity
      this.data[k++]=p.x;this.data[k++]=p.y;this.data[k++]=p.z;this.data[k++]=r
      this.data[k++]=c.r*w;this.data[k++]=c.g*w;this.data[k++]=c.b*w;this.data[k++]=exp
    }
    this.d.queue.writeBuffer(this.grid,0,this.data.buffer,0,14*8*4)
  }
  update(enc,g,entries,stats,ts){
    this.ts=ts
    const l=g.lab
    this.sync()
    const spot=l.flash.spot
    spot.getWorldPosition(this.pos)
    spot.target.getWorldPosition(this.dir).sub(this.pos).normalize()
    this.right.crossVectors(this.dir,this.y).normalize()
    this.up.crossVectors(this.right,this.dir).normalize()
    if(spot.intensity>.0001){
      const k=84*64,m=this.cameras
      this.pos.toArray(m,k);m[k+3]=.008
      const inv=1/Math.tan(spot.angle)
      this.right.multiplyScalar(inv).toArray(m,k+4)
      this.up.multiplyScalar(inv).toArray(m,k+8)
      this.right.multiplyScalar(1/inv);this.up.multiplyScalar(1/inv)
      this.dir.toArray(m,k+12);m[k+15]=16/15.992
      this.d.queue.writeBuffer(this.buff,k*4,m.buffer,k*4,64)
      this.draw(enc,84,entries,false,16,stats)
      spot.shadow.needsUpdate=false
    }
    const flame=l.flame
    if(flame.intensity>.0001 && (flame.shadow.needsUpdate || this.lastFlame.distanceToSquared(flame.position)>.006**2)) {
      this.cubeTransforms(13)
      this.d.queue.writeBuffer(this.buff,78*256,this.cameras.buffer,78*256,6*256)
      for(let j=78;j<84;j++)this.draw(enc,j,entries,false,flame.distance,stats)
      this.lastFlame.copy(flame.position)
      flame.shadow.needsUpdate=false
    }
  }
  dispose(){this.buff.destroy();this.map.destroy();this.grid.destroy();this.spot.destroy()}
}
