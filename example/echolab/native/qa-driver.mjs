import {openSession,optionsFor} from './run.mjs'
import {installForegroundAudit} from '../template/scripts/foreground.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'

function code(k){
  if(k==='Shift')return 'ShiftLeft'
  if(/^[0-9]$/.test(k))return 'Digit'+k
  if(/^[a-z]$/i.test(k))return 'Key'+k.toUpperCase()
  return k
}
export async function openLab({screenshot}) {
  const opts=optionsFor(['--throughput','--silent','--width','1280','--height','800'])
  const session=await openSession(opts)
  const {game:g,renderer:r,platform:p,host,dest}=session
  const folder=process.env.LAB_ROUTE_OUT
  globalThis.qa=window.qa=g
  installForegroundAudit()
  const info={adapter:host.info,size:[session.width,session.height],pictures:[],controls:[]}
  const read=async(f,...args)=>f(...args)
  const state=async()=>{
    const pose=g.fp.state
    return {top:g.top,sequence:g.sequence.isPlaying?g.sequence.id:null,demo:g.demo,hover:g.interact.hovered?.id||null,
      pos:[pose.x,pose.z,pose.yaw,pose.pitch].map(x=>+x.toFixed(3)),kit:{...g.s.kit},board:{...g.s.progress},
      frequency:g.s.frequency,elapsed:g.s.elapsed,checked:[...g.checked],inventory:{...g.bag.slots},
      notice:g.alertText,caption:g.sub,hidden:g.hidden,danger:g.threat.danger}
  }
  let elapsed=0,previousTop
  const draw=async (dt=1/60)=>{
    r.draw(session.output(),dt,g.now)
    await host.device.queue.onSubmittedWorkDone()
    host.check()
  }
  const tick=async(seconds=.05)=>{
    const n=Math.max(1,Math.ceil(seconds*60)),dt=seconds/n
    for(let i=0;i<n;i++){
      g.frame(dt,g.now+dt)
      window.auditForeground()
      elapsed+=dt
      if(elapsed>.2499 || previousTop!==g.top) {
        await draw(elapsed)
        elapsed=0;previousTop=g.top
      }
    }
  }
  const settle=async()=>{
    for(let i=0;i<=120;i++){
      if(!g.view.active||g.compare||g.sequence.isPlaying||g.view.paused||['pause','settings','guide'].includes(g.top))return
      if(i===120)throw Error('Camera did not settle')
      await tick(1/60)
    }
  }
  const key=(keys,down)=>{
    const a=keys.split('+')
    for(const k of down?a:a.slice().reverse())p.key(code(k),down,{shiftKey:a.includes('Shift')})
  }
  const press=async(k,after=.08)=>{
    key(k,true);key(k,false)
    await tick(after)
    await settle()
  }
  const hold=async(k,t,after=.085)=>{
    key(k,true);await tick(t);key(k,false)
    await tick(after)
  }
  const snap=async name=>{
    if(!screenshot)return
    await draw()
    await dest.save(path.join(folder,name+'.png'),true)
    info.pictures.push(name)
    console.log('Captured',name,r.stats.frame)
  }
  const use=async(id,after)=>{
    const s=await state()
    assert.equal(s.hover,id,JSON.stringify(s))
    const n=window.contacts.length
    if(after===undefined&&['panel','radio','photo','peek','locker','tape'].includes(id)){
      key('e',true);key('e',false)
      for(let i=0;i<60&&window.contacts.length===n;i++)await tick(1/60)
      await settle()
    }else await press('e',after??.54)
    assert.deepEqual(window.contacts.slice(n),[id])
    info.controls.push(id)
    if(['panel','radio','photo','tape','archive'].includes(id))await snap(id)
  }
  const takeReel=async()=>{
    assert.equal((await state()).hover,'reel')
    const n=window.contacts.length
    key('e',true)
    try{for(let i=0;i<90&&!g.s.progress.reel;i++)await tick(1/60)}
    finally{key('e',false)}
    await tick(1/60)
    assert.ok(g.s.progress.reel)
    assert.deepEqual(window.contacts.slice(n),['reel'])
  }
  return {read,state,press,tick,hold,snap,use,takeReel,errors:host.errors,warnings:[],
    async top(name){await settle();assert.equal(g.top,name);if(name==='ending')await snap(name)},
    async start(){await tick(.02);await snap('title');return info},
    async close(){info.geometry=window.foregroundStats;info.rendered=r.stats.frame;await session.cleanup()},
  }
}
