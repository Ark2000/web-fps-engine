// A block holds 32 stable mesh slots. A visibility bitset is also the
// exact key to a reusable D3D command bundle. Matrices and light data stay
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
