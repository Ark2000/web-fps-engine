import fs from 'node:fs'
import path from 'node:path'
import { base, json, save, out } from './build.mjs'

const digits = (n) => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null)
export function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  const middle = sorted.length >> 1
  if (!sorted.length) return null
  return digits(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2)
}
function collect(input) {
  if (fs.statSync(input).isDirectory()) {
    return fs
      .readdirSync(input)
      .filter((f) => /-(cold|warm)-\d+\.json$/.test(f))
      .sort()
      .map((f) => path.join(input, f))
  }
  return [input]
}
function summarize(rows) {
  const value = (fn) => median(rows.map(fn))
  const metric = (name, field = 'mean') => value((r) => r.metrics[name]?.[field])
  return {
    fps: value((r) => r.fps),
    p50: metric('frameMs', 'p50'),
    p95: metric('frameMs', 'p95'),
    p99: metric('frameMs', 'p99'),
    p999: metric('frameMs', 'p999'),
    worst: Math.max(...rows.map((r) => r.metrics.frameMs.max)),
    frames: rows.reduce((n, r) => n + r.frames, 0),
    over50: rows.reduce((n, r) => n + r.over50ms, 0),
    main: metric('mainMs'),
    readbackWait: metric('readbackWaitMs'),
    readbackWaitP99: metric('readbackWaitMs', 'p99'),
    simulation: metric('simulationMs'),
    prep: metric('preparationMs'),
    visibility: metric('visibilityMs'),
    physics: metric('physicsMs'),
    audio: metric('audioMs'),
    gpu: metric('gpuMs'),
    passes: metric('passes'),
    candidates: metric('candidates'),
    visible: metric('visible'),
    triangles: metric('triangles'),
    earlyDepthTriangles: metric('earlyDepthTriangles'),
    draws: metric('draws'),
    peakBodies: Math.max(...rows.map((r) => r.metrics.activeBodies.max)),
    missed: Math.max(...rows.map((r) => r.metrics.missingInstances.max)),
    gpuPasses: Object.fromEntries(
      Object.keys(rows[0].gpuPassMs ?? {}).map((key) => [key, value((r) => r.gpuPassMs?.[key]?.mean)]),
    ),
  }
}

/** Aggregate each percentile across independent runs. A long fast run cannot outweigh a slow one. */
export function aggregate(api, files) {
  const grouped = new Map()
  for (const file of files) {
    const r = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (r.schema !== 1 || !r.acceptance || r.reference !== api.VERSION) throw new Error('Unsupported report ' + file)
    const key = JSON.stringify([
      r.platform.machine,
      r.platform.backend,
      r.platform.adapter.vendor,
      r.platform.adapter.device,
      r.profile,
      r.cache,
      r.workload,
      r.engine,
      r.build,
      r.settings,
      r.acceptance.eligible,
    ])
    const group = grouped.get(key) ?? []
    if (group.some((e) => e.r.iteration === r.iteration)) throw new Error('Duplicate iteration in ' + file)
    group.push({ file: path.basename(file), r })
    grouped.set(key, group)
  }
  const groups = []
  const pairs = []
  for (const entries of grouped.values()) {
    const reports = entries.map((e) => e.r).sort((a, b) => a.iteration - b.iteration)
    const r = reports[0]
    const complete = reports.length >= 3 && reports.every((run) => run.acceptance.eligible)
    const group = {
      machine: r.platform.machine,
      profile: r.profile,
      tier: r.tier,
      backend: r.platform.backend,
      adapter: r.platform.adapter,
      runtime: r.platform.runtime,
      profileTarget: r.acceptance.targets,
      cache: r.cache,
      build: r.build,
      engine: r.engine,
      workload: r.workload,
      revision: r.revision,
      inventory: r.inventory,
      settings: r.settings,
      complete,
      eligible: r.acceptance.eligible,
      trackedMiB: digits(r.memory.trackedGpuBytes / 1048576),
      rssPeakMiB: digits(Math.max(...reports.map((e) => e.summary.metrics.processBytes?.max ?? -Infinity)) / 1048576),
      score: complete ? median(reports.map((a) => a.acceptance.score)) : null,
      allFpsPass: complete ? reports.every((a) => a.acceptance.fps) : null,
      allP99Pass: complete ? reports.every((a) => a.acceptance.p99) : null,
      summary: summarize(reports.map((a) => a.summary)),
      runs: entries.map(({ file, r }) => ({
        file,
        iteration: r.iteration,
        fps: r.summary.fps,
        p99: r.summary.metrics.frameMs.p99,
        p999: r.summary.metrics.frameMs.p999,
        over50: r.summary.over50ms,
        score: r.acceptance.score,
        reasons: r.acceptance.reasons,
      })),
      phases: api.PHASES.map(([id, label]) => {
        const rows = reports.map((a) => a.phases[id])
        return rows.every(Boolean) ? { id, label, ...summarize(rows) } : null
      }),
    }
    groups.push(group)
    if (!complete || group.runtime !== 'native') continue
    for (const others of grouped.values()) {
      if (others.length < 3 || others[0].r.platform.runtime !== 'web') continue
      const matches = []
      for (const n of reports) {
        const w = others.find((e) => e.r.iteration === n.iteration)?.r
        if (!w) continue
        try {
          matches.push(api.pairReports(n, w))
        } catch {
          continue
        }
      }
      if (matches.length >= 3)
        pairs.push({
          machine: r.platform.machine,
          cache: r.cache,
          native: r.profile,
          web: others[0].r.profile,
          pairs: matches.length,
          width: r.settings.width,
          height: r.settings.height,
          nativeFps: median(matches.map((v) => v.nativeFps)),
          webFps: median(matches.map((v) => v.webFps)),
          nativeP99Ms: median(matches.map((v) => v.nativeP99Ms)),
          webP99Ms: median(matches.map((v) => v.webP99Ms)),
          webToNativeFpsPercent: median(matches.map((v) => v.webToNativeFpsPercent)),
          p99DeltaMs: median(matches.map((v) => v.p99DeltaMs)),
          workload: r.workload,
          engine: r.engine,
        })
    }
  }
  if (!groups.length) throw new Error('Expected at least one report')
  return {
    schema: 1,
    reference: api.VERSION,
    method:
      'Run medians by machine, profile, cache and exact build. Frame and hitch counts are totals. Worst is the maximum frame time.',
    groups,
    pairs,
  }
}

export function report(api, paths, values) {
  const dir = path.resolve(values.out ?? path.join(out, 'reports'))
  const files = (paths.length ? paths : [dir]).flatMap(collect)
  const data = aggregate(api, files)
  const contents = fs.readFileSync(path.join(base, 'report.html'), 'utf8')
  const body = JSON.stringify(data).replaceAll('<', '\\u003c')
  save(
    path.join(dir, 'Mall-Report.html'),
    contents.replace('/*REPORT*/', () => body),
  )
  json(path.join(dir, 'Mall-Report.json'), data)
  console.log(
    JSON.stringify({
      directory: dir,
      groups: data.groups.map((g) => [
        g.machine,
        g.profile,
        g.cache,
        g.runs.length,
        g.complete,
        g.summary.fps,
        g.summary.p99,
        g.summary.over50,
        g.score,
      ]),
      pairs: data.pairs,
    }),
  )
}
