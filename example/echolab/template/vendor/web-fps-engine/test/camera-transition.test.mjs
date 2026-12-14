import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import { CameraPose, CameraTransition, SequencePlayer } from '../dist/index.js'
import { CameraTransition as MotionTransition } from '../dist/motion/index.js'

const up = new Vector3(0, 1, 0)
const close = (x, y, e = 1e-8) => assert.ok(Math.abs(x - y) < e, x + ' vs ' + y)
function check(camera, x, yaw, fov) {
  close(camera.position.x, x)
  close(camera.matrixWorld.elements[12], x)
  // Three normalizes a linear interpolation for nearly parallel rotations.
  close(camera.getWorldDirection(new Vector3()).x, -Math.sin(yaw), 1e-6)
  close(camera.fov, fov)
  close(camera.projectionMatrix.elements[5], 1 / Math.tan(fov * Math.PI / 360))
}
function target(x, yaw, fov) {
  const p = new CameraPose()
  p.position.x = x
  p.quaternion.setFromAxisAngle(up, yaw)
  p.fov = fov
  return p
}

test('camera transitions sample live targets and finish on the exact frame at different rates', () => {
  assert.equal(CameraTransition, MotionTransition)
  for (const hz of [24, 30, 60, 90, 120, 144, 240]) {
    const camera = new PerspectiveCamera(80)
    const move = new CameraTransition(camera)
    move.start({ duration: 1 })
    for (let i = 1; i <= hz; i++) {
      const t = i / hz
      const weight = t * t * (3 - 2 * t)
      // Same-camera destination, including the last frame with a stale projection.
      camera.position.x = 1 + t
      camera.quaternion.setFromAxisAngle(up, -t)
      camera.fov = 80 - 20 * t
      assert.equal(move.update(1 / hz, camera), i < hz)
      check(camera, (1 + t) * weight, -t * weight, 80 - 20 * t * weight)
    }
    assert.equal(move.progress, 1)
    assert.equal(move.active, false)
    move.update(1, target(9, 1, 40))
    check(camera, 2, -1, 60)
  }
})

test('interrupts, paused rewrites and a shaped path use the displayed pose', () => {
  const camera = new PerspectiveCamera(80)
  const move = new CameraTransition(camera)
  const from = new CameraPose(camera)
  move.start({ duration: 0.8, from, path: (out, w) => { out.position.y -= Math.sin(w * Math.PI) } })
  from.fov = 20
  const dest = target(2, 1, 60)
  move.update(0.4, dest)
  check(camera, 1, 0.5, 70)
  close(camera.position.y, -1)
  move.pause()
  camera.position.x = 99
  move.update(10, camera)
  check(camera, 1, 0.5, 70)
  move.resume()
  move.start({ duration: 0.4 })
  for (const dt of [-0.1, NaN, 0, Infinity]) move.update(dt, dest)
  check(camera, 1, 0.5, 70)
  move.update(0.2, target(0, 0, 80))
  check(camera, 0.5, 0.25, 75)
  close(camera.position.y, -0.5)
  move.cancel()
  assert.equal(move.update(1, dest), false)
  check(camera, 0.5, 0.25, 75)
  move.start({ duration: 0 })
  assert.equal(move.update(0, dest), false)
  check(camera, 2, 1, 60)
  for (const duration of [-1, NaN, Infinity]) assert.throws(() => move.start({ duration }), RangeError)
})

test('a swaying target across 180 degrees does not reverse the turn', () => {
  for (const sign of [1, -1]) {
    const camera = new PerspectiveCamera(80)
    const move = new CameraTransition(camera)
    move.start({ duration: 1 })
    const prev = camera.quaternion.clone()
    for (let i = 1; i <= 60; i++) {
      const yaw = sign * (Math.PI + (i % 2 ? -0.002 : 0.002))
      move.update(1 / 60, target(0, yaw, 80))
      assert.ok(camera.quaternion.angleTo(prev) < 0.09)
      if (i === 30) check(camera, 0, yaw / 2, 80)
      prev.copy(camera.quaternion)
    }
  }
})

test('skip returns from the visible shot during both blend-in and playback, dispatching state once', () => {
  for (const elapsed of [0.06, 1.25]) {
    const camera = new PerspectiveCamera(74)
    const player = new CameraPose(camera)
    const shot = new SequencePlayer(camera)
    let calls = 0, ends = 0
    shot.onComplete = () => ends++
    shot.play({
      blendIn: 0.4, blendOut: 0.6,
      keys: [
        { time: 0, pos: [0, 0, 1], euler: [0, 30, 0], fov: 68 },
        { time: 5, pos: [20, 2, 3], euler: [0, 90, 0], fov: 45 },
      ],
      events: [{ type: 'call', time: 3, fn: () => calls++ }],
    })
    shot.update(elapsed)
    const seen = new CameraPose(camera)
    const weight = shot.weight
    shot.skip()
    shot.skip()
    assert.equal(calls, 1)
    player.apply(camera)
    shot.update(0)
    close(camera.position.distanceTo(seen.position), 0)
    close(camera.quaternion.angleTo(seen.quaternion), 0, 1e-6)
    close(camera.fov, seen.fov)
    player.apply(camera)
    shot.update(0.3)
    close(shot.weight, weight / 2)
    close(camera.position.x, seen.position.x / 2)
    player.apply(camera)
    assert.equal(shot.update(0.3), false)
    check(camera, 0, 0, 74)
    assert.equal(ends, 1)
  }
})
