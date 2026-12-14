import {openGPU} from './gpu.mjs'
import {Platform} from './platform.mjs'
import {Renderer} from './renderer.mjs'
import {Capture} from './capture.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {fingerprint} from './benchmark.mjs'
const out=process.argv[2]||'../review/native-06/final'
mkdirSync(out,{recursive:true})
const p=new Platform({width:1438,height:1104,isolated:true,silent:true})
const host=await openGPU()
try{
  const api=await import('./lab.bundle.mjs')
  const g=await api.createLab(p)
  console.log('loaded',performance.now(),host.info)
  const dest=new Capture(host.device,innerWidth,innerHeight)
  const r=await Renderer.create(host,api,g,dest.format)
  console.log('prepared',performance.now(),r.bake,r.bank.vertexCount)
  const advance=n=>{for(let i=0;i<n;i++)g.frame(1/60,g.now+1/60)}
  const shot=async(key,hud=false)=>{
    r.draw(dest.view,1/60,g.now,{hud})
    const data=await dest.save(out+'/'+key+'.png',true)
    host.check()
    return data
  }
  await shot('title',true)
  g.start(true)
  advance(60)
  await shot('spawn',true)
  Object.assign(g.settings,{pointer:false,autoExposure:false,brightness:1.55,grain:0,film:false,motion:0})
  g.applySettings()
  advance(15)
  const c=g.o.camera
  c.position.set(4.427,1.182,.565)
  c.rotation.set(-.10012,Math.PI-.53547,0,'YXZ')
  c.fov=2*Math.atan(552/970.6)*180/Math.PI
  c.setViewOffset(1438,1104,139,-15,1438,1104)
  c.updateProjectionMatrix()
  c.updateMatrixWorld(true)
  g.o.fx.lens.value=0
  g.lab.motes.mesh.visible=false
  g.lab.sparks.mesh.visible=false
  const actor=g.threat.model.root
  actor.visible=true
  actor.position.set(-.48,0,3.07)
  actor.rotation.y=2
  const intensity=g.lab.duty.intensity,wet=g.lab.floor.strength.value
  const report={build:fingerprint(),adapter:host.info,light:intensity,wet,results:{}}
  const compare=(id,a,b,x,y,w,h)=>{
    let changed=0,significant=0,max=0,mean=0,sum=0
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
      const k=(j*innerWidth+i)*4
      const d=Math.abs(a[k]-b[k])+Math.abs(a[k+1]-b[k+1])+Math.abs(a[k+2]-b[k+2])
      if(d>0)changed++
      if(d>3)significant++
      max=Math.max(max,d);sum+=d;mean+=a[k]
    }
    const row={rect:[x,y,w,h],total:w*h,changed,significant,max,sum,meanR:mean/(w*h)}
    report.results[id]=row
    console.log(id,row)
  }
  const pair=async(id,hi,lo,...rect)=>{
    g.lab.duty.intensity=intensity
    const a=await shot(hi)
    g.lab.duty.intensity=0
    const b=await shot(lo)
    g.lab.duty.intensity=intensity
    compare(id,a,b,...rect)
    return a
  }
  const on=await pair('cabinet','cabinet','off',395,724,204,203)
  g.lab.floor.strength.value=0
  const dry=await pair('noMirror','dry','dryOff',395,724,204,203)
  g.lab.floor.strength.value=wet
  compare('mirror',on,dry,770,682,350,324)
  c.clearViewOffset();c.position.set(-.56,1.42,5.17);c.rotation.set(-.206,Math.PI+.339,0,'YXZ')
  actor.visible=false
  await pair('room','inside','insideOff',230,180,980,800)
  c.position.set(0,1.27,2.11);c.rotation.set(-.31,Math.PI,0,'YXZ')
  await pair('through','door','doorOff',404,686,530,310)
  writeFileSync(out+'/measure.json',JSON.stringify(report,null,2))
  assert.equal(report.results.cabinet.changed,0,'Room light leaked under the left bank of cabinets')
  assert.equal(report.results.noMirror.changed,0,'Direct light crossed the wall')
  assert.ok(report.results.mirror.significant>5000,'Wet reflection vanished')
  assert.ok(report.results.room.significant>180000,'Duty lamp stopped lighting the desk')
  assert.ok(report.results.through.significant>30000,'Light failed to pass through the open doorway')
  g.rehearse('light')
  g.s.blackout=true
  for(const mode of ['none','torch','lantern','lighter','scope']){
    if(mode!==g.s.kit.mode)g.equip(mode)
    advance(75)
    await shot(mode,true)
  }
  g.open('bag');advance(60)
  await shot('bag',true)
  await g.sound.engine?.ctx.close()
  r.dispose();dest.dispose()
}finally{host.dispose()}
process.exit(0)
