import { parseArgs } from 'node:util'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { bundle, json, out } from './build.mjs'
import { nativeSession } from './native/platform.mjs'

// GC at lap boundaries can introduce visible stalls. Keep this diagnostic out of throughput
// scores and preserve the unmodified continuous run for the normal memory and pacing report.
const { values } = parseArgs({
  options: {
    profile: { type: 'string' },
    backend: { type: 'string' },
    'expect-gpu': { type: 'string' },
    out: { type: 'string' },
    smoke: { type: 'string' },
  },
})
if (!global.gc) throw new Error('Run node --expose-gc retention.mjs')
const profile = values.profile ?? 'nativeStandard'
const { api, hash, workerSource, fingerprint, engine, locked, revision } = await bundle()
if (!locked || api.THRESHOLDS[profile]?.runtime !== 'native') throw new Error('Expected a locked native profile')
const duration = Number(values.smoke ?? api.SOAK_SECONDS)
if (!(duration > 0 && duration <= api.SOAK_SECONDS)) throw new Error('Use --smoke for a diagnostic up to 1200 seconds')
const schedule = []
for (let t = 60; t < duration; t += 60) schedule.push({ time: t, lap: false })
for (let t = api.DURATION; t < duration; t += api.DURATION) schedule.push({ time: t, lap: true })
schedule.sort((a, b) => a.time - b.time)
schedule.push({ time: duration, lap: false }, { time: duration, lap: true })
const ctx = await nativeSession(
  api,
  { profile, backend: values.backend, expectGpu: values['expect-gpu'] },
  workerSource,
)
const samples = []
const base = performance.now()
let cursor = 0
try {
  const host = {
    ...ctx.host,
    memory: () => {
      const event = schedule[cursor++]
      const delta = (performance.now() - base) * 0.001
      if (!event || Math.abs(event.time - delta) > 10)
        throw new Error('Memory sampling no longer matches the lap schedule')
      if (!event.lap) return ctx.host.memory()
      const before = process.memoryUsage()
      const start = performance.now()
      global.gc()
      global.gc()
      const after = process.memoryUsage()
      const sample = {
        lap: samples.length + 1,
        seconds: event.time,
        full: event.time % api.DURATION === 0,
        before,
        after,
        gcMs: performance.now() - start,
        priorGcEvents: ctx.host.gc(base, start).length,
      }
      samples.push(sample)
      console.error(
        'Lap',
        sample.lap,
        'at',
        sample.seconds,
        's   heap MiB before/after',
        (before.heapUsed / 1048576).toFixed(2),
        (after.heapUsed / 1048576).toFixed(2),
      )
      return { processBytes: after.rss, heapBytes: after.heapUsed }
    },
  }
  const result = await api.thermal(host, ctx.renderer, ctx.mall, {
    profile,
    build: hash,
    fingerprint,
    engine,
    locked,
    revision,
    duration,
    iteration: 1,
    smoke: values.smoke !== undefined,
    cache: 'cold',
    startupMs: null,
  })
  if (
    cursor !== schedule.length ||
    samples.length !== result.laps.length ||
    result.laps.some((l, i) => l.complete !== samples[i].full || l.missingInstances !== 0)
  )
    throw new Error('Incomplete memory run')
  const complete = samples.filter((s) => s.full)
  const metrics = Object.fromEntries(
    ['heapUsed', 'rss', 'external', 'arrayBuffers'].map((k) => [k, api.retention(complete.map((s) => s.after[k]))]),
  )
  const report = {
    schema: 1,
    kind: 'retained-memory-diagnostic',
    reference: api.VERSION,
    profile,
    build: hash,
    engine,
    workload: fingerprint,
    locked,
    revision,
    machine: host.machine,
    device: host.device,
    backend: host.backend,
    seconds: duration,
    elapsedMs: result.elapsedMs,
    complete20Minutes: result.complete20Minutes,
    performanceScore: null,
    method:
      'Same 60 Hz simulation and real-time route. Two synchronous V8 collections before each lap-end reading. Compare complete laps two and seven for the 20-minute diagnostic. RSS includes native allocations. The diagnostic alters pacing.',
    metrics,
    samples,
  }
  const dest = path.resolve(
    values.out ?? path.join(out, 'diagnostics'),
    profile + (values.smoke ? '-short' : '') + '-retention.json',
  )
  json(dest, report)
  console.log(dest, JSON.stringify(metrics))
} finally {
  ctx.dispose()
}
