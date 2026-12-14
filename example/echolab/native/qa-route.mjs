// Use the exact keyboard-only story from the shared suite. Replace only
// its driver module for this process, leaving the game bundle untouched.
import {registerHooks} from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import {fingerprint} from './benchmark.mjs'
const story=new URL('../template/scripts/walkthrough.mjs',import.meta.url).href
const hook=registerHooks({resolve(specifier,context,next){
  if(context.parentURL===story&&specifier==='./driver.mjs')
    return {url:new URL('./qa-driver.mjs',import.meta.url).href,shortCircuit:true}
  return next(specifier,context)
}})
const {walkthrough}=await import(story)
hook.deregister()
const camera=process.argv.includes('--classic')?'classic':'body'
const folder=path.resolve(process.argv[2]||'../review/native-06/qa-story',camera)
fs.mkdirSync(folder,{recursive:true})
process.env.LAB_ROUTE_OUT=folder
try{
  const report=await walkthrough({camera,screenshot:true})
  report.build=fingerprint()
  fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify(report,null,2))
  console.log('PASS',camera,report.info,report.total,report.completed)
  process.exit(0)
}catch(error){console.error(error);process.exit(1)}
