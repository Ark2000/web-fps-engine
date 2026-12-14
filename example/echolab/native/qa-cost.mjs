import {Platform} from './platform.mjs'
import {HudUpload} from './hud.mjs'
const w=2560,h=1600
const p=new Platform({width:w,height:h,isolated:true,silent:true})
const u=new HudUpload(w,h)
const api=await import('./lab.bundle.mjs')
const g=await api.createLab(p)
let version=-1
function sample(title,n=100,act=()=>{}){
  const start=performance.now()
  let logic=0,bitmap=0,compare=0,updates=0,bytes=0,max=0
  const sim=[]
  for(let i=-1;i<n;i++){
    const t=performance.now()
    act(i)
    g.frame(1/300,g.now+1/300)
    const a=performance.now()
    if(i>=0){logic+=a-t;sim.push(a-t)}
    if(version!==p.hudRevision){
      const patch=p.slices.patch
      const raw=(patch?.canvas??p.hud).data(),b=performance.now()
      const prod=patch ? u.region({writeTexture(){}},0,patch,raw) : u.send({writeTexture(){}},0,raw)
      p.slices.ready=p.hudRevision
      version=p.hudRevision
      if(i>=0){bitmap+=b-a;compare+=performance.now()-b;bytes+=prod;updates++}
    }
    if(i>=0)max=Math.max(max,performance.now()-t)
  }
  console.log(title,g.top,updates+'/'+n,'logic/raw/diff per frame',...[logic/n,bitmap/n,compare/n].map(t=>+t.toFixed(3)),'ms. Max',max.toFixed(2),'ms. MB total',(bytes/1048576).toFixed(2))
}
const advance=n=>{for(let i=0;i<n;i++)g.frame(1/60,g.now+1/60)}
sample('home')
g.start(false)
sample('intro',40)
advance(550)
sample('idle')
g.open('bag')
sample('toBag',50)
advance(40)
sample('bag')
g.ui.inspect('torch')
advance(35)
sample('inspection',48,i=>g.ui.stage.orbit(.004,.007))
g.rehearse('panel')
advance(60)
g.open('panel')
advance(60)
sample('panel',48)
g.rehearse('light')
advance(30)
g.equip('scope')
sample('scope',48)
g.rehearse('walk')
advance(60)
g.beginComparison()
advance(60)
sample('comparison',48)
await g.sound.engine?.ctx.close()
process.exit(0)
