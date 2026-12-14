// Reproducible, offline. The benchmark and the player start the same executable.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {enablePhysicalPixels,saveDir} from './platform.mjs'
import {fingerprint} from './benchmark.mjs'
import {profile1080,profile1600} from './metrics.mjs'
import {activeDisplays} from './window.mjs'
import {parseArgs} from 'node:util'

const bin=fileURLToPath(new URL('.',import.meta.url))
const root=path.dirname(path.resolve(bin))
const {values:opt}=parseArgs({options:{
  out:{type:'string'},repeat:{type:'string'},seconds:{type:'string'},diagnostics:{type:'boolean'},extra:{type:'boolean'},
  rtx:{type:'boolean'},
}})
const {width,height,target}=opt.rtx?profile1600:profile1080
const out=path.resolve(opt.out||path.join(saveDir,'runs',new Date().toISOString().replace(/[:.]/g,'-')))
const save=(file,value)=>fs.writeFileSync(path.join(out,file),JSON.stringify(value,null,2))
fs.mkdirSync(out,{recursive:true})
const sha=data=>createHash('sha256').update(data).digest('hex')
const details={machine:os.hostname(),cpu:os.cpus()[0].model,windows:os.release(),timestamp:new Date().toISOString(),build:fingerprint(),attempts:[]}
const snapshot=()=>{
  if(!opt.rtx)return
  const app=path.join(process.env.WINDIR,'System32','nvidia-smi.exe')
  const info=spawnSync(app,['--query-gpu=name,driver_version,pstate,clocks.gr,clocks.mem,power.draw,power.limit,temperature.gpu,utilization.gpu','--format=csv'],{encoding:'utf8',windowsHide:true,timeout:12000})
  return info.error?.message||info.stdout?.trim()||info.stderr?.trim()
}
const log=(...items)=>{
  console.log(...items)
  fs.appendFileSync(path.join(out,'test.log'),items.join(' ')+'\r\n')
}
async function main(){
  log('Echo Lab / D3D12 / '+width+'x'+height+' / 100% / '+target+' FPS')
  details.target=target
  log('Results',out)
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json')))
  details.manifest=sha(fs.readFileSync(path.join(root,'manifest.json')))
  if(manifest.build!==details.build)throw Error('Build differs from packaged version')
  for(const [name,want] of Object.entries(manifest.files)){
    if(sha(fs.readFileSync(path.join(root,name)))!==want)throw Error('File differs from packaged version: '+name)
  }
  details.verifiedFiles=Object.keys(manifest.files).length
  details.gpuBefore=snapshot()
  enablePhysicalPixels()
  const sdl=(await import('@kmamal/sdl')).default
  details.displayAdapters=activeDisplays()
  details.displays=sdl.video.displays.map(x=>({name:x.name,...x.geometry,hz:x.frequency}))
  let display=details.displays.findIndex(d=>d.width===width&&d.height===height)
  log('Displays',JSON.stringify(details.displays))
  save('device.json',details)
  if(display===-1&&!opt.diagnostics)throw Error('Select a '+width+' x '+height+' desktop before running this test')
  let adapter=[]
  const expect=opt.rtx?['--expect','nvidia']:[]
  for(const selection of opt.rtx?[[],['--adapter','NVIDIA'],['--adapter','nvidia']]:[[]]){
    const probe=spawnSync(process.execPath,['run.mjs','--probe',...expect,...selection],{cwd:bin,encoding:'utf8',windowsHide:true,timeout:30000})
    const note=(probe.stdout+probe.stderr).slice(0,2048)
    details.attempts.push({probe:selection,code:probe.status,note})
    save('device.json',details)
    if(probe.status===0){adapter=selection;break}
    if(!opt.rtx||selection[1]==='nvidia')throw Error('D3D12 adapter unavailable: '+note)
  }
  const run=(name,flags)=>{
    const dest=path.join(out,name)
    if(fs.existsSync(dest))throw Error('Select a new results directory. Already exists: '+dest)
    const args=[...flags,'--width',String(width),'--height',String(height),...expect,...adapter,...(opt.extra&&name==='fullscreen'?['--extra']:[]),'--out',dest]
    log('EchoLab.exe',...args)
    const mode={name,args,started:new Date().toISOString()}
    details.attempts.push(mode);save('device.json',details)
    const r=spawnSync(path.join(root,'EchoLab.exe'),args,{cwd:root,encoding:'utf8',windowsHide:false})
    mode.code=r.status
    mode.finished=new Date().toISOString()
    mode.gpuAfter=snapshot()
    let report
    if(fs.existsSync(path.join(dest,'results.json'))){
      report=JSON.parse(fs.readFileSync(path.join(dest,'results.json')))
      for(const p of report.phases)log(p.name,p.fps,'FPS, minimum swaps per second',p.minSwapsInSecond,'p99',p.p99ms,'ms, GPU',p.summary.gpuMs?.mean,'ms')
      for(const p of report.exercises||[])log(p.name,p.fps,'FPS, minimum swaps per second',p.minSwapsInSecond,'p99',p.p99ms,'ms')
      if(report.build!==details.build)throw Error('Runtime fingerprint changed')
      for(const reason of report.reasons||[])log(reason)
      log(name,report.fps?.toFixed(2),report.eligible?(report.pass?'PASS':'BELOW TARGET'):'DIAGNOSTIC')
    }
    if(r.status!==0&&r.status!==2){
      const error=path.join(saveDir,'startup.log')
      if(fs.existsSync(error)&&fs.statSync(error).mtimeMs>=Date.parse(mode.started))mode.error=fs.readFileSync(error,'utf8').slice(-4096)
      else mode.error=r.error?.message||'Startup failed'
      log(mode.error)
    }
    save('device.json',details)
    if(r.status===2)throw Error('Replay interrupted')
    if(r.status!==0)throw Error('Game terminated during '+name+': '+(mode.error||r.status))
    return report
  }
  let result
  if(display>=0)result=run('fullscreen',['--benchmark','--display',String(display),'--warmup','2','--seconds',opt.seconds||'10','--repeat',opt.repeat||'1','--shots'])
  if(!result?.pass&&opt.diagnostics){
    run('gpu-only',['--throughput','--seconds','3','--warmup','1'])
  }
  details.pass=result?.pass===true
  save('device.json',details)
  return details.pass?0:3
}
main().then(code=>process.exit(code)).catch(e=>{
  details.error=e.message
  log(e.message)
  save('device.json',details)
  process.exit(1)
})
