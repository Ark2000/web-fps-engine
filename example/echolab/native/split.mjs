import {buffer} from './gpu.mjs'

// Only the two auxiliary views use the curved-mesh LOD. The regular
// camera keeps every source triangle, including those on the wet floor.
export class SpatialBatches {
  constructor(bank,items,lightUV) {
    this.items=items
    this.parts=[]
    this.live=[]
    const {Vector3,MeshoptSimplifier:solver}=bank.api
    const mirror=this.mirror=items.slice()
    mirror.revisions=items.revisions
    const used=new Map()
    for(const e of items)used.set(e.geo,(used.get(e.geo)||0)+1)
    const measure=this.detail={full:0,auxiliary:0,meshes:0}
    const p=new Vector3()
    const cells=[],points=[],ids=new Map(),indices=[]
    const vertex=(xy,i)=>{
      const x=xy[3*i],y=xy[3*i+1],z=xy[3*i+2]
      const key=x+','+y+','+z
      let id=ids.get(key)
      if(id===undefined){id=points.length/3;points.push(x,y,z);ids.set(key,id)}
      return id
    }
    for(const e of items){
      if(!e.fixed||e.layer!==0||e.self||e.pocket||used.get(e.geo)!==1){
        if(e.casts)this.live.push(e)
        continue
      }
      const mesh=e.node,g=mesh.geometry
      const pos=g.attributes.position
      const index=g.index?.array
      const hasChart=i=>lightUV[(e.geo.base+i)*2]>0&&!e.twoSided
      const regular=[],planar=[]
      for(let i=0;i<e.geo.count;i+=3){
        const a=index?index[i]:i,b=index?index[i+1]:i+1,c=index?index[i+2]:i+2
        const dest=hasChart(a)?planar:regular
        dest.push(a,b,c)
      }
      e.baked=regular.length===0
      if(planar.length&&regular.length)e.firstBaked=regular.length
      const full=Uint32Array.from(regular.concat(planar))
      if(full.length!==e.geo.count)throw Error('Main vertex index count changed')
      bank.device.queue.writeBuffer(bank.indices,4*e.geo.first,full)
      if(!e.casts)continue
      const xy=new Float32Array(3*pos.count)
      for(let i=0;i<pos.count;i++)p.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld).toArray(xy,i*3)
      let lod=full
      if(regular.length>300&&solver?.supported){
        const [simple,error]=solver.simplify(full.subarray(0,regular.length),xy,3,
          Math.floor(regular.length*.16/3)*3,.005,['Permissive','ErrorAbsolute'])
        if(simple.length>0&&simple.length<regular.length*.91&&error<=.005&&
           (bank.indexCount+simple.length+planar.length)*4<bank.indices.size){
          const first=bank.indexCount
          lod=new Uint32Array(simple.length+planar.length)
          lod.set(simple);lod.set(planar,simple.length)
          bank.indexCount+=lod.length
          bank.device.queue.writeBuffer(bank.indices,4*first,lod)
          measure.full+=full.length/3;measure.auxiliary+=lod.length/3;measure.meshes++
          const reflected={...e,geo:{...e.geo,first,count:lod.length},firstBaked:planar.length?simple.length:0}
          mirror[e.slot]=reflected
          this.parts.push({e,reflected})
        }
      }
      // In a depth-only view, materials, normals and UV seams disappear.
      // Retain one copy of each world-space position. Within a room keep
      // nearby pieces contiguous even if their visible materials differ.
      const step=1.8
      const bins=new Map()
      const packed=new Uint32Array(pos.count)
      for(let i=0;i<pos.count;i++)packed[i]=vertex(xy,i)
      for(let i=0;i<lod.length;i+=3){
        const a=lod[i],b=lod[i+1],c=lod[i+2]
        const cell=k=>Math.floor((xy[a*3+k]+xy[b*3+k]+xy[c*3+k])/(3*step))
        const key=cell(0)+128*(cell(1)+128*cell(2))
        let block=bins.get(key)
        if(!block){block=[];bins.set(key,block)}
        block.push(packed[a],packed[b],packed[c])
      }
      for(const [key,block] of bins)cells.push({key,block,e})
    }
    const segments=this.segments=[]
    cells.sort((a,b)=>a.key-b.key)
    for(const {block,e} of cells){
      let lx=Infinity,ly=Infinity,lz=Infinity,hx=-Infinity,hy=-Infinity,hz=-Infinity
      const first=indices.length
      for(const id of block){
        const x=points[3*id],y=points[3*id+1],z=points[3*id+2]
        lx=Math.min(lx,x);ly=Math.min(ly,y);lz=Math.min(lz,z)
        hx=Math.max(hx,x);hy=Math.max(hy,y);hz=Math.max(hz,z)
        indices.push(id)
      }
      const center=new Vector3((hx+lx)*.5,(hy+ly)*.5,(hz+lz)*.5)
      const radius=.5*Math.hypot(hx-lx,hy-ly,hz-lz)+.00001
      segments.push({e,first,count:block.length,bounds:{center,radius}})
    }
    measure.casterVertices=points.length/3
    measure.casterCells=cells.length
    const d=bank.device
    const upload=(data,name,usage)=>{
      const b=buffer(d,name,Math.max(4,data.byteLength),usage)
      if(data.length)d.queue.writeBuffer(b,0,data)
      return b
    }
    this.positions=upload(new Float32Array(points),'welded shadow positions',GPUBufferUsage.VERTEX)
    const short=points.length/3<=65536
    if(short&&indices.length%2)indices.push(0)
    this.indices=upload(short?new Uint16Array(indices):new Uint32Array(indices),'shadow clusters',GPUBufferUsage.INDEX)
    this.format=short?'uint16':'uint32'
  }
  update(){
    for(const {e,reflected:r} of this.parts){
      r.count=e.count;r.texture=e.texture;r.twoSided=e.twoSided;r.layer=e.layer
    }
    return this
  }
  dispose(){this.positions.destroy();this.indices.destroy()}
}
