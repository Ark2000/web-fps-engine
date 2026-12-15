import test from 'node:test'
import assert from 'node:assert/strict'
import { quickPerf, formatPerf } from '../dist/qa/probe.js'

// Fake clock: each animation frame advances time by `cost()` ms.
function fakeFrames() {
  let now = 0
  const clock = { cost: () => 1000 / 60 }
  globalThis.performance = { now: () => now }
  globalThis.requestAnimationFrame = (cb) => {
    now += clock.cost()
    queueMicrotask(() => cb(now))
    return 0
  }
  return clock
}

test('quickPerf finishes in about the requested time and reports a healthy scene as clean', async () => {
  fakeFrames()
  const renderer = { info: { render: { drawCalls: 12, triangles: 900 }, memory: { geometries: 5, textures: 2 } } }
  const r = await quickPerf(
    [
      { name: 'a', apply() {} },
      { name: 'b', apply() {} },
    ],
    { sampleMs: 1000, renderer },
  )
  assert.equal(r.samples.length, 3, 'two scenarios plus a revisit')
  assert.deepEqual(r.issues, [])
  assert.ok(r.totalMs < 3000, 'took ' + r.totalMs)
  assert.equal(r.samples[0].fps, 60)
  assert.equal(r.samples[0].draws, 12)
  assert.match(formatPerf(r), /No issues/)
})

test('quickPerf flags slow frames, jank, switch stalls and resource growth', async () => {
  const clock = fakeFrames()
  const memory = { geometries: 5, textures: 2 }
  let mode = 'fast'
  let frameNo = 0
  clock.cost = () => {
    frameNo++
    if (mode === 'stall') {
      mode = 'fast'
      return 900
    }
    if (mode === 'slow') return 40
    if (mode === 'jank') return frameNo % 5 === 0 ? 50 : 1000 / 60
    return 1000 / 60
  }
  const r = await quickPerf(
    [
      { name: 'base', apply: () => void (memory.geometries += 3) },
      { name: 'heavy', apply: () => void (mode = 'slow') },
      { name: 'stutter', apply: () => void (mode = 'jank') },
      { name: 'compile', apply: () => void (mode = 'stall') },
    ],
    { sampleMs: 500, renderer: { info: { memory } } },
  )
  const kinds = r.issues.map((i) => i.scenario + ':' + i.kind)
  assert.ok(kinds.includes('heavy:slow'), kinds.join())
  assert.ok(kinds.includes('stutter:jank'), kinds.join())
  assert.ok(kinds.includes('compile:stall'), kinds.join())
  assert.ok(kinds.includes('base:leak'), kinds.join())
  assert.ok(!kinds.includes('base:slow'), kinds.join())
})
