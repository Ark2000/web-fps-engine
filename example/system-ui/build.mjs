// Works in the WFE checkout and in an unrelated application with the tarball installed.
import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'

const here = import.meta.dirname
const { outputFiles, metafile } = await build({
  absWorkingDir: here,
  entryPoints: ['main.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  metafile: true,
  write: false,
})
const inputs = Object.keys(metafile.inputs)
if (inputs.some(file => /(^|\/)three\//.test(file))) throw Error('Unexpected 3D dependency')
const license = await readFile(new URL('./LICENSE', import.meta.resolve('web-fps-engine/package.json')), 'utf8')
const js = outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script')
const html = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>雾线以北 · Northbound</title>
<!-- ${license} -->
<body style="margin:0;overflow:hidden">
<canvas aria-label="雾线以北，湖区测绘计划" tabindex="0" style="display:block;width:100vw;height:100vh;touch-action:none"></canvas>
<script>${js}</script></body></html>`
await writeFile(new URL('Northbound.html', import.meta.url), html)
console.log(JSON.stringify({ bytes: Buffer.byteLength(html), inputs }))
