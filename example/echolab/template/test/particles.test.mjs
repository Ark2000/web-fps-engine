import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3, Matrix4 } from 'three/webgpu'
import { Dust } from '../src/particles.js'

test('A mote fades at the near plane and stays bounded in portrait, zoom and wide shots', () => {
  const dust = new Dust(1, 0.015, 0xffffff, 0.6)
  const c = new PerspectiveCamera(65, 1, 0.028, 49)
  c.position.set(1, 1.61, -4)
  c.rotation.set(0.1, -0.57, 0.08, 'YXZ')
  c.updateMatrixWorld()
  const direction = c.getWorldDirection(new Vector3())
  const m = new Matrix4()
  for (const [aspect, fov] of [
    [1.78, 61],
    [1.78, 74],
    [0.46, 83],
    [1.78, 49.5],
  ]) {
    c.aspect = aspect
    c.fov = fov
    c.updateProjectionMatrix()
    for (const depth of [-1, 0.01, 0.17, 0.23, 0.4, 0.8, 1.7, 3.1, 8]) {
      const p = c.position.clone().addScaledVector(direction, depth)
      dust.emit(p.x, p.y, p.z, 1, 0, 0, 0, 1)
      dust.update(0.01, 0, 0, c)
      assert.equal(dust.mesh.count, depth <= 0.18 ? 0 : 1)
      if (dust.mesh.count) {
        dust.mesh.getMatrixAt(0, m)
        const top = new Vector3(0, 1, 0).applyMatrix4(m).project(c)
        const bottom = new Vector3(0, -1, 0).applyMatrix4(m).project(c)
        assert.ok(top.y > bottom.y && (top.y - bottom.y) / 2 < 0.006001)
        assert.ok(Math.abs(top.x - bottom.x) < 0.00001)
      }
    }
  }
})

test('A/B replay resets simulated particles and emission cadence is stable at 24–240 Hz', () => {
  const c = new PerspectiveCamera()
  const dust = new Dust(188, 0.0032, 0xffffff, 0.38)
  const run = (fps) => {
    dust.reset()
    assert.equal(dust.mesh.count, 0)
    for (let i = 0; i < fps * 6; i++) dust.drift(1 / fps, c)
    assert.equal(dust.next, 3 * Math.ceil(6 / 0.112))
    return [...dust.mesh.instanceMatrix.array.slice(0, dust.mesh.count * 16)]
  }
  const first = run(60)
  assert.ok(first.length > 0)
  for (const hz of [24, 30, 90, 120, 144, 240]) run(hz)
  assert.deepEqual(run(60), first)
})
