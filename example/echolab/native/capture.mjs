import {createCanvas,ImageData} from '@napi-rs/canvas'
import {writeFileSync} from 'node:fs'
export class Capture {
  constructor(device,w,h,format='bgra8unorm'){
    this.d=device;this.w=w;this.h=h
    this.format=format
    this.tex=device.createTexture({label:'offline capture',size:[w,h],format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
    this.view=this.tex.createView()
  }
  async pixels(){
    const {w,h,d}=this
    const pitch=Math.ceil(w/64)*256
    const sink=d.createBuffer({size:pitch*h,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
    try{
      const e=d.createCommandEncoder()
      e.copyTextureToBuffer({texture:this.tex},{buffer:sink,bytesPerRow:pitch},[w,h])
      d.queue.submit([e.finish()])
      await sink.mapAsync(GPUMapMode.READ)
      const a=new Uint8Array(sink.getMappedRange())
      const bytes=new Uint8ClampedArray(w*h*4)
      for(let y=0;y<h;y++)bytes.set(a.subarray(y*pitch,y*pitch+4*w),4*w*y)
      if(this.format.startsWith('bgra'))for(let i=0;i<bytes.length;i+=4){
        const r=bytes[i];bytes[i]=bytes[i+2];bytes[i+2]=r
      }
      return bytes
    }finally{sink.destroy()}
  }
  async save(file,preview=false){
    const data=await this.pixels(),c=createCanvas(this.w,this.h)
    c.getContext('2d').putImageData(new ImageData(data,this.w,this.h),0,0)
    writeFileSync(file,c.toBuffer('image/png'))
    if(preview){
      const small=createCanvas(960,Math.round(this.h*960/this.w))
      small.getContext('2d').drawImage(c,0,0,small.width,small.height)
      writeFileSync(file.replace('.png','-s.png'),small.toBuffer('image/png'))
    }
    return data
  }
  dispose(){this.tex.destroy()}
}
