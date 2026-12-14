import {createCanvas} from '@napi-rs/canvas'

// A live panel title or a short caption changes a very small part of the
// HUD. Keep the same logical canvas, layout and hit regions. Translate the
// original draw calls into a smaller native bitmap for that paint only.
export class HudSlices {
  constructor(surface) {
    this.ready=-1
    this.layers=new Map()
    this.reset()
    const {begin,end,ctx}=surface
    surface.begin=()=>{
      const tile=this.patch
      if(tile)surface.ctx=tile.canvas.getContext('2d')
      begin.call(surface)
      if(tile)surface.ctx.translate(-tile.x,-tile.y)
    }
    surface.end=()=>{
      try{end.call(surface)}finally{surface.ctx=ctx}
    }
  }
  reset(){
    this.previous=null
    this.patch=null
    this.ready=-1
    this.layers.clear()
  }
  plan(ui,q,key,revision){
    const {width:w,height:h,dpr}=ui.surface
    const prior=this.previous
    this.patch=null
    this.previous=null
    if(q.kind!=='hud'||dpr!==1||w<1100||h<720||w<h||ui.owned.size||ui.g.touch||ui.g.view.cut)return
    const {caption='',title='',...rest}=q
    const [top,meter,notice,...state]=key
    const shared=JSON.stringify([top,meter,state,rest])
    this.previous={caption,title,notice,shared}
    if(!prior||this.ready!==revision||prior.shared!==shared)return
    if(notice!==prior.notice){
      if(title!==prior.title||caption!==prior.caption)return
      const short=Math.max(notice.length,prior.notice.length)<=12
      const width=short?Math.min(w,768):w
      this.place(short?'shortNotice':'notice',Math.floor((w-width)/2),Math.floor(h*.196)-40,width,146)
    }else if(title===prior.title && caption!==prior.caption && (q.captionScale||1)<=1.4 &&
       [caption,prior.caption].every(text=>typeof text==='string'&&text.length<=8&&!/[\r\n]/.test(text))){
      const width=Math.min(w,1024),height=232
      this.place('caption',Math.floor((w-width)/2),Math.min(h-height,Math.floor(h*.92)-178),width,height)
    }else if(caption===prior.caption && title && prior.title && title!==prior.title &&
             ['panel','radio','photo'].includes(q.page)){
      // Only the first line is changing. Keep enough padding for shadow
      // and tracking, and preserve the original subtitle underneath it.
      this.place('title',0,0,Math.ceil(w*.57),Math.min(h,192))
    }
  }
  place(name,x,y,w,h){
    // Skia dithers gradients in device space. Preserve the origin of its
    // 8x8 pattern when rendering into a translated surface.
    w+=x%8;h+=y%8;x-=x%8;y-=y%8
    let canvas=this.layers.get(name)
    if(!canvas||canvas.width!==w||canvas.height!==h){
      canvas=createCanvas(w,h)
      this.layers.set(name,canvas)
    }
    this.patch={canvas,x,y,w,h}
  }
  upload(host,upload,queue,texture) {
    const p=this.patch
    const bytes=p ? upload.region(queue,texture,p,p.canvas.data()) : upload.send(queue,texture,host.hud.data())
    this.ready=host.hudRevision
    return bytes
  }
}
