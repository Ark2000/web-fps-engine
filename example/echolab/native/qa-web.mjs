import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {stages} from './benchmark.mjs'
import {openLab} from '../template/scripts/driver.mjs'

const out=path.resolve(process.argv[2]||'../review/benchmark-web')
fs.mkdirSync(out,{recursive:true})
process.chdir(fileURLToPath(new URL('../template',import.meta.url)))
const width=1920,height=1080
const gl=process.argv.includes('--gl')
const lab=await openLab({width,height,gl,log:false})
try{
  const info=await lab.start()
  assert.equal(info.software,false)
  console.log(info)
  const report={info,host:os.hostname(),cpu:os.cpus()[0].model,time:new Date().toISOString(),width,height,
    qa:createHash('sha256').update(fs.readFileSync('build/qa.html')).digest('hex'),phases:[]}
  for(const stage of stages){
    const phase=await lab.read(async s=>{
      const g=qa,o=g.o,e=o.engine,p=o.pipeline
      g.input.releaseAll()
      g.start(true)
      const defaultScene=[p.renderWidth,p.renderHeight]
      if(p.renderWidth!==innerWidth||p.renderHeight!==innerHeight){
        const autoScale=Math.min(devicePixelRatio,e.tier.dpr,Math.sqrt(e.tier.maxPixels/(innerWidth*innerHeight)))
        p.setUserScale(1/autoScale)
        p.resize(innerWidth,innerHeight)
      }
      if(s.open){
        Object.assign(g.s.progress,{door:1,unlocked:true,fuse:true,power:true,radio:true})
        g.slidingDoor.target=g.slidingDoor.value=1
      }
      const [x,z,yaw,pitch,crouch=false]=s.pose
      g.place({x,z,yaw,pitch,crouch})
      g.s.blackout=!!s.blackout
      if(s.mode)g.equip(s.mode)
      if(s.actor){
        if(s.id==='cabinet')g.threat.spawn(-.48,3.07,120)
        else g.threat.spawn(-.59,-3.27,120)
        g.threat.ai.yaw=s.id==='cabinet'?2:Math.PI
      }
      p.autoExposure.reset()
      for(let i=0;i<45;i++)g.frame(1/60,g.now+1/60)
      const origRender=g.render,origFrame=g.frame
      let base=0,mx=0,my=0,key,clock,startPose
      const setKey=(code,pressed)=>document.dispatchEvent(new KeyboardEvent(pressed?'keydown':'keyup',{code,key:code.slice(3).toLowerCase(),bubbles:true}))
      const pose=()=>[...o.camera.position.toArray(),g.fp.state.yaw,g.fp.state.pitch]
      const samples=[]
      const init=performance.now()
      let renders=0
      return await new Promise((resolve,reject)=>{
        const abort=setTimeout(()=>reject(Error('Timed out '+s.id)),24000)
        g.frame=function(dt,t){
          if(base){
            const a=(performance.now()-base)*.00163
            const x=s.sweep*Math.sin(a),y=s.tilt*Math.sin(.7*a)
            // The automated browser runs without pointer lock. Supply the
            // same *angular* movement as the desktop's locked SDL mouse.
            const {mouse,drag}=g.input.rates, conversion=g.input.locked?1:mouse/drag
            g.input.ldx+=(x-mx)*conversion;g.input.ldy+=(y-my)*conversion;mx=x;my=y
            if(s.strafe){
              const next=Math.sin(a*2+.22)>0?'KeyD':'KeyA'
              if(key!==next){if(key)setKey(key,false);setKey(next,true);key=next}
            }
          }
          origFrame.call(g,dt,t)
        }
        g.render=function(dt,t){
          origRender.call(g,dt,t)
          const now=performance.now()
          if(!base){
            if(++renders>8&&now-init>=1600){base=now;clock=g.s.elapsed;startPose=pose()}
            return
          }
          if(g.top||g.view.holding||g.s.kit.mode!==(s.mode||'none'))return reject(Error('Unexpected state '+g.top))
          samples.push(now-base)
          if(now-base<5000)return
          clearTimeout(abort)
          g.render=origRender;g.frame=origFrame
          if(key)setKey(key,false)
          e.stop()
          const end=pose()
          const ms=now-base
          resolve({id:s.id,defaultScene,scene:[p.renderWidth,p.renderHeight],output:[e.canvas.width,e.canvas.height],mode:g.s.kit.mode,
            keyframes:renders,frames:samples.length,ms,fps:1000*samples.length/ms,gameSeconds:g.s.elapsed-clock,
            stats:e.stats.snapshot(samples.length),visible:document.visibilityState,focused:document.hasFocus(),
            startPose,end,samples})
        }
        e.start()
      })
    },stage)
    if(phase.scene[0]!==width||phase.scene[1]!==height)throw Error('Scene size '+phase.scene)
    assert.notDeepEqual(phase.startPose,phase.end)
    assert.equal(phase.visible,'visible')
    const a=phase.samples
    let min=Infinity
    for(let i=-1,j=0;i<a.length;i++){
      const t=(a[i]||0)+1000
      if(t>phase.ms)break
      while(j<a.length&&a[j]<=t)j++
      min=Math.min(min,j-i-1)
    }
    phase.minSecond=min
    console.log(stage.id,phase.scene,phase.fps.toFixed(2),min,phase.stats.draws,phase.gameSeconds)
    report.phases.push(phase)
    report.fps=1000*report.phases.reduce((n,p)=>n+p.frames,0)/report.phases.reduce((n,p)=>n+p.ms,0)
    fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2))
  }
  assert.deepEqual(lab.errors,[])
  console.log('Web',info.backend,report.fps,'FPS')
}finally{await lab.close()}
