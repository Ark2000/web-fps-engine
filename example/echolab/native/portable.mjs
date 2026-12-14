import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createCanvas} from '@napi-rs/canvas'
import {inputs,fingerprint} from './benchmark.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
const fromTemplate=createRequire(path.resolve(root,'../template/package.json'))
const {zipSync}=fromTemplate('fflate')
const build=fingerprint()
const base=path.resolve(process.argv[2]||path.resolve(root,'../review/native-06/win-'+build.slice(0,12)))
const target=path.join(base,'EchoLab')
const bin=path.join(target,'bin')
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Build on Windows x64')
if(fs.existsSync(base))throw Error('Use a new output directory: '+base)
fs.mkdirSync(bin,{recursive:true})
const copy=(source,dest)=>{
  fs.mkdirSync(path.dirname(dest),{recursive:true})
  fs.cpSync(source,dest,{recursive:true,dereference:true})
}
for(const file of inputs.concat('measure.mjs'))copy(path.join(root,file),path.join(bin,file))
copy(process.execPath,path.join(bin,'node.exe'))
const modules={
  '@kmamal/sdl':['dist','src/javascript','package.json','LICENSE'],
  '@kmamal/gpu':['dist','src','package.json','LICENSE'],
  'koffi':['index.js','package.json','LICENSE.txt','src/koffi/index.js','src/koffi/src/static.js'],
  '@koromix/koffi-win32-x64':['index.js','win32_x64','package.json'],
  '@napi-rs/canvas':['package.json','index.js','js-binding.js','load-image.js','geometry.js','LICENSE','node-canvas.js'],
  '@napi-rs/canvas-win32-x64-msvc':['package.json','skia.win32-x64-msvc.node','icudtl.dat'],
  'node-web-audio-api':['package.json','index.js','load-native.js','js','node-web-audio-api.win32-x64-msvc.node','LICENSE'],
  'caller':['package.json','index.js','LICENSE'],
  'webidl-conversions':['lib','package.json','LICENSE.md'],
}
for(const [name,files] of Object.entries(modules))for(const file of files){
  const dest=path.join('node_modules',name,file)
  copy(path.join(root,dest),path.join(bin,dest))
}
const licenses=path.join(target,'licenses')
copy(path.join(root,'licenses'),licenses)
copy(path.resolve(root,'../template/node_modules/three/LICENSE'),path.join(licenses,'LICENSE.three'))
copy(path.resolve(root,'../../../LICENSE'),path.join(licenses,'LICENSE.web-fps-engine'))
copy(path.resolve(root,'../template/node_modules/meshoptimizer/LICENSE.md'),path.join(licenses,'LICENSE.meshoptimizer'))
copy(path.join(root,'Readme.txt'),path.join(target,'使用说明.txt'))
const batch=(name,line)=>fs.writeFileSync(path.join(target,name+'.cmd'),'@echo off\r\ncd /d "%~dp0"\r\n'+line+'\r\n')
batch('Benchmark-1080p','bin\\node.exe bin\\measure.mjs --extra\r\npause')
batch('Benchmark-2560x1600','bin\\node.exe bin\\measure.mjs --rtx --extra\r\npause')
batch('Windowed','start "" "%~dp0EchoLab.exe" --window')

function icon(){
  const c=createCanvas(256,256),ctx=c.getContext('2d')
  ctx.fillStyle='#092022'
  ctx.beginPath();ctx.roundRect(0,0,256,256,40);ctx.fill()
  ctx.strokeStyle='#548886';ctx.lineWidth=5
  ctx.beginPath();ctx.roundRect(13,13,230,230,31);ctx.stroke()
  ctx.fillStyle='#f6ca83';ctx.font='bold 163px Consolas';ctx.textAlign='center';ctx.textBaseline='middle'
  ctx.fillText('07',128,119)
  ctx.fillStyle='#b84426'
  for(let i=0;i<14;i++)ctx.fillRect(43+12*i,197,7,10)
  const data=c.toBuffer('image/png')
  const head=Buffer.alloc(22)
  head.writeUInt16LE(1,2);head.writeUInt16LE(1,4);head.writeUInt16LE(1,10);head.writeUInt16LE(32,12)
  head.writeUInt32LE(data.length,14);head.writeUInt32LE(22,18)
  fs.writeFileSync(path.join(bin,'Lab.ico'),Buffer.concat([head,data]))
}
icon()
const csc=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
execFileSync(csc,['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32icon:'+path.join(bin,'Lab.ico'),'/out:'+path.join(target,'EchoLab.exe'),path.join(root,'Launcher.cs')],{stdio:'inherit',windowsHide:true})
const files={},checks={}
const sha=v=>createHash('sha256').update(v).digest('hex')
function list(dir){
  for(const item of fs.readdirSync(dir,{withFileTypes:true})){
    const file=path.join(dir,item.name)
    if(item.isDirectory()){list(file);continue}
    const key=path.relative(target,file).replaceAll('\\','/')
    const bytes=fs.readFileSync(file)
    checks[key]=sha(bytes)
    files['EchoLab/'+key]=[bytes,{level:file.endsWith('.exe')||file.endsWith('.node')?3:5}]
  }
}
list(target)
const manifest=Buffer.from(JSON.stringify({build,version:process.version,files:checks},null,2))
fs.writeFileSync(path.join(target,'manifest.json'),manifest)
files['EchoLab/manifest.json']=manifest
const archive=path.join(base,'EchoLab-Win64.zip')
const data=zipSync(files)
fs.writeFileSync(archive,data)
fs.writeFileSync(archive+'.sha256',sha(data)+'  EchoLab-Win64.zip\r\n')
console.log(JSON.stringify({base,build,archive,sha256:sha(data),files:Object.keys(files).length,size:data.length},null,2))
