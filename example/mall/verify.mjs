import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual as same, parseArgs } from 'node:util'

// Recheck captured files without a GPU or installed npm dependencies. Performance failures
// are valid measurements. A missing phase or a change to the input invalidates the series.
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const near = (a, b, epsilon = 0.001) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < epsilon
const ordered = (t) => t && t.p50 <= t.p95 && t.p95 <= t.p99 && t.p99 <= t.p999 && t.p999 <= t.max
const offset = (r) => [r.platform.machine, r.profile, r.cache, r.iteration].join('/')
const group = (r) => [r.platform.machine, r.profile].join('/')

export function checkCapture(scene, r) {
  const issues = []
  const check = (ok, id) => {
    if (!ok) issues.push(id)
  }
  const def = scene.profiles[r.profile]
  if (!def) return ['profile']
  const q = scene.targets[def.tier]
  const { settings: s, platform: p, summary: a, phases, memory: m, acceptance: flags } = r
  check(
    r.schema === 1 &&
      scene.locked &&
      r.locked &&
      r.reference === scene.reference &&
      r.engine === scene.engine &&
      r.revision === scene.revision &&
      r.workload === scene.workload &&
      r.seed === scene.seed &&
      typeof r.build === 'string' &&
      /^[0-9a-f]{64}$/.test(r.build),
    'identity',
  )
  check(['cold', 'warm'].includes(r.cache) && Number.isInteger(r.iteration) && r.iteration >= 1, 'cache or iteration')
  check(p.machine && p.runtime === def.runtime && p.mode === 'throughput' && p.adapter.fallback === false, 'host')
  check(s.vsync === false && s.frameCap === null && s.overlay === false && s.maxFramesInFlight === 2, 'pacing')
  check(s.durationSeconds === 160 && s.routeSeconds === 160 && a.elapsedMs >= 159999, 'duration')
  check(
    s.width === def.width &&
      s.height === def.height &&
      s.output === 'rgba8unorm' &&
      s.occlusion &&
      s.shadowSize === q.shadows &&
      s.reflectionSteps === q.reflectionSteps &&
      s.lodPixels === q.lod &&
      s.pageLimit === q.residency,
    'quality',
  )
  check(r.tier === def.tier && same(r.inventory, scene.inventory[def.tier]), 'inventory')
  check(flags.eligible && !flags.reasons.length && same(flags.targets, def), 'eligibility')
  check(
    flags.fps === a.fps >= def.fps &&
      flags.p99 === a.metrics.frameMs.p99 <= def.p99 &&
      flags.warmHitches === (r.cache === 'warm' ? a.over50ms === 0 : null) &&
      near(flags.score, 100 * Math.min(a.fps / def.fps, def.p99 / a.metrics.frameMs.p99)),
    'score',
  )
  check(
    a.metrics.activeBodies.max === q.bodies &&
      phases.B07?.metrics.activeBodies.max === q.bodies &&
      phases.B07?.metrics.contacts.max > 0,
    'physics',
  )
  check(
    a.metrics.audioVoices.max > 0 &&
      r.audio.cues === 6 &&
      r.audio.rms > 0 &&
      r.audio.peak <= 1 &&
      r.audio.frames === r.audio.sampleRate * s.durationSeconds &&
      r.audio.channels === 2,
    'audio',
  )
  check(a.metrics.missingInstances.max === 0 && a.metrics.pagesIn.max > 0 && a.metrics.evictions.max > 0, 'streaming')
  check(
    m.trackedGpuBytes === m.textureBytes + m.bufferBytes &&
      m.offscreenTargetBytes === s.width * s.height * 4 &&
      m.samples.length > 0,
    'memory',
  )
  check(m.physicalGpuBytes !== null || r.unavailable.physicalGpuBytes, 'physical memory status')
  for (const [key, value] of [
    ['processBytes', a.metrics.processBytes],
    ['heapBytes', a.metrics.heapBytes],
    ['gc', r.gc],
    ['gpu', a.metrics.gpuMs],
  ]) {
    check(value != null || r.unavailable[key], key + ' availability')
  }
  function checkInterval(x, label) {
    const z = x.metrics,
      t = z.frameMs
    check(
      x.frames > 0 &&
        t.samples === x.frames &&
        near((x.frames * 1000) / x.elapsedMs, x.fps) &&
        near(t.mean * x.frames, x.elapsedMs, 0.001 + x.frames * 0.000051),
      label + ' pacing',
    )
    check(
      t.mean > 0 && ordered(t) && x.over50ms >= 0 && x.over50ms <= x.frames && (t.max >= 50 || x.over50ms === 0),
      label + ' frame times',
    )
    if ('readbackWaitMs' in z) {
      const wait = z.readbackWaitMs
      check(
        ordered(wait) && wait.samples === x.frames && wait.p50 >= 0 && wait.mean >= 0 &&
          wait.mean <= t.mean + 0.0001 && wait.max <= t.max + 0.0001,
        label + ' readback wait',
      )
    }
    check(
      near(z.candidates.mean, z.visible.mean + z.culled.mean) && z.visible.mean > 0 && z.missingInstances.max === 0,
      label + ' visibility',
    )
    check(
      z.nonEmptyDraws.mean <= z.draws.mean && z.shadowTriangles.mean <= z.triangles.mean && z.triangles.mean > 0,
      label + ' geometry',
    )
    if (z.gpuMs)
      check(p.adapter.timestamps && x.gpuPassMs?.opaque && x.gpuPassMs?.post && z.gpuMs.max > 0, label + ' timestamps')
    if (z.earlyDepthTriangles) {
      const depth = z.earlyDepthTriangles
      check(
        depth.mean >= 0 && depth.mean + z.shadowTriangles.mean <= z.triangles.mean + 0.001,
        label + ' depth accounting',
      )
      if (depth.max > 0 && z.gpuMs) check(x.gpuPassMs?.earlyDepth, label + ' depth timestamp')
    }
  }
  checkInterval(a, 'all')
  let first = 0,
    total = 0,
    hitches = 0
  for (const [id, label] of scene.phases) {
    const x = phases[id]
    if (!x) {
      issues.push(id + ' missing')
      continue
    }
    check(x.firstFrame === first && x.label === label, id + ' order')
    checkInterval(x, id)
    first += x.frames
    total += x.elapsedMs
    hitches += x.over50ms
  }
  check(first === a.frames && hitches === a.over50ms && near(total, a.elapsedMs), 'phase totals')
  return issues
}

export function checkSeries(captures, profiles, minimum = 3) {
  if (!Number.isSafeInteger(minimum) || minimum < 3) throw new RangeError('Expected at least three repetitions')
  const errors = [],
    builds = new Map(),
    sets = new Map(),
    machines = new Set()
  if (!captures.length) return ['No captures']
  for (const r of captures) {
    const key = group(r),
      host = r.platform
    machines.add(host.machine)
    const runs = sets.get(key) ?? new Map()
    if (runs.has(offset(r))) errors.push('Duplicate ' + offset(r))
    const prev = runs.values().next().value
    if (prev && (!same(prev.settings, r.settings) || !same(prev.platform, host)))
      errors.push('Platform or settings changed for ' + key)
    if (builds.has(host.runtime) && r.build !== builds.get(host.runtime))
      errors.push('Build changed for ' + host.runtime)
    builds.set(host.runtime, r.build)
    runs.set(offset(r), r)
    sets.set(key, runs)
  }
  if (profiles)
    for (const m of machines)
      for (const p of profiles) if (!sets.has(m + '/' + p)) errors.push('Missing ' + m + '/' + p)
  for (const [key, runs] of sets) {
    // Check contiguous pairs without trusting unbounded iteration numbers from input files.
    const iterations = [...new Set(Array.from(runs.values(), (r) => r.iteration))].sort((a, b) => a - b)
    if (
      iterations.length < minimum ||
      iterations.some((n, i) => n !== i + 1 || !runs.has(key + '/warm/' + n) || !runs.has(key + '/cold/' + n))
    )
      errors.push('Unbalanced or incomplete ' + key)
  }
  return [...new Set(errors)]
}

function csvCell(v) {
  if (v == null) return ''
  if (typeof v !== 'string') return String(v)
  const safe = /^\s*[=+@-]/.test(v) ? "'" + v : v
  return '"' + safe.replaceAll('"', '""') + '"'
}
export function rows(r) {
  return [['ALL', r.summary], ...Object.entries(r.phases)].map(([phase, a]) => {
    const z = a.metrics
    const base = {
      machine: r.platform.machine,
      runtime: r.platform.runtime,
      backend: r.platform.backend,
      vendor: r.platform.adapter.vendor,
      profile: r.profile,
      cache: r.cache,
      iteration: r.iteration,
      width: r.settings.width,
      height: r.settings.height,
      phase,
      frames: a.frames,
      elapsedMs: a.elapsedMs,
      fps: a.fps,
      medianMs: z.frameMs.p50,
      p95Ms: z.frameMs.p95,
      p99Ms: z.frameMs.p99,
      p999Ms: z.frameMs.p999,
      maxMs: z.frameMs.max,
      over50ms: a.over50ms,
      trackedGpuBytes: r.memory.trackedGpuBytes,
      peakProcessBytes: z.processBytes?.max,
      peakActiveBodies: z.activeBodies.max,
      peakContacts: z.contacts.max,
      peakVisible: z.visible.max,
      peakTriangles: z.triangles.max,
    }
    for (const [key, timing] of Object.entries(z)) base['mean.' + key] = timing?.mean
    for (const [key, timing] of Object.entries(a.gpuPassMs ?? {})) {
      base['gpuPassMs.' + key] = timing.mean
      base['gpuPassSamples.' + key] = timing.samples
    }
    return { ...base, revision: r.revision, workload: r.workload, engine: r.engine, build: r.build }
  })
}
export function csv(data) {
  const keys = [...new Set(data.flatMap(Object.keys))]
  return (
    '\uFEFF' + [keys.join(','), ...data.map((r) => keys.map((key) => csvCell(r[key])).join(','))].join('\r\n') + '\r\n'
  )
}

function main() {
  const {
    values,
    positionals: [manifest, ...directories],
  } = parseArgs({
    allowPositionals: true,
    options: { profiles: { type: 'string' }, out: { type: 'string' }, minimum: { type: 'string' } },
  })
  if (!directories.length)
    throw new Error('Usage: node verify.mjs scene.json <host-directory>... [--out destination] [--profiles a,b]')
  const scene = JSON.parse(fs.readFileSync(manifest, 'utf8'))
  const profiles = values.profiles?.split(',')
  const captures = [],
    records = []
  for (const dir of directories) {
    for (const file of fs
      .readdirSync(dir)
      .sort()
      .filter((f) => /-(cold|warm)-\d+\.json$/.test(f))) {
      const bytes = fs.readFileSync(path.join(dir, file))
      const r = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
      const issues = checkCapture(scene, r)
      if (file !== r.profile + '-' + r.cache + '-' + r.iteration + '.json') issues.push('filename')
      captures.push(r)
      records.push({
        file: path.basename(dir) + '/' + file,
        id: offset(r),
        sha256: digest(bytes),
        bytes: bytes.length,
        frames: r.summary.frames,
        ms: r.summary.elapsedMs,
        issues,
      })
    }
  }
  const errors = checkSeries(captures, profiles, Number(values.minimum ?? 3))
  const summary = {
    reference: scene.reference,
    revision: scene.revision,
    engine: scene.engine,
    workload: scene.workload,
    total: records.length,
    clean: records.filter((r) => !r.issues.length).length,
    elapsedSeconds: records.reduce((s, r) => s + r.ms, 0) / 1000,
    frames: records.reduce((s, r) => s + r.frames, 0),
    errors,
  }
  const report = { ...summary, valid: !errors.length && summary.total === summary.clean, records }
  if (values.out) {
    fs.mkdirSync(values.out, { recursive: true })
    fs.writeFileSync(path.join(values.out, 'verification.json'), JSON.stringify(report, null, 2) + '\n')
    if (report.valid) fs.writeFileSync(path.join(values.out, 'captures.csv'), csv(captures.flatMap(rows)))
  }
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  if (!report.valid) process.exitCode = 1
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    main()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
