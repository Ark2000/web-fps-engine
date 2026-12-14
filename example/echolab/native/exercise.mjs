import path from 'node:path'
import fs from 'node:fs'
import {Trace,yieldFrame} from './metrics.mjs'

// Extra interactive workloads are kept separate from the six world-camera
// traces. In particular, inspection has a 3D item view and no wet floor.
const key=(ui,code)=>{ui.key(code);ui.key(code,false)}
export const exercises=[
  {id:'night',mode:'scope',begin(g){g.rehearse('light');g.equip('scope')},
    action(g,p,t,dt){p.pointer('move',innerWidth/2,innerHeight/2,0,485*Math.cos(t*1.7)*dt,37*Math.sin(t)*dt)}},
  {id:'switches',begin(g){g.rehearse('walk')},
    action(g,p,t,dt){
      p.pointer('move',innerWidth/2,innerHeight/2,0,-328*Math.cos(t*1.27)*dt,29*Math.cos(t)*dt)
      const n=Math.floor(t/.72)
      if(n!==Math.floor((t-dt)/.72))key(p,'Digit'+([2,3,1,4][n%4]))
    }},
  {id:'panel',top:'panel',begin(g){g.rehearse('panel');g.open('panel');g.panelInstall()
    if(!g.s.progress.fuse)throw Error('Fuse installation failed')},
    action(g,p,t,dt){
      const n=Math.floor(t/.29)
      if(n!==Math.floor((t-dt)/.29))key(p,'Digit'+(n%10))
    }},
  {id:'inspect',top:'inspect',begin(g){g.rehearse('case');g.ui.inspect('torch')},
    action(g,p,t,dt){g.ui.stage.orbit(.43*dt,1.48*dt)}},
]

export async function runExercises(session,report,options,capture) {
  const {host,game:g,renderer:r,platform:ui,output,submit,alive}=session
  const {device}=host
  const results=[]
  for(const stage of exercises){
    await device.queue.onSubmittedWorkDone()
    g.input.releaseAll()
    stage.begin(g)
    for(let i=0;i<60;i++)g.frame(1/60,g.now+1/60)
    const warm=performance.now()
    let last=warm-5
    do {
      const now=performance.now(),dt=Math.min(.1,Math.max(.00001,(now-last)*.001))
      last=now
      g.frame(dt,g.now+dt)
      r.draw(output,dt,g.now)
      submit()
      await yieldFrame()
      host.check()
      if(!alive())throw Error('Replay interrupted')
    }while(performance.now()-warm<1000)
    await device.queue.onSubmittedWorkDone()
    if(capture){
      r.draw(capture.view,1/120,g.now)
      await device.queue.onSubmittedWorkDone()
    }
    const inspection=stage.top==='inspect'
    const orientation=inspection?g.ui.stage.preview.quaternion.clone():null
    let rotationRadians=0
    const trace=new Trace({device,timestamps:false},4,report.target)
    const measuredAt=Date.now()
    const start=performance.now()
    last=start-3
    let focused=0
    const hardware=new Set()
    const title=g.top
    if((title||null)!==(stage.top||null))throw Error('Failed to enter '+stage.id+' view')
    const initialMode=g.s.kit.mode
    const codeStart=g.code.join('')
    do {
      const now=performance.now()
      const dt=Math.min(.1,Math.max(.00001,(now-last)*.001))
      last=now
      stage.action(g,ui,(now-start)/1000,dt)
      g.frame(dt,g.now+dt)
      if(orientation){
        const current=g.ui.stage.preview.quaternion
        rotationRadians+=orientation.angleTo(current)
        orientation.copy(current)
      }
      const sim=performance.now()
      if(g.top!==title||stage.mode&&g.s.kit.mode!==stage.mode)throw Error('Interrupted interaction '+stage.id)
      hardware.add(g.s.kit.mode)
      const stats=r.draw(output,dt,g.now)
      const render=performance.now()
      submit()
      trace.frame(now,sim,render,performance.now(),stats,inspection)
      if(session.measure.foreground())focused++
      await yieldFrame()
      host.check()
      if(!alive())throw Error('Replay interrupted')
    }while(performance.now()-start<4000)
    await device.queue.onSubmittedWorkDone()
    const {result,trace:columns}=await trace.report(performance.now())
    trace.dispose()
    if(capture)await capture.save(path.join(options.out,stage.id+'.png'))
    if(stage.id==='switches'&&hardware.size<4)throw Error('Light changes not exercised')
    if(inspection&&rotationRadians<5)throw Error('Inspection model did not rotate')
    if(stage.id==='panel'&&g.code.join('')===codeStart)throw Error('Panel did not respond to digits')
    const phase={name:'extra-'+stage.id,measuredAt,client:session.measure(),focused,initialMode,hardware:[...hardware],codeStart,
      codeEnd:g.code.join(''),rotationRadians,view:title||'world',...result}
    results.push(phase)
    fs.writeFileSync(path.join(options.out,phase.name+'.json'),JSON.stringify({build:report.build,phase,columns}))
    console.log(phase.name,phase.fps,'fps, min 1s',phase.minSwapsInSecond,'p99',phase.p99ms)
  }
  return results
}
