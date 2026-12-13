import assert from 'node:assert/strict'
import test from 'node:test'
import { regression } from '../example/mall/regression.mjs'

function sample(engine, fps, p99, over50 = 0) {
  const summary = { fps, p99, over50: 3 * over50, frames: 480 * fps, missed: 0, gpu: null }
  return {
    schema: 1,
    reference: 'Mall Benchmark v1.0',
    groups: [
      {
        machine: 'test',
        profile: 'nativeReference',
        tier: 'high',
        cache: 'warm',
        workload: 'frozen',
        engine,
        build: engine.repeat(64),
        backend: 'd3d12',
        adapter: { vendor: 'vendor' },
        eligible: true,
        complete: true,
        settings: { durationSeconds: 160, vsync: false, frameCap: null, overlay: false, width: 1920, height: 1080 },
        runs: [1, 2, 3].map((iteration) => ({ iteration, fps, p99, over50, reasons: [] })),
        summary,
        phases: Array.from({ length: 8 }, (_, i) => ({ ...summary, id: 'B0' + (i + 1) })),
      },
    ],
  }
}

test('An engine change keeps workload, machine, quality and cache constant', () => {
  const old = sample('a', 120, 10),
    now = sample('b', 114, 11, 1)
  const result = regression(old, now, { 'max-fps-drop': 5, 'max-p99-rise': 10 })
  assert.ok(result.passed)
  assert.equal(result.groups[0].phases[7].fpsPercent, -5)
  assert.equal(result.groups[0].change.gpuMs, null)
  assert.equal(result.groups[0].change.p99Ms, 1)
  const gate = regression(old, now, { 'max-fps-drop': 4.9, 'max-p99-rise': 9.9, 'max-warm-hitches': 0 })
  assert.equal(gate.passed, false)
  assert.deepEqual(gate.groups[0].failures, ['fps', 'p99', 'warmHitches'])
})

test('The regression comparison refuses unpaired, incomplete or mixed data', () => {
  const old = sample('a', 120, 10)
  for (const diff of [
    { workload: 'other' },
    { build: '__BUILD_HASH__' },
    { cache: 'cold' },
    { machine: 'other' },
    { complete: false },
    { adapter: { vendor: 'other' } },
    { settings: { ...old.groups[0].settings, width: 1280 } },
    { runs: old.groups[0].runs.slice(0, 2) },
  ]) {
    const now = sample('b', 125, 9)
    Object.assign(now.groups[0], diff)
    assert.throws(() => regression(old, now))
  }
  assert.throws(() => regression(old, old, { 'max-p99-rise': -1 }))
  assert.throws(() => regression(old, { ...old, groups: old.groups.concat(old.groups) }))
})

test('Regressions keep all selected groups and verify the individual repetitions', () => {
  const baseline = sample('a', 120, 10)
  const candidate = sample('b', 125, 9)
  baseline.groups.push({ ...baseline.groups[0], cache: 'cold' })
  assert.throws(() => regression(baseline, candidate), /Missing candidate/)
  assert.ok(regression(baseline, candidate, { cache: 'warm' }).passed)
  candidate.groups[0].runs[0].over50 = 2
  assert.throws(() => regression(baseline, candidate, { cache: 'warm' }), /complete/)
  candidate.groups[0].summary.over50 = 2
  assert.equal(regression(baseline, candidate, { cache: 'warm', 'max-warm-hitches': 1 }).passed, false)
  candidate.groups[0].summary.fps = 200
  assert.throws(() => regression(baseline, candidate, { cache: 'warm' }), /complete/)
})

test('The warm hitch rule ignores cold starts and rates use unrounded deltas', () => {
  const baseline = sample('a', 500, 10)
  const candidate = sample('b', 474.999, 9, 1)
  for (const report of [candidate, baseline]) report.groups[0].cache = 'cold'
  const {
    groups: [row],
  } = regression(baseline, candidate, { 'max-fps-drop': 5, 'max-warm-hitches': 0 })
  assert.equal(row.change.fpsPercent, -5)
  assert.deepEqual(row.failures, ['fps'])
})
