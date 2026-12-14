import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SpatialWorld } from 'web-fps-engine'
import { CameraComparison, RUN_FRAMES, HZ, route } from '../src/comparison.js'
import { opticsFor } from '../src/camera.js'
import { DEFAULT_SETTINGS, cleanSettings } from '../src/state.js'
import { station } from '../src/guide.js'

function demo(hooks = {}, overrides = {}) {
  const world = new SpatialWorld()
  world.addBox({ x: 0.2, y: 1.5, z: -5.4, d: 0.46, w: 3.18, h: 3 })
  const [x, z, yaw, pitch] = station('walk').pose
  return new CameraComparison(
    world,
    { x, z, yaw, pitch },
    { ...DEFAULT_SETTINGS, ...overrides },
    1440,
    810,
    hooks,
  )
}

test('camera preferences migrate old settings, preserve independent FOV and reject invalid profile values', () => {
  const s = cleanSettings({ fov: 63, camera: 'zero', bodyFov: Infinity, lens: 1.2 })
  assert.deepEqual(s, { ...DEFAULT_SETTINGS, fov: 63 })
  assert.equal(opticsFor('body', s, 390, 844).fov, 83)
  assert.equal(opticsFor('body', s, 844, 390).fov, 74)
  assert.equal(opticsFor('classic', s, 390, 844).fov, 63)
  const classic = cleanSettings({ ...s, camera: 'classic', lens: 0, bodyFov: 67 })
  assert.equal(classic.camera, 'classic')
  assert.equal(classic.lens, 0)
  assert.equal(classic.bodyFov, 67)
})

test('the comparison resolves both passes at identical positions, emits one audio stream and hits the door', () => {
  const samples = []
  let sound = 0,
    kicks = 0,
    resets = 0
  const c = demo({ step: () => sound++, impact: () => kicks++, reset: () => resets++ })
  const labels = new Set()
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < RUN_FRAMES; i++) {
      assert.ok(c.step())
      const p = c.player.state
      const now = [p.x, p.y, p.z, p.yaw, p.pitch, p.vx, p.vz, p.crouch]
      if (pass === 0) samples.push(now)
      else assert.deepEqual(now, samples[i])
      labels.add(c.label)
      if (c.elapsed === 9.5) {
        assert.ok(Math.abs(p.z + 4.919) < 1e-7 && Math.abs(p.vz) < 1e-7)
        assert.ok(c.view.state.bobWeight < 0.1)
      }
      if (c.elapsed === 6) assert.ok(c.view.state.eyeHeight < 1.08)
      if (c.elapsed === 11.1) assert.ok(c.view.state.trauma > 0.5)
    }
    assert.equal(c.mode, pass === 0 ? 'classic' : 'body')
  }
  assert.equal(labels.size, route.length)
  assert.equal(c.step(), false)
  assert.equal(sound, 30)
  assert.equal(kicks, 2)
  assert.equal(resets, 2)
})

test('24–240 Hz display clocks reach identical frames with seamless manual switches', () => {
  const results = []
  for (const hz of [24, 30, 60, 90, 120, 144, 240]) {
    const c = demo()
    for (let i = 0; i < 8 * hz; i++) {
      assert.ok(c.tick(1 / hz))
      if (i === 3 * hz) c.swap()
    }
    assert.equal(c.frame, 8 * HZ)
    assert.equal(c.mode, 'body')
    const snapshot = () => [
      ...c.view.camera.position.toArray(),
      ...c.view.camera.quaternion.toArray(),
      c.view.state.fov,
    ]
    results.push(snapshot())
    c.swap()
    assert.notDeepEqual(snapshot(), results.at(-1))
    c.swap()
    assert.deepEqual(snapshot(), results.at(-1))
  }
  for (const r of results) assert.deepEqual(r, results[0])
})
