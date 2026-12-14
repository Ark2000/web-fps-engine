/**
 * `wfe qa bench [target] [--scenes scenes.json] [--rig gpu|swiftshader] [--frames 600] [--warmup 120]
 *               [--out qa/bench.json] [--shots dir] [--ready expr] [--timeout 90] [--browser path] [--headful]`
 *
 * scenes.json: `{ "url"?: "...", "scenes": [ { "name", "setup"?: "js", "ready"?: "js", "frames"?, "warmup"? } ] }`
 * (or a bare array). Each scene loads in a fresh browser context, waits for readiness, runs `setup` (pose,
 * quality, flags through `__wfe.game`), warms up, then records frame times, draws, triangles and long tasks with
 * the injected WebGL instrumentation. Heap is read via CDP after a forced GC; the heap slope is sampled without GC.
 */
import fs from 'node:fs'
import path from 'node:path'
import { type Args, flagNum, flagStr, log } from '../util'
import { launchFromArgs, newPage, raw, resolveTarget, runSetup, sleep, waitReady, writeJson } from './browser'
import { type FrameStats, frameStats } from './instrument'

export interface Scene {
  name: string
  url?: string
  setup?: string
  ready?: string
  frames?: number
  warmup?: number
}

export interface SceneResult extends FrameStats {
  name: string
  backend: 'webgpu' | 'webgl2' | 'unknown'
  boot: {
    domContentLoadedMs: number
    loadMs: number
    firstDrawMs: number
    readyMs: number
    marks: Record<string, number>
    longTasks: { count: number; totalMs: number; maxMs: number }
  }
  heapMB: number
  heapSlopeKBs: number
  allocRateKBs: number
  renderer: unknown
  assets: unknown
  contextLost: number
  errors: string[]
}

export interface BenchReport {
  meta: { date: string; rig: string; target: string; frames: number; userAgent: string; gpu: string }
  scenes: Record<string, SceneResult>
}

export async function runBench(a: Args): Promise<BenchReport> {
  const target = await resolveTarget(a)
  const scenesFile = flagStr(a, 'scenes')
  let scenes: Scene[] = [{ name: 'default' }]
  let baseUrl = target
  if (scenesFile) {
    const j = JSON.parse(fs.readFileSync(scenesFile, 'utf8')) as Scene[] | { url?: string; scenes: Scene[] }
    if (Array.isArray(j)) scenes = j
    else {
      scenes = j.scenes
      if (j.url && !a._[0]) baseUrl = j.url
    }
  }
  const frames = flagNum(a, 'frames', 600)
  const warmup = flagNum(a, 'warmup', 120)
  const timeout = flagNum(a, 'timeout', 90) * 1000
  const shots = flagStr(a, 'shots')
  const out = flagStr(a, 'out', 'qa/bench.json') as string
  const rig = flagStr(a, 'rig', 'gpu') as string

  const browser = await launchFromArgs(a)
  const report: BenchReport = {
    meta: { date: new Date().toISOString(), rig, target: baseUrl, frames, userAgent: '', gpu: '' },
    scenes: {},
  }
  try {
    for (const sc of scenes) {
      log(`bench: ${sc.name}`)
      const { context, page, consoleErrors } = await newPage(browser, a)
      const cdp = await context.newCDPSession(page)
      await cdp.send('HeapProfiler.enable')
      const t0 = Date.now()
      await page.goto(sc.url ?? baseUrl, { waitUntil: 'commit', timeout })
      await waitReady(page, sc.ready ?? flagStr(a, 'ready'), timeout)
      const readyMs = Date.now() - t0
      if (!report.meta.userAgent) {
        report.meta.userAgent = await page.evaluate(() => navigator.userAgent)
        report.meta.gpu = await page.evaluate(() => {
          const c = document.createElement('canvas').getContext('webgl2')
          const ext = c?.getExtension('WEBGL_debug_renderer_info')
          return c && ext ? String(c.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown'
        })
      }
      await runSetup(page, sc.setup)
      await waitFrames(page, sc.warmup ?? warmup, timeout)

      const boot = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
        const marks: Record<string, number> = {}
        for (const m of performance.getEntriesByType('mark')) if (m.name.startsWith('wfe:')) marks[m.name.slice(4)] = Math.round(m.startTime)
        const B = (window as unknown as { __wfeBench: { firstDrawAt: number; bootLongTasks: { duration: number }[] } }).__wfeBench
        const lt = B.bootLongTasks
        return {
          domContentLoadedMs: Math.round(nav?.domContentLoadedEventEnd ?? 0),
          loadMs: Math.round(nav?.loadEventEnd ?? 0),
          firstDrawMs: Math.round(B.firstDrawAt),
          marks,
          longTasks: {
            count: lt.length,
            totalMs: Math.round(lt.reduce((s, t) => s + t.duration, 0)),
            maxMs: Math.round(lt.reduce((s, t) => Math.max(s, t.duration), 0)),
          },
        }
      })

      await cdp.send('HeapProfiler.collectGarbage')
      await sleep(100)
      const heapStart = (await cdp.send('Runtime.getHeapUsage')).usedSize
      const tStart = Date.now()
      const want = sc.frames ?? frames
      await page.evaluate((n) => (window as unknown as { __wfeBench: { start(cap: number): void } }).__wfeBench.start(n), want)
      await waitRecorded(page, want, timeout)
      const r = await page.evaluate(() => (window as unknown as { __wfeBench: { stop(): import('./instrument').BenchRaw } }).__wfeBench.stop())
      const heapEnd = (await cdp.send('Runtime.getHeapUsage')).usedSize
      const dur = (Date.now() - tStart) / 1000
      await cdp.send('HeapProfiler.collectGarbage')
      await sleep(100)
      const heapGc = (await cdp.send('Runtime.getHeapUsage')).usedSize
      const probe = await page.evaluate(() => {
        const w = (window as unknown as { __wfe?: { renderer?: unknown; assets?: unknown } }).__wfe
        return { renderer: w?.renderer ?? null, assets: w?.assets ?? null }
      })
      const all = await raw(page)
      const res: SceneResult = {
        name: sc.name,
        backend: r.backend,
        ...frameStats(r),
        boot: { ...boot, readyMs },
        heapMB: Math.round((heapGc / 1048576) * 100) / 100,
        // Retained growth between two forced GCs (leaks) vs. raw allocation pressure (minor-GC driver).
        heapSlopeKBs: Math.round(((heapGc - heapStart) / 1024 / Math.max(0.001, dur)) * 10) / 10,
        allocRateKBs: Math.round(((heapEnd - heapStart) / 1024 / Math.max(0.001, dur)) * 10) / 10,
        renderer: probe.renderer,
        assets: probe.assets,
        contextLost: all.lost,
        errors: [...all.errors, ...consoleErrors].slice(0, 50),
      }
      report.scenes[sc.name] = res
      log(
        `  [${res.backend}] fps ${res.fps}  p50 ${res.p50}  p95 ${res.p95}  p99 ${res.p99}  max ${res.maxMs} ms  hitches ${res.hitches}  ` +
          `draws ${res.draws.mean}  tris ${res.tris.mean}  heap ${res.heapMB} MB (slope ${res.heapSlopeKBs} KB/s, alloc ${res.allocRateKBs} KB/s)  long ${res.longTasks.count}`,
      )
      if (shots) {
        fs.mkdirSync(shots, { recursive: true })
        await page.screenshot({ path: path.join(shots, `${sc.name.replace(/[^\w-]+/g, '_')}.png`) })
      }
      await context.close()
    }
  } finally {
    await browser.close()
  }
  writeJson(out, report)
  log(`bench → ${out}`)
  return report
}

async function waitFrames(page: import('playwright-core').Page, n: number, timeout: number): Promise<void> {
  if (n <= 0) return
  const start = await page.evaluate(() => (window as unknown as { __wfeBench: { drawFrames: number } }).__wfeBench.drawFrames)
  await page.waitForFunction(
    ([s, k]) => (window as unknown as { __wfeBench: { drawFrames: number } }).__wfeBench.drawFrames >= s + k,
    [start, n] as const,
    { timeout, polling: 100 },
  )
}

/**
 * Wait for `n` recorded frames with ONE in-page promise, so Playwright's own polling doesn't allocate in the
 * page during the measurement window (it would pollute the heap slope).
 */
async function waitRecorded(page: import('playwright-core').Page, n: number, timeout: number): Promise<void> {
  await page.evaluate(
    ([k, ms]) =>
      new Promise<void>((resolve, reject) => {
        const B = (window as unknown as { __wfeBench: { recorded: number } }).__wfeBench
        const end = performance.now() + ms
        const check = (): void => {
          if (B.recorded >= k) resolve()
          else if (performance.now() > end) reject(new Error(`only ${B.recorded}/${k} frames recorded`))
          else setTimeout(check, 500)
        }
        check()
      }),
    [n, timeout] as const,
  )
}
