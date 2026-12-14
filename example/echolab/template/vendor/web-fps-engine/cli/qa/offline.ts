/**
 * `wfe qa offline [file] [--wait 8] [--ready expr] [--setup expr] [--shot out.png] [--out result.json]`
 *
 * Loads the shipping HTML as `srcdoc` of a sandboxed (`allow-scripts` only → opaque origin, no storage)
 * iframe under a strict CSP inherited from the host page, with every http(s) request aborted. Passes when:
 * no network request was attempted, no uncaught error / console error, no CSP violation, and frames drew.
 * Storage must degrade gracefully (SaveStore → memory, BakeCache → no-op).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Args, CliError, flagBool, flagNum, flagStr, log } from '../util'
import { launchFromArgs, newPage, resolveTarget, runSetup, sleep, waitReady, writeJson } from './browser'
import type { BenchRaw } from './instrument'

export const OFFLINE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'media-src data: blob:',
  'font-src data: blob:',
  'connect-src data: blob:',
  'worker-src blob:',
  "frame-src 'self' about: data: blob:",
].join('; ')

export interface OfflineResult {
  ok: boolean
  external: string[]
  errors: string[]
  csp: string[]
  drawFrames: number
  ready: boolean | null
  storage: string
}

export async function runOffline(a: Args): Promise<OfflineResult> {
  const target = await resolveTarget(a)
  if (!target.startsWith('file:')) throw new CliError('wfe qa offline needs a local HTML file')
  const html = fs.readFileSync(fileURLToPath(target), 'utf8')
  const waitS = flagNum(a, 'wait', 8)
  const readyExpr = flagStr(a, 'ready')
  const setup = flagStr(a, 'setup')
  const browser = await launchFromArgs(a)
  const external: string[] = []
  let res: OfflineResult
  try {
    const { context, page, consoleErrors } = await newPage(browser, a)
    await context.route('**/*', (route) => {
      const u = route.request().url()
      if (/^(https?|wss?|ftp):/i.test(u)) {
        external.push(u)
        return route.abort('blockedbyclient')
      }
      return route.continue()
    })
    const host =
      `<!doctype html><html><head><meta charset="utf-8">` +
      `<meta http-equiv="Content-Security-Policy" content="${OFFLINE_CSP}">` +
      `<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100vw;height:100vh;display:block}</style>` +
      `</head><body><iframe id="g" sandbox="allow-scripts allow-pointer-lock" allow="autoplay; fullscreen"></iframe></body></html>`
    await page.setContent(host, { waitUntil: 'load' })
    await page.evaluate((doc) => {
      ;(document.getElementById('g') as HTMLIFrameElement).srcdoc = doc
    }, html)
    // Locate the game frame (the srcdoc child).
    let frame = page.frames().find((f) => f !== page.mainFrame())
    for (let i = 0; !frame && i < 50; i++) {
      await sleep(100)
      frame = page.frames().find((f) => f !== page.mainFrame())
    }
    if (!frame) throw new CliError('game iframe did not attach')
    await frame.waitForLoadState('domcontentloaded', { timeout: 60_000 }).catch(() => undefined)
    const gameFrame = frame
    if (setup) {
      await sleep(1000)
      await runSetup(gameFrame, setup).catch((e) => consoleErrors.push(`setup: ${String(e)}`))
    }
    let ready: boolean | null = null
    const deadline = Date.now() + waitS * 1000
    if (readyExpr) {
      ready = await waitReady(gameFrame, readyExpr, waitS * 1000).then(
        () => true,
        () => false,
      )
    }
    await sleep(Math.max(0, deadline - Date.now()))
    const r = (await frame.evaluate(() => (window as unknown as { __wfeBench?: { raw(): BenchRaw } }).__wfeBench?.raw() ?? null)) as BenchRaw | null
    const storage = (await frame.evaluate(() => {
      try {
        return window.localStorage ? 'available' : 'absent'
      } catch (e) {
        return 'throws: ' + (e as Error).name
      }
    })) as string
    const shot = flagStr(a, 'shot')
    if (shot) {
      fs.mkdirSync(path.dirname(path.resolve(shot)), { recursive: true })
      await page.screenshot({ path: shot })
    }
    const errors = [...consoleErrors, ...(r?.errors ?? [])].filter((e, i, arr) => arr.indexOf(e) === i)
    const csp = r?.csp ?? []
    const drawFrames = r?.drawFrames ?? 0
    const needDraw = !flagBool(a, 'no-render')
    res = {
      ok: !external.length && !errors.length && !csp.length && (!needDraw || drawFrames > 0) && ready !== false,
      external,
      errors,
      csp,
      drawFrames,
      ready,
      storage,
    }
    await context.close()
  } finally {
    await browser.close()
  }
  log(`offline: ${res.ok ? 'PASS' : 'FAIL'}  frames drawn ${res.drawFrames}  storage ${res.storage}${res.ready === null ? '' : `  ready ${res.ready}`}`)
  for (const u of res.external) log(`  ✗ network: ${u}`)
  for (const e of res.errors) log(`  ✗ error: ${e}`)
  for (const c of res.csp) log(`  ✗ csp: ${c}`)
  const out = flagStr(a, 'out')
  if (out) writeJson(out, res)
  if (!res.ok) throw new CliError('offline check failed')
  return res
}
