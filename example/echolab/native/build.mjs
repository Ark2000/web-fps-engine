import { createRequire } from 'node:module'
import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('.', import.meta.url))
const template = path.resolve(root, '../template')
const require = createRequire(path.join(template, 'package.json'))
const { build } = require('esbuild')
const sharp = require('sharp')
const { singleThree } = await import('../template/scripts/distribution.mjs')

async function embed(file) {
  const bytes = await fs.readFile(file)
  const name = path.basename(file)
  const macro = name === 'mat-hide.png' || name === 'mat-enamel.png'
  const width = macro ? 640 : 0
  const quality = name === 'art-laboratory.png' ? 94 : macro ? 89 : name.startsWith('mat-') ? 92 : 87
  const k = createHash('sha256').update(bytes).update(width ? width+'@'+quality : String(quality)).digest('hex')
  const cached = path.join(template,'.cache',k+'.webp')
  let data = await fs.readFile(cached).catch(() => null)
  if (!data) {
    const source = sharp(bytes)
    if (width) source.resize(width)
    data = await source.webp({quality,effort:5}).toBuffer()
  }
  return 'data:image/webp;base64,' + data.toString('base64')
}

await build({
  absWorkingDir: root, entryPoints: ['game-entry.mjs'], outfile:'lab.bundle.mjs',
  bundle:true, treeShaking:true, platform:'node', target:'node22', format:'esm',
  nodePaths:[path.join(template,'node_modules')], legalComments:'inline',
  define:{__QA__:'false'}, plugins:[singleThree,{name:'plates',setup(ctx){
    ctx.onLoad({filter:/\.png$/},async ({path})=>({contents:await embed(path),loader:'text'}))
  }}],
})
console.log('Echo Lab shared game bundle', (await fs.stat(path.join(root,'lab.bundle.mjs'))).size, 'bytes')
