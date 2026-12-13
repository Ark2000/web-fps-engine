// Reproduce fast dual-GPU desktop captures using the exact prebuilt single-file release.
// Serve the document to Playwright from memory. There is no listening socket or change to browser settings.
import { chromium } from 'playwright-core'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { hostname } from 'node:os'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const options = Object.fromEntries(
  ['profile', 'file', 'out', 'repeat', 'expect-gpu', 'browser', 'smoke', 'sha256'].map((k) => [k, { type: 'string' }]),
)
const { values } = parseArgs({ options: { ...options, trace: { type: 'boolean' } } })
const base = path.dirname(fileURLToPath(import.meta.url))
const local = path.join(base, 'After Closing.html')
const file = path.resolve(values.file ?? (fs.existsSync(local) ? local : path.join(base, 'out', 'After Closing.html')))
const smoke = values.smoke !== undefined
const times = Number(values.repeat ?? (smoke ? 1 : 3))
const duration = Number(values.smoke ?? 160)
const profile = values.profile ?? 'webHigh'
if (!['webHigh', 'webCompatible'].includes(profile)) throw new Error('Select webHigh or webCompatible')
if (!Number.isSafeInteger(times) || times < 1 || !(duration > 0 && duration <= 160))
  throw new Error('Expected a positive repeat count and a duration up to 160 seconds')
const out = path.resolve(values.out ?? path.join(base, 'out', smoke ? 'isolated-diagnostics' : 'isolated'))
const bytes = fs.readFileSync(file)
const sha256 = createHash('sha256').update(bytes).digest('hex')
const manifest = path.join(base, 'release.json')
const release = file === local && fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : null
if (
  (values.sha256 && sha256 !== values.sha256.toLowerCase()) ||
  (release && sha256 !== release.files['After Closing.html'])
)
  throw new Error('Unexpected HTML SHA-256')
const compressed = gzipSync(bytes, { level: 9 }).length
const flags = [
  '--enable-gpu',
  '--mute-audio',
  '--enable-precise-memory-info',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--disable-gpu-vsync',
  '--disable-frame-rate-limit',
  '--force-high-performance-gpu',
]
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Content-Type': 'text/html; charset=utf-8',
}
const save = (name, value) => fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + '\n')
async function launch() {
  const executablePath = values.browser ?? process.env.WFE_CHROME ?? process.env.CHROME_PATH
  const errors = []
  for (const channel of executablePath ? [undefined] : ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ headless: true, channel, executablePath, args: flags })
    } catch (err) {
      errors.push(err.message.split('\n')[0])
    }
  }
  throw new Error(errors.join('\n'))
}

async function pair(iteration) {
  const browser = await launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    const url = 'http://127.0.0.1/after-closing.html?' + new URLSearchParams({ qa: '1', profile, machine: hostname() })
    await page.route('**/*', (route) =>
      route.request().url() === url ? route.fulfill({ body: bytes, headers }) : route.abort(),
    )
    await page.goto(url, { waitUntil: 'load' })
    await page.waitForFunction(() => window.__mall?.ready || window.__mall?.error, null, { timeout: 60000 })
    const env = await page.evaluate(() => {
      if (window.__mall.error) throw new Error(window.__mall.error)
      // Probe timer precision before starting the capture. Do not alter the clock or the trace.
      let last = performance.now(),
        best = Infinity
      for (let i = 0; i < 10000; i++) {
        const now = performance.now()
        if (now > last) best = Math.min(best, now - last)
        last = now
      }
      return {
        isolated: crossOriginIsolated,
        resolutionUs: Number.isFinite(best) ? Math.round(1000 * best) : null,
        adapter: window.__mall.caps,
      }
    })
    if (!env.isolated) throw new Error('Browser isolation unavailable')
    const cdp = await browser.newBrowserCDPSession()
    const info = await cdp.send('SystemInfo.getInfo')
    const renderer = info.gpu?.auxAttributes?.glRenderer ?? null
    await cdp.detach()
    const gpu = [env.adapter.vendor, env.adapter.device, env.adapter.description].join(' ').toLowerCase()
    if (values['expect-gpu'] && !gpu.includes(values['expect-gpu'].toLowerCase()))
      throw new Error('Expected ' + values['expect-gpu'] + ', selected ' + gpu)
    if (env.adapter.fallback !== false) throw new Error('Expected a hardware adapter')
    console.error(profile + '  ' + iteration + '/' + times + '  ' + gpu + '  ' + env.resolutionUs + ' us  ' + renderer)
    const result = await page.evaluate((config) => window.__mall.bench(config, 'both'), {
      profile,
      iteration,
      trace: values.trace,
      duration,
      smoke,
      thermal: false,
      binaryBytes: compressed,
    })
    if (errors.length) throw new Error(errors.join('\n'))
    if (result.length !== 2 || result[0].cache !== 'cold' || result[1].cache !== 'warm')
      throw new Error('Incomplete cache pair')
    for (const r of result) {
      if (
        r.profile !== profile ||
        r.iteration !== iteration ||
        r.platform.adapter.vendor !== env.adapter.vendor ||
        (release &&
          (r.build !== release.web.build ||
            r.engine !== release.identity.engine ||
            r.workload !== release.identity.fingerprint))
      )
        throw new Error('Capture identity changed')
      save(profile + '-' + r.cache + '-' + iteration + '.json', r)
      console.log(
        JSON.stringify({
          profile,
          iteration,
          cache: r.cache,
          fps: r.summary.fps,
          p99: r.summary.metrics.frameMs.p99,
          over50: r.summary.over50ms,
          eligible: r.acceptance.eligible,
        }),
      )
    }
    save(profile + '-host-' + iteration + '.json', {
      machine: hostname(),
      sha256,
      profile,
      iteration,
      browser: browser.version(),
      flags,
      headers,
      renderer,
      ...env,
    })
    if (!smoke && result.some((r) => !r.acceptance.eligible))
      throw new Error('Ineligible capture. Check acceptance.reasons')
  } finally {
    await browser.close()
  }
}
fs.mkdirSync(out, { recursive: true })
for (let i = 1; i <= times; i++) await pair(i)
