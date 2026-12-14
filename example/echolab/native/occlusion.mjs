import {buffer} from './gpu.mjs'

// A conservative subset of the actual triangles, never bounding boxes.
// Keep each vertex in its original coordinate space so that both passes
// share the same matrix arithmetic. Only large, fixed opaque faces qualify.
export class Occluders {
  constructor(r,mod) {
    const {device:d,api:{Vector3},g}=r
    const graph=d.createPipelineLayout({bindGroupLayouts:[r.frameLayout]})
    const pipeline=twoSided=>d.createRenderPipeline({
      label:'architectural depth',layout:graph,
      vertex:{module:mod,entryPoint:'vsOccluder',buffers:[{arrayStride:16,attributes:[{shaderLocation:0,offset:0,format:'float32x4'}]}]},
      fragment:{module:mod,entryPoint:'fsDepth',targets:[{format:r.hdrFormat,writeMask:0}]},
      primitive:{topology:'triangle-list',cullMode:twoSided?'none':'back'},
      depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'less',depthBias:2}
    })
    const a=new Vector3(),b=new Vector3(),c=new Vector3(),v=new Vector3()
    const zones=[g.lab.northWing,g.lab.archiveWing,g.lab.static]
    const vertices=[]
    this.groups=[]
    const pipes=[pipeline(false),pipeline(true)]
    for(const zone of zones)for(const side of [0,1]){
      const start=vertices.length/4
      const items=[]
      for(const e of r.catalog) {
        if(!(e.fixed||(e.flags&8))||e.self||e.layer!==0||e.pocket||+e.twoSided!==side)continue
        if((zones.find(o=>e.ancestors.includes(o))||g.lab.static)!==zone)continue
        const o=e.node
        const geom=o.geometry,position=geom.attributes.position
        const id=k=>geom.index?geom.index.array[k]:k
        const point=(x,i)=>x.fromBufferAttribute(position,id(i)).applyMatrix4(o.matrixWorld)
        const append=i=>{
          v.fromBufferAttribute(position,id(i))
          if(e.rigid)v.applyMatrix4(o.matrixWorld)
          vertices.push(v.x,v.y,v.z,e.rigid?-1:e.id)
        }
        const begin=vertices.length
        for(let i=0;i<e.geo.count;i+=3){
          point(a,i);point(b,i+1);point(c,i+2)
          if(b.sub(a).cross(c.sub(a)).lengthSq()<.0002)continue
          append(i);append(i+1);append(i+2)
        }
        if(vertices.length!==begin)items.push(e)
      }
      const count=vertices.length/4-start
      if(count)this.groups.push({count,start,pipeline:pipes[side],items})
    }
    this.count=vertices.length/12
    this.verts=buffer(d,'large architectural faces',Math.max(16,vertices.length*4),GPUBufferUsage.VERTEX)
    if(vertices.length)d.queue.writeBuffer(this.verts,0,new Float32Array(vertices))
  }
  draw(pass,view,stats) {
    pass.setBindGroup(0,view.bind)
    pass.setVertexBuffer(0,this.verts)
    for(const {pipeline,items,count,start} of this.groups){
      // If a scripted object disappears, err in favour of more shading.
      if(items.some(item=>!item.count||item.layer!==0))continue
      pass.setPipeline(pipeline)
      pass.draw(count,1,start)
      stats.depthDraws++
      stats.depthTris+=count/3
    }
  }
  dispose(){this.verts.destroy()}
}
