import {bg,buffer,color,texture} from './gpu.mjs'

// Rigid surfaces don't need another object transform, inverse-transpose
// normal or secondary UV buffer fetch when the camera moves.
export const rigidFormat={arrayStride:32,attributes:[
  {shaderLocation:0,offset:0,format:'float32x3'},
  {shaderLocation:1,offset:12,format:'snorm16x4'},
  {shaderLocation:2,offset:20,format:'float32x2'},
  {shaderLocation:3,offset:28,format:'unorm16x2'},
]}
function worldVertices(r,uv) {
  const {Vector3,Matrix3}=r.api
  const xyz=new Vector3(),matrix=new Matrix3()
  const data=new ArrayBuffer(r.bank.vertexCount*32)
  const f=new Float32Array(data),n=new Int16Array(data),u=new Uint16Array(data)
  for(const e of r.catalog){
    if(!e.fixed||e.self||e.layer!==0||e.twoSided)continue
    const m=e.node,g=m.geometry
    const {position,normal,uv:source}=g.attributes
    if(!normal||!g.index||m.material.isMeshBasicMaterial||m.isSprite)continue
    let mapped=false
    for(let j=0;j<position.count;j++)if(uv[(e.geo.base+j)*2]){mapped=true;break}
    if(!mapped)continue
    const flip=m.material.map?.flipY
    e.rigid=true
    matrix.getNormalMatrix(m.matrixWorld)
    for(let i=0;i<position.count;i++){
      const id=e.geo.base+i,k=id*8
      xyz.fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld).toArray(f,k)
      xyz.fromBufferAttribute(normal,i).applyMatrix3(matrix).normalize()
      n[k*2+6]=Math.round(xyz.x*32767)
      n[k*2+7]=Math.round(xyz.y*32767)
      n[k*2+8]=Math.round(xyz.z*32767)
      f[k+5]=source?.getX(i)??0
      const v=source?.getY(i)??0
      f[k+6]=flip?1-v:v
      u[k*2+14]=Math.round(Math.abs(uv[id*2])*65535)
      u[k*2+15]=Math.round(uv[id*2+1]*65535)
    }
  }
  const verts=buffer(r.device,'rigid surface vertices',data.byteLength,GPUBufferUsage.VERTEX)
  r.device.queue.writeBuffer(verts,0,data)
  return verts
}

// Build a secondary UV channel only for rigid, planar surfaces. Components
// share indexed vertices, and are measured in world units rather than in
// the source material's repeating UVs. Curves and live props stay dynamic.
export function chartsFor(bank,items,density=30) {
  const {Vector3,Matrix3}=bank.api
  const uses=new Map()
  for(const e of items)uses.set(e.geo,(uses.get(e.geo)||0)+1)
  const charts=[]
  const xyz=new Vector3(),normal=new Vector3(),v=new Vector3(),u=new Vector3()
  const axis=new Vector3(),matrix=new Matrix3()
  let total=0,area=0
  for(const e of items){
    if(!e.fixed||e.layer!==0||e.model||e.self||e.pocket||uses.get(e.geo)!==1)continue
    const mesh=e.node,g=mesh.geometry
    if(mesh.material.isMeshBasicMaterial||mesh.isSprite)continue
    const pos=g.attributes.position,n=g.attributes.normal,idx=g.index?.array
    if(!n||!idx)continue
    matrix.getNormalMatrix(mesh.matrixWorld)
    const parent=new Int32Array(pos.count)
    for(let i=0;i<parent.length;i++)parent[i]=i
    const find=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
    for(let i=0;i<idx.length;i+=3){
      const root=find(idx[i])
      parent[find(idx[i+1])]=root
      parent[find(idx[i+2])]=root
    }
    const groups=new Map()
    for(let j=0;j<pos.count;j++){
      const id=find(j)
      let group=groups.get(id)
      if(!group){group=[];groups.set(id,group)}
      group.push(j)
    }
    for(const group of groups.values()){
      if(group.length<3)continue
      normal.fromBufferAttribute(n,group[0]).applyMatrix3(matrix).normalize()
      if(normal.lengthSq()<.999)continue
      if(group.some(j=>xyz.fromBufferAttribute(n,j).applyMatrix3(matrix).normalize().dot(normal)<.99995))continue
      if(Math.abs(normal.y)>.9)axis.set(0,0,1)
      else axis.set(0,1,0)
      u.crossVectors(axis,normal).normalize()
      v.crossVectors(normal,u)
      let x1=Infinity,x2=-Infinity,y1=Infinity,y2=-Infinity,z1=Infinity,z2=-Infinity
      for(const j of group){
        xyz.fromBufferAttribute(pos,j).applyMatrix4(mesh.matrixWorld)
        const x=u.dot(xyz),y=v.dot(xyz),z=normal.dot(xyz)
        x1=Math.min(x1,x);x2=Math.max(x2,x);y1=Math.min(y1,y);y2=Math.max(y2,y)
        z1=Math.min(z1,z);z2=Math.max(z2,z)
      }
      if(z2-z1>.001||x2-x1<.00001||y2-y1<.00001)continue
      const surface=(x2-x1)*(y2-y1)
      if(surface<.00016)continue
      // Keep the desk lamp's thin linkage legible on the wall behind it.
      const deskWall=Math.abs(normal.z)>.99 && Math.abs(z1+8.257)<.03 && surface>1
      const rate=deskWall?180:density*((e.flags&8)?1.6:surface>2?1.22:1)
      const w=Math.ceil((x2-x1)*rate)+2,h=Math.ceil((y2-y1)*rate)+2
      // One-pixel gutters sample the actual irradiance on the plane.
      const origin=u.clone().multiplyScalar(x1-1/rate).addScaledVector(v,y1-1/rate).addScaledVector(normal,z1)
      charts.push({w,h,origin,u:u.clone(),v:v.clone(),normal:normal.clone(),rate,group,e})
      area+=surface;total+=w*h
    }
  }
  charts.sort((a,b)=>b.h-a.h||b.w-a.w)
  const width=2048
  let x=0,y=0,row=0
  let data=new Float32Array(charts.length*20)
  const uv=new Float32Array(bank.vertexCount*2)
  for(let i=0;i<charts.length;i++){
    const {w,h,origin,u,v,normal,group,e,rate}=charts[i]
    if(w>width)throw Error('Oversized lighting chart')
    if(x+w>width){x=0;y+=row;row=0}
    const k=i*20,mesh=e.node,pos=mesh.geometry.attributes.position
    data.set([x,y,w,h],k)
    origin.toArray(data,k+4);u.toArray(data,k+8);v.toArray(data,k+12);normal.toArray(data,k+16)
    data[k+7]=1/rate
    for(const j of group){
      const l=(e.geo.base+j)*2
      xyz.fromBufferAttribute(pos,j).applyMatrix4(mesh.matrixWorld).sub(origin)
      uv[l]=x+xyz.dot(u)*rate
      uv[l+1]=y+xyz.dot(v)*rate
    }
    x+=w;row=Math.max(row,h)
  }
  // Non-planar components still have a well-defined position and normal
  // at each vertex. Allocate a single light sample per corner and let the
  // rasterizer interpolate incident light, never the packed light IDs.
  let count=0
  const curves=[]
  for(const e of items){
    if(!e.fixed||e.layer!==0||e.twoSided||e.model||e.self||e.pocket||uses.get(e.geo)!==1)continue
    const mesh=e.node,g=mesh.geometry
    if(mesh.material.isMeshBasicMaterial||mesh.isSprite||!g.index||!g.attributes.normal)continue
    const pos=g.attributes.position
    let missing=0
    for(let i=0;i<pos.count;i++)if(!uv[2*(e.geo.base+i)])missing++
    if(!missing)continue
    curves.push(e);e.curve=true;count+=missing
  }
  const base=y+row
  if(count){
    const primary=data
    data=new Float32Array(primary.length+count*20)
    data.set(primary)
    let point=0
    for(const e of curves){
      const mesh=e.node,{position:pos,normal:n}=mesh.geometry.attributes
      matrix.getNormalMatrix(mesh.matrixWorld)
      for(let i=0;i<pos.count;i++){
        const a=2*(e.geo.base+i)
        if(uv[a])continue
        const k=primary.length+point*20
        const u=point%width,v=base+Math.floor(point/width)
        uv[a]=-(u+.5);uv[a+1]=v+.5
        data[k]=u;data[k+1]=v;data[k+2]=1;data[k+3]=1
        xyz.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld).toArray(data,k+4)
        normal.fromBufferAttribute(n,i).applyMatrix3(matrix).normalize().toArray(data,k+16)
        point++
      }
    }
  }
  const height=Math.max(16,Math.ceil((base+Math.ceil(count/width))/16)*16)
  if(height>8192)throw Error('Lighting atlas exceeded size limit')
  for(let i=0;i<uv.length;i+=2){uv[i]/=width;uv[i+1]/=height}
  for(let i=0;i<data.length;i+=20){data[i+11]=1/width;data[i+15]=1/height}
  return {uv,data,width,height,report:{area,texels:total+count,width,height,charts:charts.length,vertices:count}}
}

// Build in VRAM after the permanent depth cubes. Neither the incident light
// colours of switchable fixtures nor a camera position are baked into them.
export class Lightmap {
  constructor(r,world){
    const d=r.device
    const {uv,data,width,height,report}=chartsFor(r.bank,r.catalog)
    this.report=report
    this.coords=uv
    this.verts=worldVertices(r,uv)
    this.charts=buffer(d,'light chart bases',data.byteLength,GPUBufferUsage.STORAGE)
    d.queue.writeBuffer(this.charts,0,data)
    this.fixed=texture(d,'permanent diffuse',width,height,r.hdrFormat)
    this.key=texture(d,'incident direction and gate',width,height,'rgba8unorm')
    this.control=texture(d,'switched irradiance coefficients',width,height,'rgba8unorm')
    this.portal=texture(d,'irradiance through the moving door',width,height,r.hdrFormat)
    this.a=this.fixed.createView()
    this.b=this.control.createView()
    this.c=this.portal.createView()
    this.ids=this.key.createView()
    this.pipeline=d.createRenderPipeline({
      label:'bake local irradiance',layout:'auto',
      vertex:{module:world,entryPoint:'vsBake'},
      fragment:{module:world,entryPoint:'fsBake',targets:[{format:this.fixed.format},{format:this.control.format},{format:this.portal.format},{format:this.key.format}]},
      primitive:{topology:'triangle-list',cullMode:'none'}
    })
  }
  bake(r){
    const {device:d,lights,api:{aperture:gate}}=r
    const f=r.main.data
    f[43]=-1.303
    f.set([gate.right,gate.top,gate.front,gate.back],76)
    d.queue.writeBuffer(r.main.buffer,0,f)
    lights.sync(true)
    const groups=[,{buffer:r.main.buffer},,lights.map.createView({dimension:'cube-array'}),lights.sampler]
    groups[13]={buffer:this.charts}
    groups[15]={buffer:lights.grid,size:448}
    const bind=bg(d,this.pipeline.getBindGroupLayout(0),groups)
    const enc=d.createCommandEncoder()
    const pass=enc.beginRenderPass({colorAttachments:[color(this.a),color(this.b),color(this.c),color(this.ids)]})
    pass.setPipeline(this.pipeline)
    pass.setBindGroup(0,bind)
    pass.draw(6,this.report.charts+this.report.vertices)
    pass.end()
    d.queue.submit([enc.finish()])
    this.charts.destroy()
    this.pipeline=null
    return this.report
  }
  dispose(){this.verts.destroy();this.fixed.destroy();this.control.destroy();this.portal.destroy();this.key.destroy()}
}
