import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {openSession,optionsFor} from './run.mjs'
import {stages,prepare,fingerprint} from './benchmark.mjs'
import {exercises} from './exercise.mjs'

const session=await openSession(optionsFor(['--throughput','--silent','--width','1920','--height','1080']))
const {game:g,renderer:r,platform:ui,host}=session
const dt=1/60
const report={build:fingerprint(),frames:0,matrices:0,poses:[],maxError:0}
const check=()=>{
  const entries=r.catalog,scene=g.o.scene
  r.bank.upload(scene,entries)
  const rows=entries.rows
  const eye=g.o.camera.matrixWorldInverse.clone()
  scene.updateMatrixWorld(true)
  const checkEntry=(actual,expected,name)=>{
    const error=Math.abs(actual-expected)
    if(error>report.maxError)report.maxError=error
    assert.ok(error<.00002,name+' at frame '+report.frames+' expected '+expected+' received '+actual)
  }
  for(let i=0;i<16;i++)checkEntry(eye.elements[i],g.o.camera.matrixWorldInverse.elements[i],'eye')
  for(const e of entries){
    const o=e.node,m=o.material
    const on=o.visible&&m.visible&&m.opacity>.0001&&e.ancestors.every(o=>o.visible)
    const count=on?(e.self?o.count:1):0
    assert.equal(e.count,count,'visibility '+e.id)
    if(!count)continue
    const matrix=e.self?o.instanceMatrix.array:o.matrixWorld.elements
    for(let j=0;j<count;j++){
      const k=(e.id+j)*32
      for(let i=0;i<16;i++)checkEntry(rows[k+i],matrix[j*16+i],e.id+' transform')
      const c=m.color,em=m.emissive,s=m.emissiveIntensity??1
      const values=[c.r,c.g,c.b,m.opacity,em?em.r*s:0,em?em.g*s:0,em?em.b*s:0,m.roughness??1,
        m.metalness??0,m.bumpMap?m.bumpScale:0,m.alphaTest||0]
      for(let i=0;i<values.length;i++)checkEntry(rows[k+i+16],values[i],e.id+' material')
    }
    report.matrices+=count
  }
  host.check()
  report.frames++
}
try{
  for(const stage of stages){
    prepare(g,stage)
    for(let i=0;i<80;i++){
      ui.pointer('move',960,540,0,11*Math.cos(i/18),3*Math.sin(i/22))
      if(i===20)ui.key('KeyA')
      if(i===50)ui.key('KeyA',false)
      if(stage.open)g.slidingDoor.value=i/80
      g.frame(dt,g.now+dt)
      if(i%4===0)check()
      else r.bank.upload(g.o.scene,r.catalog)
    }
    report.poses.push(stage.id)
  }
  for(const stage of exercises){
    g.input.releaseAll()
    stage.begin(g)
    for(let i=0;i<252;i++){
      stage.action(g,ui,dt*i,dt)
      g.frame(dt,g.now+dt)
      if(i%9===0)check()
    }
    report.poses.push(stage.id)
  }
  const dir=path.resolve(process.argv[2]||'../review/native-06/check')
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(dir,'transforms.json'),JSON.stringify(report,null,2))
  console.log('PASS',report)
}finally{await session.cleanup()}
process.exit(0)
