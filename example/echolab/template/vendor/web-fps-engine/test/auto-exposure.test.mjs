import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three/webgpu'
import { AutoExposure, DEFAULT_TIERS, RenderPipeline, measureLuminance } from '../dist/index.js'

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, a + ' vs ' + b)
const advance = (ae, seconds, fps = 60) => {
  for (let i = 0; i < seconds * fps; i++) ae.update(1 / fps)
  return ae.snapshot()
}

test('meter uses scene-linear light, ignores masks and trims isolated highlights', () => {
  const wall = Array(100).fill(0.025)
  const r = measureLuminance([...wall, 400, 400, 0, 0, -1, Infinity, NaN])
  near(r.luminance, 0.025)
  near(r.highlights, 0.025)
  near(r.p90, 0.025)
  near(r.p99, 400, 0.001)
  near(r.peak, 400, 0.001)
  near(r.coverage, 102 / 107)
  for (const field of [[], [0, 0], [NaN, -1], [...Array(100).fill(0), 1000]]) {
    assert.equal(measureLuminance(field), null)
  }
  near(measureLuminance([0.01, 1]).luminance, 0.1)
})

test('disabled mode is manual, locking fixes the gain without changing player compensation', () => {
  const ae = new AutoExposure(false)
  ae.meter([0.002])
  assert.equal(advance(ae, 1).multiplier, 1)
  assert.equal(ae.needsSample, false)
  ae.setEnabled(true)
  ae.meter([0.002])
  const before = advance(ae, 1)
  assert.ok(before.multiplier > 1)
  ae.lock()
  ae.meter([50])
  assert.equal(advance(ae, 2).multiplier, before.multiplier)
  assert.equal(ae.needsSample, false)
  ae.lock(1)
  assert.equal(ae.multiplier, 1)
  ae.unlock()
  assert.equal(ae.needsSample, true)
  ae.meter([50])
  assert.ok(advance(ae, 1).multiplier < 1)
  ae.setEnabled(false)
  assert.equal(ae.multiplier, 1)
  assert.equal(ae.snapshot().samples, 0)
})

test('adaptation is exponential in stops, faster toward light, identical at 15 to 144 Hz', () => {
  const traces = [15, 24, 30, 60, 90, 144].map((fps) => {
    const ae = new AutoExposure({ darkHalfLife: 2, brightHalfLife: 0.25 })
    ae.meter([1e-6])
    const dim = advance(ae, 2, fps)
    ae.meter([80])
    const lit = advance(ae, 1, fps)
    near(dim.ev, 1)
    near(lit.ev, Math.log2(0.4) + (1 - Math.log2(0.4)) / 16)
    return [dim.multiplier, lit.multiplier]
  })
  for (const [dim, lit] of traces) {
    near(dim, traces[0][0])
    near(lit, traces[0][1])
  }
})

test('upper midtones limit gain without letting one emitter or low-level noise steer the image', () => {
  const ae = new AutoExposure({ key: 0.03, highlightLimit: 0.42 })
  ae.meter([0.03])
  ae.meter([0.0308])
  assert.equal(ae.snapshot().target, 1)
  const scene = [...Array(80).fill(0.01), ...Array(20).fill(4)]
  const free = new AutoExposure({ key: 0.03, highlightLimit: 100 })
  ae.meter(scene)
  free.meter(scene)
  assert.ok(ae.snapshot().target < free.snapshot().target)
  const value = advance(ae, 0.5).multiplier
  ae.meter([0, 0, 0])
  assert.equal(advance(ae, 5).multiplier, value)
})

test('bounded gain, reduced flash and invalid parameters keep the signal finite', () => {
  const ae = new AutoExposure({ minMultiplier: 0.55, maxMultiplier: 3, meterHz: Infinity, key: NaN })
  ae.meter([1e-10])
  near(ae.snapshot().target, 3)
  ae.setReducedFlash(true)
  ae.meter([1e-10])
  near(ae.snapshot().target, 1.6)
  ae.meter([1e6])
  near(ae.snapshot().target, 0.55)
  for (const dt of [NaN, -3, 0, Infinity, 60]) ae.update(dt)
  near(ae.multiplier, 1)
  ae.reset(Infinity)
  near(ae.multiplier, 1)
  ae.lock(0)
  near(ae.multiplier, 0.55)
  ae.lock(200)
  near(ae.multiplier, 3)
  assert.equal(ae.options.meterHz, 10)
  assert.equal(ae.options.key, 0.12)
})

test('reduced flash reacts earlier to the same bright reading', () => {
  const recover = (reducedFlash) => {
    const ae = new AutoExposure({ reducedFlash })
    ae.reset(1.5)
    ae.meter([1])
    return advance(ae, 0.1).multiplier
  }
  assert.ok(recover(true) < recover(false))
})

test('rate limit and single in-flight transfer hold even when the GPU falls behind', async () => {
  const ae = new AutoExposure({ meterHz: 10 })
  let resolve, reads = 0
  const first = ae.capture(() => new Promise((r) => { resolve = r }))
  assert.equal(ae.snapshot().pending, true)
  advance(ae, 1)
  const next = async () => { reads++; return [0.2] }
  await ae.capture(next)
  assert.equal(reads, 0)
  resolve([0.1])
  await first
  assert.equal(ae.snapshot().samples, 1)
  assert.equal(ae.multiplier, 1)
  for (let i = 0; i < 60; i++) {
    ae.update(1 / 60)
    await ae.capture(next)
  }
  assert.equal(reads, 10)
  assert.equal(ae.snapshot().samples, 11)
})

test('pause, lock, reset, disable, discontinuities and graph changes discard queued readings', async () => {
  for (const interrupt of [
    (ae) => { ae.setPaused(true); ae.setPaused(false) },
    (ae) => { ae.lock(); ae.unlock() },
    (ae) => ae.reset(),
    (ae) => { ae.setEnabled(false); ae.setEnabled(true) },
    (ae) => ae.update(5),
    (ae) => ae.invalidate(),
  ]) {
    const ae = new AutoExposure()
    let resolve
    const task = ae.capture(() => new Promise((r) => { resolve = r }))
    interrupt(ae)
    resolve([99])
    await task
    assert.equal(ae.snapshot().samples, 0)
    assert.equal(advance(ae, 1).multiplier, 1)
    assert.equal(ae.needsSample, true)
  }
})

test('a failed read backs off, approaches manual exposure and retries on rendered time', async () => {
  const ae = new AutoExposure()
  ae.reset(2)
  await ae.capture(() => { throw Error('lost') })
  assert.equal(ae.snapshot().error, 'lost')
  const now = advance(ae, 1)
  assert.ok(now.multiplier > 1 && now.multiplier < 2)
  assert.equal(ae.needsSample, false)
  advance(ae, 1)
  assert.equal(ae.needsSample, true)
  await ae.capture(async () => [0.12])
  assert.equal(ae.snapshot().error, null)
  assert.equal(ae.snapshot().samples, 1)
})

function pipeline(autoExposure) {
  const engine = {
    tier: DEFAULT_TIERS.low,
    renderer: { setSize() {}, setPixelRatio() {}, toneMapping: 0, outputColorSpace: 'srgb' },
  }
  let ctx
  const p = new RenderPipeline(engine, {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    gradeNode: (context) => { ctx = context; return context.color },
    exposure: 1.14, autoExposure, bloom: { mode: 'fast' }, ao: false, dynamicResolution: false,
  })
  // No GPU is needed to verify the public graph and frame scheduling contracts.
  p.pipeline.render = () => {}
  return [p, ctx]
}

test('legacy pipeline keeps manual exposure and one display conversion by default', () => {
  const [p, ctx] = pipeline()
  assert.equal(p.autoExposure.enabled, false)
  assert.equal(p.pipeline.outputColorTransform, false)
  p.uniforms.exposure.value = 0.7
  p.render(1 / 60)
  assert.equal(p.effectiveExposure, 0.7)
  assert.equal(ctx.exposure.value, 0.7)
  assert.equal(p.autoExposure.snapshot().pending, false)
  p.dispose()
})

test('same simulation time, lock, tier rebuilds and brightness retain a single exposure', () => {
  const [p, ctx] = pipeline(true)
  const ae = p.autoExposure
  ae.lock(1.8)
  p.render(0.05, 10)
  near(ctx.exposure.value, 1.14 * 1.8)
  assert.equal(p.uniforms.exposure.value, 1.14)
  ae.unlock()
  ae.meter([100])
  p.render(0.05, 10)
  near(ctx.exposure.value, 1.14 * 1.8)
  assert.equal(ae.snapshot().pending, false)
  ae.lock()
  p.uniforms.exposure.value = 1.14 * 1.5
  p.onTier(DEFAULT_TIERS.high)
  p.render(0.05, 10.05)
  near(p.effectiveExposure, 1.14 * 1.5 * 1.8)
  assert.equal(ae.snapshot().locked, true)
  p.dispose()
})
