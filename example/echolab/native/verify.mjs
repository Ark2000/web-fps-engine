// Recompute the frame rate and worst moving second from the returned
// per-frame trace, independently of the benchmark's pass flag.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import {stages} from './benchmark.mjs'
import {exercises} from './exercise.mjs'

const base=path.resolve(process.argv[2]||'.')
const legacy=process.argv.includes('--rtx')
const variant=legacy?'rtx':'5700u'
const dimensions=legacy?[2560,1600]:[1920,1080]
const target=legacy?180:100
const reportDir=path.join(base,variant,'fullscreen')
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const eq=assert.equal
const report=read(path.join(reportDir,'results.json'))
const identity=read(path.join(base,variant,'device.json'))
const manifest=path.join(base,'EchoLab','manifest.json')
const details=read(manifest)
eq(identity.manifest,sha(manifest))
eq(identity.verifiedFiles,Object.keys(details.files).length)
for(const [name,hash] of Object.entries(details.files))eq(sha(path.join(base,'EchoLab',name)),hash)
eq(report.build,details.build)
eq(report.build,identity.build)
eq(report.machine,identity.machine)
eq(report.machine,legacy?'DESKTOP-4TIRSCS':'DESKTOP-GV6TL4I')
if(!legacy)assert.match(report.cpu,/Ryzen 7 5700U/i)
eq(report.gpu.isFallbackAdapter,false)
eq(report.gpu.vendor,legacy?'nvidia':'amd')
eq(report.gpu.backend,'d3d12')
assert.match(report.gpu.device,legacy?/5060/:/radeon/i)
eq(report.target,target)
eq(identity.target,target)
assert.deepEqual([report.display.width,report.display.height],dimensions)
eq(report.mode,'fullscreen')
eq(report.rawTimestamps,true)
eq(report.focusCheck,'GetForegroundWindow')
assert.ok(report.client.focused)
eq(report.presentMode,'immediate')
for(const shape of ['output','scene','depth'])assert.deepEqual(report.sizes[shape],dimensions)
eq(report.sizes.dynamicResolution,false)
eq(report.sizes.upscaler,false)
eq(report.sizes.scale,1)
assert.ok(['rg11b10ufloat','rgba16float'].includes(report.sizes.hdr))
eq(report.gpu.hdr,report.sizes.hdr)
eq(report.mirrorEveryFrame,true)
eq(report.settings.autoExposure,true)
eq(report.settings.bloom,true)
assert.ok(report.seconds>=8)
const phases=report.phases
assert.ok(phases.length>=stages.length)
eq(phases.length%stages.length,0)
const summary=[],interactions=[]
let totalFrames=0,totalMs=0
function checkTrace(p,name,extra=false){
  eq(p.name,name)
  const raw=read(path.join(reportDir,name+'.json'))
  eq(raw.build,report.build)
  assert.deepEqual(raw.phase,p)
  const c=raw.columns
  const frames=c.frameMs.length
  eq(frames,p.frames)
  assert.ok(p.client.visible&&p.client.fullscreen&&p.client.focused,name+' client')
  assert.deepEqual([p.client.x,p.client.y],[report.display.x,report.display.y])
  assert.deepEqual([p.client.width,p.client.height],dimensions)
  assert.deepEqual(p.client.pixels,dimensions)
  eq(p.target,target)
  assert.ok(p.focused>=.99*frames,name+' foreground frames')
  if(!extra){
    eq(p.worldFrames,frames)
    assert.ok(p.gameSeconds>p.ms*.0009)
    assert.ok(p.audio.seconds>p.ms*.0009)
    eq(p.audio.sink,'hardware')
    assert.ok(p.exposureReadings>0)
    assert.notDeepEqual(p.startPose,p.endPose)
    assert.ok(c.gpuMs.every(t=>t>0))
  }
  for(const col of Object.values(c)){
    eq(col.length,frames)
    assert.ok(col.every(Number.isFinite))
  }
  if(c.mirror){
    eq(c.mirror.filter(v=>v===1).length,p.mirrorGeometry)
    eq(c.mirror.filter(v=>v===2).length,p.mirrorReprojected)
    eq(c.mirrorBudget.reduce((a,v)=>a+v,0),p.mirrorBudget)
    assert.ok(c.mirror.every((v,i)=>name==='extra-inspect'?v===0:
      v===1||(v===2&&c.mirrorBudget[i]===1&&(i===0||c.mirror[i-1]===1))),name+' reflection history')
    assert.ok(Number.isFinite(p.measuredAt))
  }
  assert.ok(c.frameMs.every(t=>t>0))
  assert.ok(c.triangles.every(n=>n>0))
  assert.ok(c.draws.every(n=>n>0))
  const time=c.frameMs.reduce((a,b)=>a+b,0)
  assert.ok(Math.abs(time-p.ms)<frames*.000051)
  assert.ok(p.ms>=(extra?4000:report.seconds*1000))
  const display=c.swapAtMs
  assert.ok(display.at(-1)<=p.ms+.0001)
  assert.ok(display.every((t,i)=>t>=0&&(!i||t>=display[i-1])))
  let fewest=Infinity,when=0
  for(let i=0,j=0;i<=frames;i++){
    const t=i===0?0:display[i-1]
    if(i)assert.ok(t>=(display[i-2]||0))
    if(t+1000>p.ms)break
    while(j<frames&&display[j]<=t+1000)j++
    if(j-i<fewest){fewest=j-i;when=t}
  }
  eq(fewest,p.minSwapsInSecond)
  let slowest=Infinity,elapsed=0
  for(let i=0,j=0;i<frames;i++){
    elapsed+=c.frameMs[i]
    while(j<i&&elapsed-c.frameMs[j]>=1000)elapsed-=c.frameMs[j++]
    if(elapsed>=1000)slowest=Math.min(slowest,(i-j+1)*1000/elapsed)
  }
  assert.ok(Math.abs(slowest-p.worstSecond)<.1)
  const fps=1000*frames/p.ms
  assert.ok(Math.abs(p.fps-fps)<.001)
  const sorted=c.frameMs.slice().sort((a,b)=>b-a)
  eq(+sorted[frames-Math.ceil(frames*.99)].toFixed(4),p.p99ms)
  const tail=sorted.slice(0,Math.ceil(frames*.01))
  const low=tail.length*1000/tail.reduce((a,b)=>a+b,0)
  assert.ok(Math.abs(p.onePercentLow-low)<.02)
  return {stage:name,frames,focused:p.focused,measuredAt:p.measuredAt,mirrorGeometry:p.mirrorGeometry,mirrorReprojected:p.mirrorReprojected,mirrorBudget:p.mirrorBudget,ms:p.ms,fps:+fps.toFixed(2),minSwaps:fewest,rolling:+slowest.toFixed(4),worstAt:+when.toFixed(1),
    p99ms:p.p99ms,onePercentLow:+low.toFixed(2),worstMs:sorted[0],aboveBudget:p.slowFrames,gpuMs:p.summary.gpuMs?.mean}
}
for(const [index,p] of phases.entries()) {
  const stage=stages[index%stages.length]
  const name=String(1+Math.floor(index/stages.length)).padStart(2,'0')+'-'+stage.id
  eq(p.mode,stage.mode||'none')
  summary.push(checkTrace(p,name))
  totalFrames+=p.frames
  totalMs+=p.ms
}
eq(report.exercises?.length,exercises.length)
for(const [i,e] of exercises.entries()){
  const p=report.exercises[i]
  eq(p.view,e.top||'world')
  if(e.id==='switches')assert.deepEqual([...p.hardware].sort(),['lantern','lighter','scope','torch'])
  if(e.id==='night')assert.deepEqual(p.hardware,['scope'])
  if(e.id==='inspect')assert.ok(p.rotationRadians>5)
  if(e.id==='panel')assert.notEqual(p.codeStart,p.codeEnd)
  interactions.push(checkTrace(p,'extra-'+e.id,true))
}
const measured=totalFrames*1000/totalMs
eq(totalFrames,report.frames)
assert.ok(Math.abs(measured-report.fps)<.001)
const tested=[...summary,...interactions]
const output={build:report.build,sha256:sha(path.join(base,'EchoLab-Win64.zip')),rawZip:sha(path.join(base,variant+'-results.zip')),
  target,hardware:report.cpu.trim(),displayAdapters:identity.displayAdapters,
  time:report.time,device:report.gpu.device,mode:report.mode,desktop:report.display,render:report.sizes,
  totalFrames,totalMs:+totalMs.toFixed(2),fps:+measured.toFixed(2),
  minSwaps:Math.min(...tested.map(p=>p.minSwaps)),minimumPhase:Math.min(...tested.map(p=>p.fps)),
  minimumRolling:Math.min(...tested.map(p=>p.rolling)),
  sceneMinimum:Math.min(...summary.map(p=>p.minSwaps)),interactionMinimum:Math.min(...interactions.map(p=>p.minSwaps)),
  minOnePercentLow:Math.min(...tested.map(p=>p.onePercentLow)),summary,interactions}
output.passed=identity.pass&&report.eligible&&report.pass&&tested.every(p=>p.minSwaps>=target&&p.rolling>=target&&p.fps>=target)
fs.writeFileSync(path.join(base,'verified.json'),JSON.stringify(output,null,2))
console.table(summary)
console.table(interactions)
console.log(measured,output.minSwaps,output.minOnePercentLow,output.passed?'PASS':'BELOW TARGET')
if(!output.passed)process.exitCode=1
