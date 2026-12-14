import { build } from 'esbuild'
import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { engineDir, singleThree } from './distribution.mjs'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
await fs.mkdir('build', { recursive: true })
await fs.mkdir('.cache', { recursive: true })
const textureCache = new Map()
async function asset(file) {
  if (textureCache.has(file)) return textureCache.get(file)
  const data = await fs.readFile(file)
  const name = path.basename(file)
  const macro = name === 'mat-hide.png' || name === 'mat-enamel.png'
  const width = macro ? 640 : 0
  const quality = name === 'art-laboratory.png' ? 94 : macro ? 89 : name.startsWith('mat-') ? 92 : 87
  const k = createHash('sha256')
    .update(data)
    .update(width ? width + '@' + quality : String(quality))
    .digest('hex')
  const cached = '.cache/' + k + '.webp'
  let buf = await fs.readFile(cached).catch(() => null)
  if (!buf) {
    const source = sharp(data)
    if (width) source.resize(width)
    buf = await source.webp({ quality, effort: 5 }).toBuffer()
    await fs.writeFile(cached, buf)
  }
  const url = 'data:image/webp;base64,' + buf.toString('base64')
  textureCache.set(file, url)
  return url
}
const qa = process.argv.includes('--qa')
const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  loader: { '.wgsl': 'text' },
  minify: !qa,
  platform: 'browser',
  target: 'es2022',
  write: false,
  format: 'iife',
  legalComments: 'inline',
  define: { __QA__: String(qa) },
  plugins: [
    singleThree,
    {
      name: 'legacy-android-wgsl',
      setup(ctx) {
        ctx.onLoad({ filter: /three\.webgpu\.js$/ }, async ({ path }) => {
          // Chrome 127 predates WebGPU compatibility mode. Its depth loads
          // already return scalars and it only accepts the original flat syntax.
          const source = await fs.readFile(path, 'utf8')
          const legacy = String.raw`/Android.*Chrome\/12[1-9]\./.test(navigator.userAgent)`
          const flat = `(${legacy} ? '@interpolate(flat)' : '@interpolate(flat, either)')`
          const contents = source
            .replace('@interpolate(flat, either) vBaseArrayLayer', '${' + flat + '} vBaseArrayLayer')
            .replace("' @interpolate(flat, either)'", "' ' + " + flat)
            .replace(
              "this.compatibilityMode = ! device.features.has( 'core-features-and-limits' );",
              `this.compatibilityMode = !device.features.has('core-features-and-limits') && !${legacy};`,
            )
          return { contents, loader: 'js' }
        })
      },
    },
    {
      name: 'embed-plates',
      setup(ctx) {
        ctx.onLoad({ filter: /\.png$/ }, async (args) => ({
          loader: 'text',
          contents: await asset(args.path),
        }))
      },
    },
  ],
})
const css = await fs.readFile('src/style.css', 'utf8')
const notices = (
  await Promise.all(
    [
      ['web-fps-engine', engineDir() + '/LICENSE'],
      ['three.js', 'node_modules/three/LICENSE'],
    ].map(async ([name, path]) => name + '\n' + (await fs.readFile(path, 'utf8')).trim()),
  )
).join('\n\n')
if (notices.includes('-->')) throw Error('Unexpected markup in license text')
const shell = await fs.readFile('src/shell.html', 'utf8')
for (const marker of ['/*STYLE*/', '/*CODE*/', '</head>']) {
  if (shell.split(marker).length !== 2) throw Error('Missing or repeated template marker ' + marker)
}
// The native file picker is invoked on demand. No markup is used for menu content.
const body = shell.match(/<body>([\s\S]*?)<script>/)?.[1]
if (
  body?.replace(/<canvas\b[^>]*><\/canvas>/g, '').trim() !== '' ||
  !['scene', 'hud'].every((id) => body.includes('id="' + id + '"'))
) {
  throw Error('Echo Lab requires a scene and HUD canvas as its only visible surfaces')
}
const html = shell
  .replace('</head>', () => '<!--\n' + notices + '\n-->\n</head>')
  .replace('/*STYLE*/', () => css)
  .replace('/*CODE*/', () => result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'))
const file = qa ? 'build/qa.html' : 'build/EchoLab.html'
await fs.writeFile(file, html)
console.log(file, '·', (Buffer.byteLength(html) / 1048576).toFixed(2), 'MiB')
