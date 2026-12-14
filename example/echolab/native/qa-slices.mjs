import {Platform} from './platform.mjs'
import {HudUpload} from './hud.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {fingerprint} from './benchmark.mjs'
const [width,height]=[Number(process.argv[2]||2560),Number(process.argv[3]||1600)]
const host=new Platform({width,height,isolated:true,silent:true})
const api=await import('./lab.bundle.mjs')
const g=await api.createLab(host)
const upload=new HudUpload(width,height)
const queue={writeTexture(){}}
const t=()=>performance.now()
const advance=n=>{for(let i=0;i<n;i++)g.frame(1/60,g.now+1/60)}
const refresh=()=>{
  host.slices.reset()
  host.hudKey=null
  g.ui.paint()
  return host.slices.upload(host,upload,queue,null)
}
function compare(label,change){
  const a=t()
  change()
  g.ui.paint()
  const patch=host.slices.patch
  assert.ok(patch,label+' did not exercise a partial redraw')
  const bytes=host.slices.upload(host,upload,queue,null)
  const b=t()
  const result=Buffer.from(upload.previous)
  const c=t()
  refresh()
  const d=t()
  const full=host.hud.data()
  let errors=0,largest=0,x1=width,y1=height,x2=-1,y2=-1
  if(!result.equals(full))for(let i=0;i<full.length;i++){
    if(result[i]===full[i])continue
    const x=(i>>2)%width,y=Math.floor((i>>2)/width)
    x1=Math.min(x,x1);x2=Math.max(x,x2);y1=Math.min(y,y1);y2=Math.max(y,y2)
    largest=Math.max(largest,Math.abs(result[i]-full[i]));errors++
  }
  const data={label,errors,largest,bytes,region:[patch.x,patch.y,patch.w,patch.h],partialMs:+(b-a).toFixed(3),fullMs:+(d-c).toFixed(3)}
  if(errors)data.bounds=[x1,y1,x2,y2]
  console.log(JSON.stringify(data))
  cases.push(data)
  assert.ok(upload.previous.equals(full))
}
const cases=[]
try{
  g.start(true);advance(90)
  refresh()
  for(const mode of ['torch','lantern','lighter','scope'])compare(mode,()=>g.equip(mode))
  compare('clear',()=>g.ui.notice(''))
  compare('notice',()=>g.ui.notice('回路已接入 · 对照磁带 B 面调节中间一行'))
  compare('clear notice',()=>g.ui.notice(''))
  compare('caption',()=>g.caption('值班室',3))
  compare('remove caption',()=>g.captions.clear())
  g.rehearse('panel');g.open('panel');g.panelInstall();advance(210)
  assert.ok(g.s.progress.fuse)
  refresh()
  for(let i=0;i<6;i++)compare('wheel '+i,()=>g.setDigit(i%3,1+i))
  const ok=cases.every(c=>!c.errors)
  const report={build:fingerprint(),width,height,cases,ok}
  if(process.argv[4])fs.writeFileSync(process.argv[4],JSON.stringify(report,null,2))
  assert.ok(ok,'Composited HUD pixels differ from the full canvas')
  console.log('PASS',width,height,cases.length)
}finally{await g.sound.engine?.ctx.close()}
process.exit(0)
