// Script the ordinary player controls, including the SDL event adapters
// when --window is supplied. Persist in a disposable QA profile, never in
// the user's profile. This is a functional test, not a performance sample.
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'

const folder=path.resolve(process.argv[2]||'../review/native-06/controls')
const visible=process.argv.includes('--window')
fs.mkdirSync(folder,{recursive:true})
process.env.LOCALAPPDATA=fs.mkdtempSync(path.join(folder,'local-profile-'))
const {openSession,optionsFor}=await import('./run.mjs')
const {fingerprint}=await import('./benchmark.mjs')
const {Platform,scan}=await import('./platform.mjs')
const opts=optionsFor([visible?'--window':'--throughput','--silent','--width','1280','--height','800'])
const session=await openSession({...opts,isolated:false})
const {game:g,platform:p,renderer:r,host,window:win,dest}=session
const results={build:fingerprint(),events:[],sizes:[],screens:[],stations:[],sdl:visible}
const check=(label,condition,reason='')=>{
  assert.ok(condition,label+' '+reason)
  console.log('PASS',label)
  results.events.push(label)
}
const draw=async (dt=.016)=>{
  await session.rescale()
  r.draw(session.output(),dt,g.now)
  session.submit()
  await host.device.queue.onSubmittedWorkDone()
  host.check()
  if(!session.alive())throw Error('Window closed early')
}
const advance=async(seconds=.085)=>{
  const n=Math.max(1,Math.ceil(seconds*60))
  for(let i=0;i<n;i++)g.frame(seconds/n,g.now+seconds/n)
  await draw(seconds/n)
}
const key=(key,pressed)=>{
  if(win){
    let scancode=0
    for(;scancode<256;scancode++)if(scan(scancode)===key)break
    assert.ok(scancode<256,key)
    win.emit(pressed?'keyDown':'keyUp',{scancode})
  }else p.key(key,pressed)
}
const press=async(code,s=.2)=>{
  key(code,true);key(code,false)
  await advance(s)
}
const click=async(id,s=.16)=>{
  const rect=g.ui.region(id)
  assert.ok(rect,id+' not present in '+g.ui.regions.map(x=>x.id).join(','))
  const x=rect.left+rect.width*.5,y=rect.top+rect.height*.5
  if(win){
    win.emit('mouseMove',{x,y})
    win.emit('mouseButtonDown',{x,y,button:1})
    win.emit('mouseButtonUp',{x,y,button:1})
  }else for(const phase of ['move','down','up'])p.pointer(phase,x,y)
  await advance(s)
}
const shot=async id=>{
  if(dest)await dest.save(path.join(folder,id+'.png'),true)
  results.screens.push(id)
}
async function dimensions(w,h) {
  const data={size:[session.width,session.height],camera:g.o.camera.aspect,
    ui:[p.hud.width,p.hud.height],hdr:[r.main.hdr.width,r.main.hdr.height],client:session.measure?.()}
  assert.deepEqual(data.size,[w,h])
  assert.deepEqual(data.ui,data.size)
  assert.deepEqual(data.hdr,data.size)
  assert.ok(Math.abs(data.camera-w/h)<.0001)
  results.sizes.push(data)
}
try{
  await advance()
  await dimensions(1280,800)
  await click('act:settings')
  check('Mouse opens settings',g.top==='settings',g.top)
  const status=g.ui.menu().status
  check('Graphics status uses physical pixels',status.includes('D3D12')&&status.includes('1280')&&status.includes('800'),status)
  check('Performance starts off',!g.settings.showPerformance&&!p.stats)
  await click('setting:showPerformance')
  check('Performance setting saved',p.stats&&g.store.settings.load().showPerformance)
  await delay(420)
  await advance()
  await shot('settings')
  await click('setting:showPerformance')
  check('Performance setting disabled',!p.stats&&!g.store.settings.load().showPerformance)
  if(win){
    const db=session.display
    key('F11',true);key('F11',false)
    await delay(170);await advance();await dimensions(db.width,db.height)
    check('F11 enters desktop fullscreen',win.fullscreen)
    key('F11',true);key('F11',false)
    await delay(170);await advance();await dimensions(1280,800)
    check('F11 restores window',!win.fullscreen)
    await press('F3')
    check('F3 shows statistics',p.stats)
    await press('F3')
    check('F3 hides statistics',!p.stats)
  }else{
    for(const [w,h] of [[1593,967],[2560,1600],[1280,800]]){
      p.resize(w,h);g.o.engine.system.resize(w,h);r.resize(w,h)
      await dimensions(w,h)
    }
  }
  await press('Escape')
  check('Returns to title',g.top==='title')
  await click('act:start',1.1)
  check('Click enters intro',g.started&&g.sequence.isPlaying)
  await press('Space',1.37)
  check('Skip and capture pointer',!g.top&&!g.sequence.isPlaying&&g.input.locked)
  const prev=g.fp.state.yaw
  p.pointer('move',640,400,0,72,-18)
  await advance(.2)
  check('Mouse rotates camera',Math.abs(prev-g.fp.state.yaw)>.015)
  key('KeyW',true)
  const pos=g.fp.state.z
  await advance(.49)
  key('KeyW',false)
  await advance(.1)
  check('Moves using W',Math.abs(pos-g.fp.state.z)>.2)
  await press('Tab',.63)
  check('Opens inventory and releases pointer',g.top==='bag'&&!g.input.locked)
  await shot('bag')
  await press('Tab',.6)
  check('Inventory returns pointer promptly',!g.top&&g.input.locked)
  await press('Escape',.12)
  check('Escape pauses',g.top==='pause')
  await press('Escape',.3)
  check('Escape resumes and captures pointer',!g.top&&g.input.locked)
  check('Write automatic and manual saves',g.checkpoint()&&g.checkpoint(true))
  const expected=g.readSlot(true)
  check('Manual slot survives readback',expected&&g.canRestore(expected))
  const previous=p.exportSave
  let file
  p.exportSave=data=>{file=data;return true}
  g.exportFile()
  p.exportSave=previous
  assert.ok(file?.length>50)
  await g.importFile({size:Buffer.byteLength(file),text:async()=>file})
  check('Round-trip exported save',g.top==='import'&&g.canRestore(g.imported))
  g.acceptImport()
  await advance(.8)
  check('Imported pose restored',Math.abs(g.fp.state.z-expected.state.pose.z)<.1)
  if(win){
    win.emit('blur',{})
    check('Focus loss pauses',g.top==='pause'&&!g.input.locked)
    win.emit('focus',{})
    await press('Escape',.3)
  }
  for(const [i,id] of ['torch','lantern','lighter','scope'].entries()){
    await press('Digit'+(i+1),.74)
    check('Light '+id,g.s.kit.mode===id)
    await shot(id)
  }
  for(const quality of ['low','medium','ultra','high']){
    g.settings.quality=quality
    g.applySettings()
    await advance()
    check('Native scale '+quality,r.main.hdr.width===Math.round(1280*g.profile.scale)&&r.main.hdr.height===Math.round(800*g.profile.scale)&&!!r.stats.mirrorDraws===g.profile.mirror)
  }
  await press('KeyG',.27)
  check('Guide opens',g.top==='guide')
  await shot('guide')
  await press('Escape',.4)
  g.rehearse('inspect')
  await advance(.95)
  await press('KeyE',.75)
  check('Collect and examine cassette',g.top==='inspect')
  const area=g.ui.region('specimen')
  const cx=area.left+area.width*.5,cy=area.top+area.height*.5
  const move=(phase,x,y)=>{
    if(win)win.emit(({move:'mouseMove',down:'mouseButtonDown',up:'mouseButtonUp'})[phase],{x,y,button:1})
    else p.pointer(phase,x,y)
  }
  const perspective=g.ui.stage.preview.quaternion.clone()
  move('move',cx,cy);move('down',cx,cy)
  move('move',cx+54,cy+28);move('up',cx+54,cy+28)
  await advance(.15)
  check('Mouse drag rotates the item',perspective.angleTo(g.ui.stage.preview.quaternion)>.02)
  const before=g.ui.stage.zoom
  if(win)win.emit('mouseWheel',{dx:0,dy:1})
  else p.wheel(cx,cy,-100)
  await advance(.15)
  check('Mouse wheel zooms inspection',g.ui.stage.zoom>before)
  await shot('tape')
  await press('Escape',.6)
  for(const s of session.api.STATIONS){
    g.rehearse(s.id)
    await advance(.95)
    assert.equal(g.demo,s.id)
    results.stations.push({id:s.id,overlay:g.top,triangles:r.stats.triangles})
  }
  check('All demonstration stations render',results.stations.length===18)
  check('Clean D3D12 session',host.errors.length===0)
  results.passed=true
  fs.writeFileSync(path.join(folder,'results.json'),JSON.stringify(results,null,2))
}catch(error){
  console.error(error.stack)
  console.log({top:g.top,locked:g.input.locked,active:g.view.active,kit:g.s.kit})
  process.exitCode=1
}finally{
  await session.cleanup()
}
process.exit(process.exitCode||0)
