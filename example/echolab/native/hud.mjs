// The HUD is a native, full-size, premultiplied Skia bitmap. Text changes
// only a few rows at a time. Compare whole 16-row strips in native code,
// then crop changed rows down to a compact transfer. This also handles
// disappearing text and translucent pixels exactly.
export class HudUpload {
  constructor(w,h) {
    this.stride=w*4
    this.rows=h
    this.previous=Buffer.alloc(this.stride*h)
    this.pending=Buffer.allocUnsafe(this.stride*h)
    this.band=Math.ceil(h/32)
    this.zeros=Buffer.alloc(this.stride*this.band)
    this.mask=0
    this.valid=false
  }
  coverage(start=0,rows=this.rows){
    const n=this.band*this.stride,last=Math.ceil((start+rows)/this.band)
    for(let slot=Math.floor(start/this.band);slot<last;slot++){
      const at=slot*n,end=Math.min(this.previous.length,at+n)
      const bit=1<<slot
      if(this.previous.compare(this.zeros,0,end-at,at,end)===0)this.mask&=~bit
      else this.mask|=bit
    }
  }
  region(queue,texture,{x,y,w,h},data){
    const pitch=w*4
    if(!this.valid||data.length!==pitch*h||x<0||y<0||(x+w)*4>this.stride||y+h>this.rows)
      throw Error('Invalid HUD subregion')
    // A switch label can change two characters in an otherwise empty
    // tile. Trim unchanged rows and columns, including transparent erases.
    const {stride,previous,pending}=this
    const words=new Uint32Array(data.buffer,data.byteOffset,data.length/4)
    const prior=new Uint32Array(previous.buffer,previous.byteOffset,previous.length/4)
    let top=h,end=0,left=w,right=0
    for(let row=0;row<h;row++){
      const start=(y+row)*stride+x*4
      if(previous.compare(data,row*pitch,(row+1)*pitch,start,start+pitch)===0)continue
      top=Math.min(top,row);end=row+1
      const a=start/4,b=row*w
      let l=0,r=w
      while(l<left&&prior[a+l]===words[b+l])l++
      while(r>right&&prior[a+r-1]===words[b+r-1])r--
      left=Math.min(left,l);right=Math.max(right,r)
    }
    if(end===0)return 0
    const width=right-left,height=end-top,span=width*4
    for(let row=top;row<end;row++){
      const src=row*pitch+left*4
      data.copy(previous,(y+row)*stride+(x+left)*4,src,src+span)
      data.copy(pending,(row-top)*span,src,src+span)
    }
    const bytes=span*height
    queue.writeTexture({texture,origin:[x+left,y+top]},pending.subarray(0,bytes),
      {bytesPerRow:span},[width,height])
    this.coverage(y+top,height)
    return bytes
  }
  send(queue,texture,source) {
    const {stride:p,rows:h,previous:old,pending:buf}=this
    if(source.length!==old.length)throw Error('HUD bitmap size mismatch')
    if(!this.valid){
      queue.writeTexture({texture},source,{bytesPerRow:p},[p/4,h])
      source.copy(old)
      this.coverage()
      this.valid=true
      return source.length
    }
    let bytes=0
    const oldWords=new Uint32Array(old.buffer,old.byteOffset,old.length/4)
    const words=new Uint32Array(source.buffer,source.byteOffset,source.length/4)
    const w=p/4
    for(let y=0;y<h;){
      const step=16
      const top=y
      let end=Math.min(h,top+step)
      const equal=(a,b)=>old.compare(source,a*p,b*p,a*p,b*p)===0
      if(equal(top,end)){y=end;continue}
      while(end<h && !equal(end,Math.min(h,end+step)))end=Math.min(h,end+step)
      let first=w,last=-1
      for(;y<end;y++){
        const base=y*w
        let l=0,r=w-1
        while(l<first && oldWords[base+l]===words[base+l])l++
        first=Math.min(l,first)
        while(r>last && oldWords[base+r]===words[base+r])r--
        last=Math.max(r,last)
        if(first===0&&last===w-1)break
      }
      y=end
      const width=last-first+1
      if(width<=0)continue
      const pitch=width*4
      for(let row=top;row<end;row++){
        const offset=row*p+first*4
        source.copy(buf,(row-top)*pitch,offset,offset+pitch)
        source.copy(old,offset,offset,offset+pitch)
      }
      this.coverage(top,end-top)
      const n=(end-top)*pitch
      queue.writeTexture({texture,origin:[first,top]},buf.subarray(0,n),{bytesPerRow:pitch},[width,end-top])
      bytes+=n
    }
    return bytes
  }
}
