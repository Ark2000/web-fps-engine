import { Packets } from '../template/src/gpu-shared.mjs'
export { Packets }

export const worldPackets=(renderer,view,mirror)=>new Packets(renderer.device,renderer.bank,{
  layout:{colorFormats:[renderer.hdrFormat],depthStencilFormat:'depth32float'},
  begin(enc) {
    this.pipeline=-1;this.material=null
    this.rigid=false
    enc.setBindGroup(0,view.bind)
  },
  draw(enc,item) {
    const fixed=(item.flags&8)&&!mirror?26:24+Number(mirror)
    const mixed=item.firstBaked&&item.layer===0&&!item.twoSided
    const index=item.layer===0&&!item.twoSided&&item.baked?fixed:
      item.curve&&item.layer===0&&!item.twoSided?27+Number(mirror):item.layer+(item.twoSided?4:0)+(mirror?8:0)
    if(this.rigid!==(index>=24)){
      this.rigid=index>=24
      enc.setVertexBuffer(0,this.rigid?renderer.irradiance.verts:renderer.bank.verts)
    }
    if(this.pipeline!==index){enc.setPipeline(renderer.programs[index]);this.pipeline=index}
    if(this.material!==item.texture){
      enc.setBindGroup(1,item.texture.bind)
      this.material=item.texture
    }
    const a=item.geo
    if(mixed){
      enc.drawIndexed(item.firstBaked,item.count,a.first,a.base,item.id)
      enc.setPipeline(renderer.programs[fixed]);this.pipeline=fixed
      enc.drawIndexed(a.count-item.firstBaked,item.count,a.first+item.firstBaked,a.base,item.id)
    }else enc.drawIndexed(a.count,item.count,a.first,a.base,item.id)
  },
})

export const shadowPackets=(shadow,index)=>new Packets(shadow.d,shadow.bank,{
  layout:{colorFormats:[],depthStencilFormat:'depth32float'},
  begin(enc) {
    enc.setPipeline(shadow.pipe)
    enc.setBindGroup(0,shadow.bind,[index*256])
  },
  draw(enc,item) {
    const a=item.geo
    enc.drawIndexed(a.count,item.count,a.first,a.base,item.id)
  },
})
