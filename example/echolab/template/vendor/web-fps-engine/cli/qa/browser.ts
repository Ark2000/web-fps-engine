/** Shared Playwright launch / navigation helpers for `wfe qa`. */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Browser, BrowserContext, Frame, Page } from 'playwright-core'
import { type Args, flagBool, flagNum, flagStr, importPeer, loadConfig } from '../util'
import { INSTRUMENT_SCRIPT, type BenchRaw } from './instrument'

export type Rig = 'gpu' | 'swiftshader'

export interface LaunchOptions {
  rig?: Rig
  headless?: boolean
  /** Chrome/Edge executable. Default: `--browser`, `$WFE_CHROME`, `$CHROME_PATH`, then channels chrome → msedge → bundled. */
  executable?: string
  args?: string[]
}

const COMMON_ARGS = [
  '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  '--enable-precise-memory-info',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--ignore-gpu-blocklist',
]

const RIG_ARGS: Record<Rig, string[]> = {
  gpu: ['--enable-gpu', '--enable-gpu-rasterization', '--enable-unsafe-webgpu'],
  swiftshader: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
}

export async function launch(o: LaunchOptions = {}): Promise<Browser> {
  type PW = typeof import('playwright-core')
  const mod = await importPeer<PW & { default?: PW }>('playwright-core', 'wfe qa')
  // CJS interop: named exports may only exist on `default`.
  const chromium = (mod.chromium ?? mod.default?.chromium) as PW['chromium']
  const args = [...COMMON_ARGS, ...RIG_ARGS[o.rig ?? 'gpu'], ...(o.args ?? [])]
  const headless = o.headless ?? true
  const exe = o.executable ?? process.env.WFE_CHROME ?? process.env.CHROME_PATH
  if (exe) return chromium.launch({ executablePath: exe, headless, args })
  const errors: string[] = []
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ channel, headless, args })
    } catch (err) {
      errors.push(`${channel ?? 'bundled'}: ${(err as Error).message.split('\n')[0]}`)
    }
  }
  throw new Error(`could not launch Chromium (pass --browser <path> or set WFE_CHROME):\n  ${errors.join('\n  ')}`)
}

export function launchFromArgs(a: Args, extra: Partial<LaunchOptions> = {}): Promise<Browser> {
  return launch({
    rig: (flagStr(a, 'rig') as Rig | undefined) ?? 'gpu',
    headless: !flagBool(a, 'headful'),
    executable: flagStr(a, 'browser'),
    ...extra,
  })
}

/** Resolve the page under test: positional arg, else the config's testOut. */
export async function resolveTarget(a: Args): Promise<string> {
  let t = a._[0]
  if (!t) {
    const cfg = await loadConfig(flagStr(a, 'config'))
    t = path.resolve(cfg.root ?? '.', cfg.testOut ?? 'work/test.html')
  }
  if (/^(https?|file):/i.test(t)) return t
  const abs = path.resolve(t)
  if (!fs.existsSync(abs)) throw new Error(`target not found: ${t}`)
  return pathToFileURL(abs).href
}

const NO_POINTER_LOCK_SCRIPT = `(() => {
  try {
    Element.prototype.requestPointerLock = function () {
      return Promise.reject(new DOMException('Pointer lock disabled in automated test', 'NotAllowedError'));
    };
    Element.prototype.requestFullscreen = function () {
      return Promise.reject(new DOMException('Fullscreen disabled in automated test', 'NotAllowedError'));
    };
    if ('webkitRequestFullscreen' in Element.prototype) {
      Element.prototype.webkitRequestFullscreen = function () {};
    }
  } catch {}
})();`

export async function newPage(
  browser: Browser,
  a: Args,
): Promise<{ context: BrowserContext; page: Page; consoleErrors: string[] }> {
  const context = await browser.newContext({
    viewport: { width: flagNum(a, 'width', 1280), height: flagNum(a, 'height', 720) },
    deviceScaleFactor: flagNum(a, 'dpr', 1),
  })
  await context.addInitScript({ content: NO_POINTER_LOCK_SCRIPT })
  await context.addInitScript({ content: INSTRUMENT_SCRIPT })
  const page = await context.newPage()
  const consoleErrors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`))
  return { context, page, consoleErrors }
}

/** Default readiness: the probe says ready, or 30 frames have drawn something. */
export const DEFAULT_READY = '(window.__wfe && window.__wfe.ready) || (window.__wfeBench && window.__wfeBench.drawFrames > 30)'

/**
 * Poll a readiness expression. Not `waitForFunction(string)`: Playwright evaluates string predicates with
 * `eval`, which the builds' CSP (no 'unsafe-eval') blocks. `evaluate(string)` goes through CDP and is exempt.
 */
export async function waitReady(page: Page | Frame, expr: string | undefined, timeoutMs: number): Promise<void> {
  const src = `(() => { try { return !!(${expr ?? DEFAULT_READY}) } catch (e) { return false } })()`
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const ok = await page.evaluate(src).catch(() => false)
    if (ok) return
    if (Date.now() > deadline) throw new Error(`timed out after ${timeoutMs} ms waiting for: ${expr ?? DEFAULT_READY}`)
    await sleep(100)
  }
}

export async function runSetup(page: Page | Frame, setup: string | undefined): Promise<void> {
  if (!setup) return
  await page.evaluate(`(async () => { ${setup.includes('return') || setup.includes(';') ? setup : `return (${setup})`} })()`)
}

export async function raw(page: Page): Promise<BenchRaw> {
  return page.evaluate(() => (window as unknown as { __wfeBench: { raw(): BenchRaw } }).__wfeBench.raw())
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

export function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data, null, 2))
}
