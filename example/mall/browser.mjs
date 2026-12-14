import { hostname } from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { base, root, common, out, pageWorker, provenance, save, sha256, prebuiltWeb } from './build.mjs'

export async function buildWeb(file = path.join(out, 'After Closing.html')) {
  const packed = prebuiltWeb()
  if (packed) return packed
  const { build } = await import('esbuild')
  const shell = fs.readFileSync(path.resolve(base, 'shell.html'), 'utf8')
  const worker = await pageWorker(false)
  const identity = provenance()
  const script = await build({
    ...common,
    entryPoints: ['web.ts'],
    format: 'iife',
    platform: 'browser',
    minify: true,
    define: { PAGE_WORKER: JSON.stringify(worker), IDENTITY: JSON.stringify(identity), BUILD: '"__BUILD_HASH__"' },
  })
  const hash = sha256(script.outputFiles[0].contents)
  // esbuild inlines BUILD separately in throughput, sustained and presented export paths.
  const source = script.outputFiles[0].text
  if (!source.includes('__BUILD_HASH__')) throw new Error('Missing web build identity')
  const code = source.replaceAll('__BUILD_HASH__', hash)
  const licenses = ['LICENSE', 'node_modules/@dimforge/rapier3d-compat/LICENSE', 'node_modules/fflate/LICENSE']
    .map((name) => name + '\n' + fs.readFileSync(path.join(root, name), 'utf8'))
    .join('\n')
  const html =
    shell.replace('/*INLINE*/', () => code.replaceAll(/<\/script/gi, '<\\/script')) +
    '\n<!--\n' +
    licenses.replaceAll('--', '- -') +
    '\n-->\n'
  save(file, html)
  const compressed = gzipSync(html, { level: 9 })
  if (compressed.length > 30e6) throw new Error('Compressed HTML exceeds the 30 MB web budget')
  console.error(file, Buffer.byteLength(html) + ' bytes, gzip ' + compressed.length)
  return { file, compressedBytes: compressed.length, build: hash }
}

export async function browserQA(values, callback) {
  const { chromium } = await import('playwright-core')
  const executablePath = values.browser ?? process.env.WFE_CHROME ?? process.env.CHROME_PATH
  const flags = [
    '--enable-gpu',
    '--force-high-performance-gpu',
    '--mute-audio',
    '--enable-precise-memory-info',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-gpu-vsync',
    '--disable-frame-rate-limit',
  ]
  let browser
  const failures = []
  for (const channel of executablePath ? [undefined] : ['chrome', 'msedge', undefined]) {
    try {
      browser = await chromium.launch({ headless: true, channel, executablePath, args: flags })
      break
    } catch (e) {
      failures.push(e.message.split('\n')[0])
    }
  }
  if (!browser) throw new Error(failures.join('\n'))
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      hasTouch: !!values.touchQA,
      isMobile: !!values.touchQA,
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    const result = await callback(page)
    if (errors.length) throw new Error(errors.join('\n'))
    return result
  } finally {
    await browser.close()
  }
}

export function checkWebAdapter(caps, expected) {
  if (!expected) return
  const id = [caps?.vendor, caps?.device, caps?.description].join(' ').toLowerCase()
  if (!id.includes(expected.toLowerCase())) throw new Error('Expected ' + expected + ', selected ' + id)
}

export async function benchmarkWeb(config, cache, values) {
  const web = await buildWeb()
  return browserQA(values, async (page) => {
    const url = pathToFileURL(web.file)
    url.search = new URLSearchParams({ qa: '1', profile: config.profile, machine: hostname() })
    await page.goto(url.href, { waitUntil: 'load' })
    await page.waitForFunction(() => window.__mall?.ready || window.__mall?.error, null, { timeout: 60000 })
    if (values['expect-gpu']) {
      const caps = await page.evaluate(() => window.__mall.caps)
      checkWebAdapter(caps, values['expect-gpu'])
    }
    return page.evaluate(
      ([config, cache]) => {
        if (window.__mall.error) throw new Error(window.__mall.error)
        return window.__mall.bench(config, cache)
      },
      [{ ...config, binaryBytes: web.compressedBytes }, cache],
    )
  })
}
