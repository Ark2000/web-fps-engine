/**
 * QA probe: exposes `window.__wfe` in test builds only.
 *
 * `wfe build` defines `__TEST__` (`true` for `--test`, `false` otherwise); with `false` the whole body is dead
 * code and esbuild drops it. Without any define (library consumers not using `wfe build`) the probe stays off.
 *
 * Games attach their own QA object under `__wfe.game` (`installProbe({ engine, assets, game: QA })`, or later
 * via `probe.game = …`), so existing scripts keep working through a one-line shim (`window.QA = __wfe.game`).
 */

declare const __TEST__: boolean

/** Structural views of engine objects, so this module has no runtime imports. */
export interface ProbeContext {
  engine?: {
    stats?: unknown
    renderer?: { info?: unknown }
    tier?: unknown
    caps?: unknown
  } & Record<string, unknown>
  stats?: unknown
  assets?: { memory: unknown } & Record<string, unknown>
  pipe?: { debug?: string; info?: unknown } & Record<string, unknown>
  audio?: unknown
  game?: unknown
  [k: string]: unknown
}

export interface WfeProbe {
  readonly version: 1
  readonly stats: unknown
  readonly marks: { name: string; t: number }[]
  readonly assets: unknown
  readonly renderer: unknown
  engine: unknown
  pipe: unknown
  audio: unknown
  game: unknown
  /** Free-form counters games can bump (`__wfe.counters.puzzles++`). */
  counters: Record<string, number>
  /** Set by the game when the first interactive frame is shown. */
  ready: boolean
  /** Arbitrary extra context. */
  ctx: ProbeContext
}

const TEST: boolean = typeof __TEST__ !== 'undefined' && __TEST__

export function installProbe(ctx: ProbeContext): WfeProbe | undefined {
  if (!TEST) return undefined
  const g = globalThis as unknown as { __wfe?: WfeProbe }
  const probe: WfeProbe = {
    version: 1,
    get stats() {
      return ctx.stats ?? ctx.engine?.stats ?? null
    },
    get marks() {
      if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return []
      const out: { name: string; t: number }[] = []
      for (const e of performance.getEntriesByType('mark')) {
        if (e.name.startsWith('wfe:')) out.push({ name: e.name.slice(4), t: e.startTime })
      }
      return out
    },
    get assets() {
      return ctx.assets?.memory ?? null
    },
    get renderer() {
      return ctx.engine?.renderer?.info ?? null
    },
    get engine() {
      return ctx.engine ?? null
    },
    set engine(v) {
      ctx.engine = v as ProbeContext['engine']
    },
    get pipe() {
      return ctx.pipe ?? null
    },
    set pipe(v) {
      ctx.pipe = v as ProbeContext['pipe']
    },
    get audio() {
      return ctx.audio ?? null
    },
    set audio(v) {
      ctx.audio = v
    },
    get game() {
      return ctx.game ?? null
    },
    set game(v) {
      ctx.game = v
    },
    counters: {},
    ready: false,
    ctx,
  }
  g.__wfe = probe
  if (typeof performance !== 'undefined' && typeof performance.mark === 'function') performance.mark('wfe:probe')
  return probe
}

/** Mark the game as interactive (no-op outside test builds). */
export function probeReady(): void {
  if (!TEST) return
  const g = globalThis as unknown as { __wfe?: WfeProbe }
  if (g.__wfe) g.__wfe.ready = true
  if (typeof performance !== 'undefined' && typeof performance.mark === 'function') performance.mark('wfe:ready')
}

export { quickPerf, sampleFrames, formatPerf } from './perf'
export type { PerfScenario, PerfBudget, PerfOptions, PerfSample, PerfIssue, PerfReport } from './perf'
