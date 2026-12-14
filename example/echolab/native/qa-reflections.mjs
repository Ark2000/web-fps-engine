import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {openSession,optionsFor} from './run.mjs'
import {prepare,stages,fingerprint} from './benchmark.mjs'
const out=path.resolve(process.argv[2]||'../qa/reflections')
fs.mkdirSync(out,{recursive:true})
const s=await openSession(optionsFor(['--throughput','--silent']))
const {game:g,renderer:r,host,dest}=s
const report={build:fingerprint(),samples:[]}
// Exercise the secondary path regardless of host load.
r.budget.update=()=>true
try{
  Object.assign(g.settings,{autoExposure:false,grain:0,film:false,motion:0})
  g.applySettings()
  const step=1/120
  const draw=()=>r.draw(dest.view,step,g.now,{hud:false}).reprojected
  const save=key=>dest.save(path.join(out,key+'.png'),true)
  for(const stage of stages){
    prepare(g,stage)
    const cam=g.o.camera
    const key=stage.id
    for(const [motion,yaw,dx] of [['still',0,0],['move',.010,.012],['limit',-.019,-.022]]){
      const id=key+'-'+motion
      r.history.valid=false
      assert.equal(draw(),false)
      cam.rotation.y+=yaw;cam.position.x+=dx
      cam.updateMatrixWorld(true)
      const used=draw()
      assert.ok(used,id)
      const a=await save(id+'-project')
      assert.equal(draw(),false)
      const b=await save(id+'-full')
      let sum=0,max=0,large=0,veryLarge=0,affected=0
      for(let i=0;i<a.length;i+=4){
        const rgb=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])
        sum+=rgb;max=Math.max(rgb,max);affected+=rgb>3;large+=rgb>30;veryLarge+=rgb>90
      }
      const error=sum/(a.length*.75)
      report.samples.push({id,error,max,affected,large,veryLarge})
      console.log(id,error.toFixed(4),max,affected,large,veryLarge)
      assert.ok(error<.55&&veryLarge<3000,id+' mirror reprojection')
      cam.rotation.y-=yaw;cam.position.x-=dx;cam.updateMatrixWorld(true)
    }
    r.history.valid=false;assert.equal(draw(),false)
    cam.rotation.y+=.15;cam.updateMatrixWorld(true)
    assert.equal(draw(),false)
    const intensity=g.lab.duty.intensity
    g.lab.duty.intensity=intensity>0?0:1
    assert.equal(draw(),false)
    g.lab.duty.intensity=intensity
    assert.equal(draw(),false)
    g.lab.live.door.position.x+=.01
    assert.equal(draw(),false)
    g.lab.live.door.position.x-=.01
    host.check()
  }
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2))
}finally{await s.cleanup()}
process.exit(0)
