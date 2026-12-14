/**
 * `wfe qa contextloss [target] [--ready expr] [--setup expr] [--settle 2] [--lose-ms 1000]
 *                     [--max-resume-ms 2000] [--max-diff 0.01] [--shots dir] [--out result.json]`
 *
 * `WEBGL_lose_context.loseContext()` on every GL context, wait, `restoreContext()`, then assert:
 *   - the context-lost event fired and the page did not reload,
 *   - the render loop resumes (30 drawing frames) within `--max-resume-ms`,
 *   - every AudioContext that was running before is running again,
 *   - no uncaught errors,
 *   - the golden diff (share of pixels with a channel delta > 16) between before/after ≤ `--max-diff`.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { type Args, CliError, flagNum, flagStr, log } from '../util'
import { launchFromArgs, newPage, raw, resolveTarget, runSetup, sleep, waitReady, writeJson } from './browser'

export interface ContextLossResult {
  ok: boolean
  lostEvents: number
  restoredEvents: number
  resumeMs: number | null
  audioBefore: string[]
  audioAfter: string[]
  diff: number
  reloaded: boolean
  errors: string[]
  failures: string[]
}

type W = { __wfeBench: { drawFrames: number; lose(): number; restore(): number }; __wfeNav?: number }

export async function runContextLoss(a: Args): Promise<ContextLossResult> {
  const target = await resolveTarget(a)
  const timeout = flagNum(a, 'timeout', 90) * 1000
  const loseMs = flagNum(a, 'lose-ms', 1000)
  const maxResume = flagNum(a, 'max-resume-ms', 2000)
  const maxDiff = flagNum(a, 'max-diff', 0.01)
  const settle = flagNum(a, 'settle', 2) * 1000
  const shots = flagStr(a, 'shots')
  const browser = await launchFromArgs(a)
  let res: ContextLossResult
  try {
    const { context, page, consoleErrors } = await newPage(browser, a)
    await page.goto(target, { waitUntil: 'commit', timeout })
    await waitReady(page, flagStr(a, 'ready'), timeout)
    await runSetup(page, flagStr(a, 'setup'))
    await sleep(settle)
    await page.evaluate(() => ((window as unknown as W).__wfeNav = 1))
    const before = await page.screenshot()
    const audioBefore = (await raw(page)).audio

    const contexts = await page.evaluate(() => (window as unknown as W).__wfeBench.lose())
    if (!contexts) throw new CliError('no GPU context/device found for contextloss test')
    await sleep(loseMs)
    const midFrames = await page.evaluate(() => (window as unknown as W).__wfeBench.drawFrames)
    await page.evaluate(() => (window as unknown as W).__wfeBench.restore())
    const t0 = Date.now()
    let resumeMs: number | null = null
    try {
      await page.waitForFunction(
        (m) => (window as unknown as W).__wfeBench.drawFrames >= m + 30,
        midFrames,
        { timeout: Math.max(maxResume * 3, 6000), polling: 50 },
      )
      resumeMs = Date.now() - t0
    } catch {
      resumeMs = null
    }
    await sleep(Math.max(1500, settle / 2))
    const after = await page.screenshot()
    const reloaded = (await page.evaluate(() => (window as unknown as W).__wfeNav ?? 0)) !== 1
    const r = await raw(page)
    const diff = await pixelDiff(browser, before, after)
    if (shots) {
      fs.mkdirSync(shots, { recursive: true })
      fs.writeFileSync(path.join(shots, 'contextloss-before.png'), before)
      fs.writeFileSync(path.join(shots, 'contextloss-after.png'), after)
    }
    const failures: string[] = []
    if (r.lost < 1) failures.push('device/context lost never fired')
    if (r.restored < 1) failures.push('device/context restored never fired')
    if (reloaded) failures.push('page reloaded instead of recovering')
    if (resumeMs === null) failures.push('render loop did not resume')
    else if (resumeMs > maxResume) failures.push(`resume took ${resumeMs} ms > ${maxResume} ms`)
    audioBefore.forEach((s, i) => {
      if (s === 'running' && r.audio[i] !== 'running') failures.push(`AudioContext #${i} ${r.audio[i]} after restore`)
    })
    if (diff > maxDiff) failures.push(`golden diff ${(diff * 100).toFixed(2)}% > ${(maxDiff * 100).toFixed(2)}%`)
    const errors = [...consoleErrors, ...r.errors].filter(
      (e, i, arr) => arr.indexOf(e) === i && !/CONTEXT_LOST_WEBGL|context lost/i.test(e),
    )
    if (errors.length) failures.push(`${errors.length} error(s)`)
    res = {
      ok: !failures.length,
      lostEvents: r.lost,
      restoredEvents: r.restored,
      resumeMs,
      audioBefore,
      audioAfter: r.audio,
      diff,
      reloaded,
      errors,
      failures,
    }
    await context.close()
  } finally {
    await browser.close()
  }
  log(
    `contextloss: ${res.ok ? 'PASS' : 'FAIL'}  resume ${res.resumeMs ?? '-'} ms  diff ${(res.diff * 100).toFixed(2)}%  ` +
      `audio ${res.audioBefore.join(',') || '-'} → ${res.audioAfter.join(',') || '-'}`,
  )
  for (const f of res.failures) log(`  ✗ ${f}`)
  for (const e of res.errors.slice(0, 10)) log(`    ${e}`)
  const out = flagStr(a, 'out')
  if (out) writeJson(out, res)
  if (!res.ok) throw new CliError('context-loss check failed')
  return res
}

/** Fraction of pixels whose max channel delta exceeds 16, computed in a blank page. */
export async function pixelDiff(browser: Browser, a: Buffer, b: Buffer): Promise<number> {
  const ctx = await browser.newContext()
  const page: Page = await ctx.newPage()
  try {
    return await page.evaluate(
      async ([x, y]) => {
        const load = async (b64: string): Promise<ImageBitmap> => {
          const bin = atob(b64)
          const u = new Uint8Array(bin.length)
          for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
          return createImageBitmap(new Blob([u], { type: 'image/png' }))
        }
        const [i1, i2] = await Promise.all([load(x), load(y)])
        const w = Math.min(i1.width, i2.width)
        const h = Math.min(i1.height, i2.height)
        const c = new OffscreenCanvas(w, h)
        const g = c.getContext('2d') as OffscreenCanvasRenderingContext2D
        g.drawImage(i1, 0, 0)
        const d1 = g.getImageData(0, 0, w, h).data
        g.clearRect(0, 0, w, h)
        g.drawImage(i2, 0, 0)
        const d2 = g.getImageData(0, 0, w, h).data
        let bad = 0
        for (let i = 0; i < d1.length; i += 4) {
          const m = Math.max(Math.abs(d1[i] - d2[i]), Math.abs(d1[i + 1] - d2[i + 1]), Math.abs(d1[i + 2] - d2[i + 2]))
          if (m > 16) bad++
        }
        return bad / (w * h)
      },
      [a.toString('base64'), b.toString('base64')] as const,
    )
  } finally {
    await ctx.close()
  }
}
