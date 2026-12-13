import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'

// Standalone and dependency-free so archived results can be compared without installing a graphics backend.
const round = (n) => Math.round(n * 1000) / 1000
const relative = (a, b) => (a > 0 && Number.isFinite(b) ? round(100 * (b / a - 1)) : null)
const delta = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? round(b - a) : null)
const key = (g) => [g.machine, g.profile, g.cache].join('/')
function runMedian(runs, metric) {
  const values = runs.map((r) => r[metric]).sort((a, b) => a - b)
  const i = values.length >> 1
  return round(values.length % 2 ? values[i] : (values[i - 1] + values[i]) * 0.5)
}

function readReport(file) {
  const input = fs.statSync(file).isDirectory() ? path.join(file, 'Mall-Report.json') : file
  return JSON.parse(fs.readFileSync(input, 'utf8'))
}

function select(report, filter) {
  if (report?.schema !== 1 || !Array.isArray(report.groups)) throw new Error('Expected a Mall-Report.json summary')
  const result = new Map()
  for (const g of report.groups) {
    if (['machine', 'profile', 'cache'].some((id) => filter[id] && filter[id] !== g[id])) continue
    const id = key(g)
    if (result.has(id)) throw new Error('Ambiguous results for ' + id + '. Supply a single build per side.')
    if (
      !g.eligible ||
      !g.complete ||
      !['warm', 'cold'].includes(g.cache) ||
      !g.machine ||
      !g.profile ||
      g.runs.length < 3 ||
      new Set(g.runs.map((r) => r.iteration)).size !== g.runs.length ||
      g.runs.some(
        (r) =>
          !Number.isInteger(r.iteration) ||
          r.iteration < 1 ||
          r.reasons?.length ||
          !Number.isFinite(r.fps) ||
          !Number.isFinite(r.p99) ||
          !(r.fps > 0 && r.p99 > 0) ||
          !Number.isSafeInteger(r.over50) ||
          r.over50 < 0,
      ) ||
      g.summary.fps !== runMedian(g.runs, 'fps') ||
      g.summary.p99 !== runMedian(g.runs, 'p99') ||
      g.summary.over50 !== g.runs.reduce((n, r) => n + r.over50, 0) ||
      g.settings.durationSeconds !== 160 ||
      g.settings.vsync !== false ||
      g.settings.frameCap !== null ||
      g.settings.overlay !== false ||
      !g.workload ||
      !g.engine ||
      typeof g.build !== 'string' ||
      !/^[0-9a-f]{64}$/.test(g.build) ||
      g.phases.length !== 8 ||
      g.phases.some((p, i) => p?.id !== 'B0' + (i + 1) || !p.frames || p.missed !== 0)
    ) {
      throw new Error('Expected complete, scored repetitions for ' + id)
    }
    result.set(id, g)
  }
  if (!result.size) throw new Error('No matching groups')
  return result
}

function compareMetrics(a, b) {
  return {
    fpsPercent: relative(a.fps, b.fps),
    p99Percent: relative(a.p99, b.p99),
    p99Ms: delta(a.p99, b.p99),
    p999Ms: delta(a.p999, b.p999),
    mainMs: delta(a.main, b.main),
    simulationMs: delta(a.simulation, b.simulation),
    preparationMs: delta(a.prep, b.prep),
    visibilityMs: delta(a.visibility, b.visibility),
    gpuMs: delta(a.gpu, b.gpu),
    draws: delta(a.draws, b.draws),
    triangles: delta(a.triangles, b.triangles),
    visible: delta(a.visible, b.visible),
  }
}

export function regression(baseline, candidate, options = {}) {
  if (!baseline.reference || baseline.reference !== candidate.reference) throw new Error('Different benchmark versions')
  const previous = select(baseline, options),
    current = select(candidate, options)
  for (const id of previous.keys()) if (!current.has(id)) throw new Error('Missing candidate for ' + id)
  const checks = ['max-fps-drop', 'max-p99-rise', 'max-warm-hitches']
  const limits = {}
  for (const id of checks) {
    if (options[id] === undefined) continue
    const n = Number(options[id])
    if (!String(options[id]).trim() || !Number.isFinite(n) || n < 0) throw new Error('Invalid --' + id)
    limits[id] = n
  }
  const groups = []
  for (const [id, b] of current) {
    const a = previous.get(id)
    if (!a) throw new Error('Missing baseline for ' + id)
    for (const k of ['workload', 'runtime', 'backend', 'tier', 'inventory', 'settings', 'profileTarget']) {
      if (!isDeepStrictEqual(a[k], b[k])) throw new Error('Changed ' + k + ' for ' + id)
    }
    for (const k of ['vendor', 'device', 'architecture', 'description', 'timestamps']) {
      if (a.adapter[k] !== b.adapter[k]) throw new Error('Changed GPU ' + k + ' for ' + id)
    }
    const change = compareMetrics(a.summary, b.summary)
    const failures = []
    // Use the measured medians for gates. Round only the deltas displayed in the report.
    if ('max-fps-drop' in limits && b.summary.fps * 100 < a.summary.fps * (100 - limits['max-fps-drop']))
      failures.push('fps')
    if ('max-p99-rise' in limits && b.summary.p99 * 100 > a.summary.p99 * (100 + limits['max-p99-rise']))
      failures.push('p99')
    if ('max-warm-hitches' in limits && b.cache === 'warm' && b.runs.some((r) => r.over50 > limits['max-warm-hitches']))
      failures.push('warmHitches')
    const identity = (g) => ({
      revision: g.revision,
      engine: g.engine,
      build: g.build,
      runs: g.runs.length,
      fps: g.summary.fps,
      p99: g.summary.p99,
      over50PerRun: round(g.summary.over50 / g.runs.length),
    })
    groups.push({
      id,
      baseline: identity(a),
      candidate: identity(b),
      workload: b.workload,
      change,
      failures,
      phases: b.phases.map((p, i) => ({ id: p.id, ...compareMetrics(a.phases[i], p) })),
    })
  }
  return {
    schema: 1,
    reference: candidate.reference,
    limits,
    passed: groups.every((g) => g.failures.length === 0),
    groups,
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const keys = ['profile', 'machine', 'cache', 'max-fps-drop', 'max-p99-rise', 'max-warm-hitches', 'out']
    const args = parseArgs({
      allowPositionals: true,
      options: Object.fromEntries(keys.map((name) => [name, { type: 'string' }])),
    })
    if (args.positionals.length !== 2)
      throw new Error(
        'Usage: node regression.mjs baseline candidate [--profile name] [--cache warm] [--max-fps-drop percent] [--max-p99-rise percent] [--max-warm-hitches count]',
      )
    const [baseline, candidate] = args.positionals.map(readReport)
    const result = regression(baseline, candidate, args.values)
    const output = JSON.stringify(result, null, 2) + '\n'
    if (args.values.out) fs.writeFileSync(args.values.out, output)
    else process.stdout.write(output)
    if (!result.passed) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
