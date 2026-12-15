/**
 * Quick performance check: a few seconds of real frames per scenario instead of a minute-long benchmark.
 *
 * Runs in the page. Each scenario is applied, the first frames after the change are timed (a long first
 * frame means shader/pipeline compilation or resource upload), then frame intervals are sampled for a
 * short window. At the end the first scenario is revisited so resource counts can be compared (growth
 * without a scene change suggests a leak). The result lists numbers per scenario plus plain issues.
 *
 * Short windows are enough to expose the problems that matter during iteration: missed frame budget,
 * jank, switch stalls and leaks. Use a long benchmark only to compare two versions within a few percent.
 */

export interface PerfScenario {
  name: string
  /** Switch the game into this scenario. May return a promise. */
  apply: () => unknown
}

export interface PerfBudget {
  /** Target frame time in ms. Default 1000/60. */
  frameMs?: number
  /** A first frame after a switch longer than this is reported as a stall. Default 250. */
  stallMs?: number
  /** Share of frames over twice the budget that counts as jank. Default 0.05. */
  jankRatio?: number
}

export interface PerfOptions {
  /** Sample window per scenario in ms. Default 1000. */
  sampleMs?: number
  /** Extra frames skipped after the switch has settled, before sampling. Default 0. */
  settleFrames?: number
  budget?: PerfBudget
  /** three.js renderer, read for draw calls, triangles and resource counts. */
  renderer?: {
    info?: {
      render?: { drawCalls?: number; calls?: number; triangles?: number }
      memory?: { geometries?: number; textures?: number }
    }
  }
  /** Engine `Stats`; when given, CPU time per frame is read from it. */
  stats?: { snapshot(window?: number): { cpuAvg: number } }
  /** Revisit the first scenario at the end to compare resource counts. Default true. */
  revisit?: boolean
  /** Called with each finished sample, e.g. for live logging. */
  onSample?: (s: PerfSample) => void
}

export interface PerfSample {
  name: string
  /** Time from applying the scenario until frames stop freezing, in ms. */
  switchMs: number
  frames: number
  fps: number
  p50: number
  p95: number
  max: number
  /** Frames longer than twice the budget. */
  longFrames: number
  cpuMs?: number
  draws?: number
  triangles?: number
  geometries?: number
  textures?: number
}

export interface PerfIssue {
  scenario: string
  kind: 'slow' | 'jank' | 'stall' | 'leak'
  message: string
}

export interface PerfReport {
  samples: PerfSample[]
  issues: PerfIssue[]
  totalMs: number
  budget: Required<PerfBudget>
}

const frame = () => new Promise<number>((r) => requestAnimationFrame(r))
const round = (v: number, d = 2) => +v.toFixed(d)
/** A frame longer than this counts as frozen while waiting for a switch to finish. */
const FREEZE_MS = 100
/** Give up waiting for a switch after this long and sample anyway. */
const SWITCH_LIMIT_MS = 8000
/** Frames in a row under FREEZE_MS before a switch counts as finished. */
const CALM_FRAMES = 6

/** Sample frame intervals for `durationMs` of real animation frames. */
export async function sampleFrames(
  durationMs: number,
  opts: Pick<PerfOptions, 'renderer' | 'stats' | 'budget'> = {},
): Promise<Omit<PerfSample, 'name' | 'switchMs'>> {
  const budget = opts.budget?.frameMs ?? 1000 / 60
  const steps: number[] = []
  const begin = await frame()
  let prev = begin
  let t = begin
  while (t - begin < durationMs) {
    t = await frame()
    steps.push(t - prev)
    prev = t
  }
  const total = t - begin
  const sorted = steps.slice().sort((a, b) => a - b)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
  const info = opts.renderer?.info
  const out: Omit<PerfSample, 'name' | 'switchMs'> = {
    frames: steps.length,
    fps: round(total > 0 ? (steps.length * 1000) / total : 0, 1),
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    max: round(sorted[sorted.length - 1] ?? 0),
    longFrames: steps.filter((s) => s > budget * 2).length,
  }
  if (opts.stats) out.cpuMs = round(opts.stats.snapshot(steps.length).cpuAvg)
  if (info?.render) {
    out.draws = info.render.drawCalls ?? info.render.calls
    out.triangles = info.render.triangles
  }
  if (info?.memory) {
    out.geometries = info.memory.geometries
    out.textures = info.memory.textures
  }
  return out
}

async function measure(s: PerfScenario, opts: PerfOptions): Promise<PerfSample> {
  // The switch lasts until the end of the last frozen frame. Compilation often lands a few frames
  // after the first new frame is shown, so wait for CALM_FRAMES in a row under FREEZE_MS.
  const t0 = performance.now()
  await s.apply()
  await frame()
  let end = performance.now()
  let calm = 0
  while (calm < CALM_FRAMES && performance.now() - t0 < SWITCH_LIMIT_MS) {
    const before = performance.now()
    await frame()
    const now = performance.now()
    if (now - before < FREEZE_MS) calm++
    else {
      calm = 0
      end = now
    }
  }
  const switchMs = round(Math.max(0, end - t0), 1)
  for (let i = 0; i < (opts.settleFrames ?? 0); i++) await frame()
  const sample = { name: s.name, switchMs, ...(await sampleFrames(opts.sampleMs ?? 1000, opts)) }
  opts.onSample?.(sample)
  return sample
}

/** Run every scenario briefly and report numbers plus issues against the budget. */
export async function quickPerf(scenarios: PerfScenario[], opts: PerfOptions = {}): Promise<PerfReport> {
  const budget: Required<PerfBudget> = {
    frameMs: opts.budget?.frameMs ?? 1000 / 60,
    stallMs: opts.budget?.stallMs ?? 250,
    jankRatio: opts.budget?.jankRatio ?? 0.05,
  }
  const o = { ...opts, budget }
  const start = performance.now()
  const samples: PerfSample[] = []
  const issues: PerfIssue[] = []
  for (const s of scenarios) samples.push(await measure(s, o))
  for (const s of samples) {
    if (s.p50 > budget.frameMs * 1.05)
      issues.push({
        scenario: s.name,
        kind: 'slow',
        message: `median frame ${s.p50} ms is over the ${round(budget.frameMs)} ms budget (${s.fps} fps)`,
      })
    if (s.frames > 0 && s.longFrames / s.frames > budget.jankRatio)
      issues.push({
        scenario: s.name,
        kind: 'jank',
        message: `${s.longFrames} of ${s.frames} frames took over ${round(budget.frameMs * 2)} ms (worst ${s.max} ms)`,
      })
    if (s.switchMs > budget.stallMs)
      issues.push({
        scenario: s.name,
        kind: 'stall',
        message: `switching in froze the screen for ${s.switchMs} ms (likely shader or pipeline compilation)`,
      })
  }
  const first = scenarios[0]
  if ((opts.revisit ?? true) && first && scenarios.length > 1) {
    const before = samples[0]
    const again = await measure({ ...first, name: first.name + ' (again)' }, { ...o, sampleMs: 300 })
    samples.push(again)
    for (const key of ['geometries', 'textures'] as const) {
      const a = before[key]
      const b = again[key]
      if (a !== undefined && b !== undefined && b > a)
        issues.push({
          scenario: first.name,
          kind: 'leak',
          message: `${key} grew from ${a} to ${b} after returning to the same scenario`,
        })
    }
  }
  return { samples, issues, totalMs: Math.round(performance.now() - start), budget }
}

/** One line per sample and per issue, for terminals and CI logs. */
export function formatPerf(r: PerfReport): string {
  const lines = r.samples.map(
    (s) =>
      `${s.name.padEnd(18)} ${String(s.fps).padStart(6)} fps  p50 ${s.p50} ms  p95 ${s.p95} ms  max ${s.max} ms` +
      `  switch ${s.switchMs} ms` +
      (s.cpuMs !== undefined ? `  cpu ${s.cpuMs} ms` : '') +
      (s.draws !== undefined ? `  draws ${s.draws}` : ''),
  )
  lines.push(r.issues.length ? `${r.issues.length} issue(s):` : 'No issues.')
  for (const i of r.issues) lines.push(`  [${i.kind}] ${i.scenario}: ${i.message}`)
  lines.push(`Measured in ${(r.totalMs / 1000).toFixed(1)} s`)
  return lines.join('\n')
}
