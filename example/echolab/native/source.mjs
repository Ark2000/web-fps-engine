// Pack original game and native runtime sources. Large generated bundles,
// caches, dependency directories, saved profiles and historical builds stay out.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {files,digest,inputsDigest,readSource,vendorFiles} from '../template/scripts/distribution.mjs'
import {fingerprint} from './benchmark.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const dest=path.resolve(process.argv[2]||'../build')
process.chdir(path.resolve(root,'template'))
const {zipSync,unzipSync}=createRequire(path.resolve(root,'template/package.json'))('fflate')
const relative=path.join(dest,'EchoLab-Source.zip')
fs.mkdirSync(dest,{recursive:true})
if(fs.existsSync(relative))throw Error('Choose a new source destination')
const src=['package.json','package-lock.json','README.md','.gitignore','.prettierrc.json']
for(const id of ['src','test','scripts','concepts','docs'])src.push(...await files(id))
src.push(...await vendorFiles())
const names=src.map(n=>'template/'+n)
for(const f of fs.readdirSync(path.resolve(root,'native'))){
  if(!/\.(?:mjs|cs|wgsl|txt|md|json)$/.test(f)||['lab.bundle.mjs','inspect.mjs'].includes(f))continue
  names.push('native/'+f)
}
for(const folder of ['licenses','tests']){
  for(const f of fs.readdirSync(path.resolve(root,'native',folder)))names.push('native/'+folder+'/'+f)
}
const read=f=>f.startsWith('template/')?readSource(f.slice(9)):fs.readFileSync(path.resolve(root,f))
const items={},sums=[]
const prefix='EchoLab-Source/'
for(const f of names.sort()){
  const bytes=await read(f)
  items[prefix+f]=[bytes,{level:/\.(png|jpg|webp)$/i.test(f)?0:6}]
  sums.push(digest(bytes)+'  '+f)
}
const version={native:fingerprint(),template:await inputsDigest(),node:process.version,count:names.length}
items[prefix+'BUILD.json']=Buffer.from(JSON.stringify(version,null,2))
items[prefix+'SHA256SUMS.txt']=Buffer.from(sums.join('\n')+'\n')
const data=zipSync(items,{mtime:new Date(2000,0,1)})
fs.writeFileSync(relative,data)
const restored=unzipSync(fs.readFileSync(relative))
for(const f of names)assert.equal(digest(restored[prefix+f]),digest(await read(f)),f)
fs.writeFileSync(relative+'.sha256',digest(data)+'  EchoLab-Source.zip\r\n')
console.log({...version,length:data.length,sha256:digest(data)})
