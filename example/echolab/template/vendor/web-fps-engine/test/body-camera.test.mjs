import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import {
  BodyCamera,
  BODY_CAMERA,
  bodyCameraInput,
  FirstPersonController,
  CameraRig,
  SpatialWorld,
  SequencePlayer,
  ViewModel,
  FlashlightRig,
} from '../dist/index.js'
import { BodyCamera as MotionExport } from '../dist/motion/index.js'

const close = (a, b, delta = 1e-6) => assert.ok(Math.abs(a - b) < delta, a + ' vs ' + b)
const rates = [24, 30, 60, 90, 120, 144, 240]
const idle = { forward: 0, right: 0, crouch: false, sprint: false, lookDx: 0, lookDy: 0 }
function stage(hz = 60) {
  const world = new SpatialWorld()
  const camera = new PerspectiveCamera(74, 16 / 9, 0.025, 80)
  const controller = new FirstPersonController(world, BODY_CAMERA)
  const steps = []
  const rig = new CameraRig(camera, {
    onFootstep: (side, speed) => steps.push({ side, speed, at: controller.state.z }),
  })
  const body = new BodyCamera(controller, rig)
  const forward = new Vector3()
  const run = (seconds, keys = {}, signals = {}) => {
    const frames = Math.max(1, Math.round(seconds * hz))
    const input = { ...idle, ...keys }
    for (let f = 0; f < frames; f++) body.update(seconds / frames, input, signals)
    camera.getWorldDirection(forward)
  }
  return { camera, world, rig, body, steps, p: controller.state, run, forward }
}

test('BodyCamera is exported by both entrypoints; pointer and finger rates are independent', () => {
  assert.equal(BodyCamera, MotionExport)
  const phone = bodyCameraInput(390, 844)
  const landscape = bodyCameraInput(844, 390)
  close(phone.touch, landscape.touch)
  close(phone.touch * 390, 2.7)
  close(phone.mouse * 100, 0.215)
  close(phone.drag * 100, 0.34)
  assert.equal(phone.fov, 83)
  assert.equal(landscape.fov, 74)
  assert.equal(bodyCameraInput(200, 280).radius, 38)
  assert.equal(bodyCameraInput(1920, 1080).radius, 78)
})
test('24 to 240 Hz: forward transition, braking distance and alternating contacts', () => {
  for (const hz of rates) {
    const { run, steps, p, body } = stage(hz)
    run(1 / 6, { forward: 1 })
    close(-p.vz, 1.2184922, 1e-5)
    run(5 - 1 / 6, { forward: 1 })
    close(-p.vz, 1.48)
    close(-p.z, (5 - 1 / 10.4) * 1.48)
    close(body.distance, -p.z)
    const before = p.z
    assert.equal(steps.length, 10)
    steps.forEach(({ side }, i) => assert.equal(side, i % 2 ? 'right' : 'left'))
    run(1)
    close(before - p.z, 1.48 / 13.55, 1e-5)
    assert.ok(!p.moving && body.speed < 0.001)
  }
})
test('24 to 240 Hz: aim converges with no overshoot, pitch limit releases immediately', () => {
  for (const hz of rates) {
    const { run, p, body } = stage(hz)
    run(1 / hz, { lookDx: 0.215, lookDy: -0.1075 })
    close(p.yaw, -0.215 * (1 - Math.exp(-65 / hz)))
    close(p.pitch, -p.yaw / 2)
    run(0.5)
    close(p.yaw, -0.215)
    run(1 / hz, { lookDy: -24 })
    run(0.5)
    close(p.pitch, 1.41)
    run(1 / hz, { lookDy: 0.1 })
    assert.ok(p.pitch < 1.41)
    body.stop()
    const stop = p.pitch
    run(0.43)
    close(p.pitch, stop)
  }
})
test('stance, sprint, diagonal normalization and slow posture have distinct stable paces', () => {
  for (const hz of rates) {
    const { run, p, body, rig, camera } = stage(hz)
    run(2, { forward: 1, right: 1, sprint: true })
    close(Math.hypot(p.vx, p.vz), 2.67)
    assert.ok(body.exertion > 0.3 && rig.state.bobWeight > 1)
    run(2, { forward: 1, crouch: true, sprint: true })
    close(p.eyeHeight, 1.01)
    close(-p.vz, 0.78)
    assert.ok(!p.sprint)
    close(camera.fov, 74)
    run(2, { zoom: true })
    close(camera.fov, 49.5, 0.002)
    run(2)
    close(p.eyeHeight, 1.58)
  }
})
test('steady wall contact kills phantom motion and footfalls, eye stays clear through shake and slide', () => {
  for (const hz of rates) {
    const { run, p, body, rig, camera, world, steps } = stage(hz)
    world.addBox({ x: 0, y: 1, z: -1.25, w: 12, h: 2, d: 0.1 })
    run(2, { forward: 1 })
    close(p.z, -0.945)
    const n = steps.length
    rig.addTrauma(1)
    for (let i = 0; i < hz; i++) {
      run(1 / hz, { forward: 1, sprint: true, crouch: true })
      assert.ok(camera.position.z >= -0.94501)
    }
    assert.equal(steps.length, n)
    assert.ok(body.speed < 0.0001)
    run(1.25, { forward: 1, right: 1 })
    assert.ok(p.x > 1 && steps.length > n && p.z >= -0.94501)
    run(0.1, { forward: -1 })
    assert.ok(p.z > -0.9)
  }
})
test('reduced motion removes sway and impulses without removing steps, crouch, focus or aim', () => {
  const { rig, run, steps, p, camera, body } = stage()
  rig.tune.motionScale = 0
  rig.punch(4, 3, 0, 8)
  rig.jolt(0.2)
  rig.addTrauma(1)
  run(1 / 60, { right: 1, lookDx: 0.015 }, { stress: 1 })
  close(camera.position.x, p.x)
  close(camera.position.y, p.eyeHeight)
  close(camera.position.z, p.z)
  close(camera.fov, 74)
  run(1.98, { right: 1, crouch: true }, { stress: 1 })
  assert.ok(steps.length > 0)
  close(camera.position.y, 1.01)
  close(camera.quaternion.z, 0)
  close(body.gait.eyeHeight, 1.01)
})
test('teleport clears accumulated motion and no residual aim is replayed on invalid deltas', () => {
  const { rig, run, p, body, camera } = stage()
  run(0.8, { right: 1, lookDx: 0.07 })
  body.controller.restore([1, 2, -3, 1.5, 0.3])
  body.reset()
  for (const dt of [NaN, -1, Infinity, 0]) body.update(dt, { ...idle, lookDx: 3 })
  body.pose(0)
  assert.equal(body.distance, 0)
  assert.equal(rig.state.footsteps, 0)
  close(camera.position.x, 1)
  close(camera.position.z, -3)
  close(camera.position.y, 3.58)
  run(0.22)
  close(p.yaw, 1.5)
})
test('rig and sequence retain ownership of scripted kicks, roll, zoom and release', () => {
  const { rig, body, camera } = stage()
  rig.addTrauma(0.85)
  rig.punch(-4, 0, 1, -3)
  body.update(0.06, idle)
  assert.ok(rig.state.trauma > 0.6 && camera.fov < 73)
  const shot = new SequencePlayer(camera, { rig })
  shot.play({
    keys: [
      { time: 0, pos: [0, 2, 1], lookAt: [0, 2, 0], fov: 34 },
      { time: 1, pos: [1, 3, 1], lookAt: [1, 3, 0], fov: 36 },
    ],
    blendIn: 0.2,
    blendOut: 0.2,
  })
  for (let k = 0; k < 36; k++) {
    body.update(1 / 60, idle)
    shot.update(1 / 60)
  }
  assert.ok(camera.fov < 37 && camera.position.y > 2)
  shot.skip()
  for (let k = 0; k < 66; k++) {
    body.update(1 / 60, idle)
    shot.update(1 / 60)
  }
  close(camera.fov, 74, 0.01)
  assert.ok(!shot.isPlaying && Math.abs(camera.position.y - 1.58) < 0.012)
})

test('viewmodel reset cancels pending transitions and reproduces a fresh pose', () => {
  const hand = new ViewModel()
  hand.equip()
  hand.useImpulse(2)
  hand.update(0.08, { sprint: true, lookDx: 1, speed: 3, lookDy: 0.2 })
  let late = false
  hand.holster(() => {
    late = true
  })
  hand.reset()
  hand.update(0.1)
  assert.equal(late, false)
  assert.equal(hand.state, 'holstered')
  assert.equal(hand.root.visible, false)
  hand.reset(true)
  assert.equal(hand.isReady, true)
  assert.equal(hand.root.visible, true)
  assert.equal(hand.pivot.position.distanceTo(hand.offset), 0)
  assert.equal(hand.pivot.quaternion.w, 1)
})

test('off-axis lamp converges under camera roll and clears aim lag over cuts', () => {
  const { camera } = stage()
  const light = new FlashlightRig({ camera, sway: 0, on: true })
  const pos = new Vector3()
  const aim = new Vector3()
  const world = new Vector3()
  for (const angle of [-0.87, 0.23, 2.98]) {
    camera.position.set(0.21, 1.2, -3.1)
    camera.rotation.set(0.4, angle, -0.077, 'YXZ')
    camera.localToWorld(pos.set(-0.2, -0.1, -0.421))
    camera.localToWorld(aim.set(0, 0, -2.1))
    light.resetAim()
    light.update(0.016, 0.3, 0.8, pos, 2.1)
    light.spot.getWorldPosition(world)
    close(world.distanceTo(pos), 0)
    light.spot.target.getWorldPosition(world)
    close(world.sub(pos).normalize().distanceTo(aim.sub(pos).normalize()), 0)
  }
  light.dispose()
})

test('a close spawn and an expanding collider displace the body without launching the camera', () => {
  for (const hz of rates) {
    const { world, body, p, steps, run, camera } = stage(hz)
    const box = world.addBox({ x: 0, z: -0.56, y: 0.75, w: 2, h: 1.5, d: 1 })
    run(1 / hz)
    close(p.z, 0.195)
    close(p.vz, 0)
    close(body.distance, 0)
    run(0.5)
    close(p.z, 0.195)
    world.updateAABB(box, -1, 1, -1.06, 0.44)
    run(1 / hz)
    close(p.z, 0.695)
    close(camera.position.z, 0.695)
    run(1)
    close(p.z, 0.695)
    close(p.vz, 0)
    close(body.speed, 0)
    close(body.distance, 0)
    assert.equal(steps.length, 0)
    run(0.25, { right: 1 })
    assert.ok(p.x > 0.2 && p.z <= 0.69501)
    world.updateAABB(box, -1, 1, -1.06, 0.7)
    run(1 / hz, { right: 1 })
    assert.ok(Math.hypot(p.vx, p.vz) <= 1.481)
    run(0.75, { right: 1 })
    close(p.vz, 0)
    close(p.z, 0.955, 0.003)
    close(p.vx, 1.48, 0.002)
  }
})

test('moving door updates the spatial grid for body clearance, sight and picking', () => {
  const world = new SpatialWorld({ cell: 0.5 })
  const id = world.addBox({ x: 0, y: 1, z: 0, w: 0.2, h: 2, d: 0.2 })
  const out = new Int32Array(6)
  for (let i = 0; i < 60; i++) {
    const x = i % 2 === 0 ? 4 : -4
    world.updateAABB(id, x - 0.1, x + 0.1, -0.1, 0.1)
    assert.equal(world.query(x, 0, 0.12, 1, out), 1)
    assert.equal(out[0], id)
    assert.equal(world.query(-x, 0, 0.12, 1, out), 0)
    assert.equal(world.lineOfSight({ x, y: 1, z: 0.65 }, { x, y: 1, z: -0.65 }, 1), false)
    assert.equal(world.lineOfSight({ x: -x, y: 1, z: 0.65 }, { x: -x, y: 1, z: -0.65 }, 1), true)
    const p = { x: x + 0.14, z: 0 }
    assert.ok(world.resolveCircle(p, 0.23, 0.12, 1.58))
    close(p.x, x + 0.33)
  }
})

test('continuous pan at every frame rate conserves angle even with a simultaneous mouse flick', () => {
  for (const hz of rates) {
    const { p, body, run } = stage(hz)
    for (let i = 0; i < hz / 2; i++) {
      body.update(1 / hz, idle, { pan: { dx: 1.82 / hz, dy: -1.34 / hz } })
    }
    close(p.yaw, -0.88890205, 0.00012)
    close(p.pitch, 0.65446635, 0.00012)
    run(0.5)
    close(p.yaw, -0.91)
    close(p.pitch, 0.67)
    body.update(1 / hz, { ...idle, lookDx: -0.343, lookDy: 0.1 }, { pan: { dx: 0.54 / hz, dy: 0.7 / hz } })
    run(0.5)
    close(p.yaw, -0.91 + 0.343 - 0.54 / hz)
    close(p.pitch, 0.67 - 0.1 - 0.7 / hz)
    for (let i = 0; i < hz; i++) body.update(1 / hz, idle, { pan: { dx: 0, dy: -2.2 / hz } })
    close(p.pitch, 1.41)
    body.update(1 / hz, idle, { pan: { dx: 0, dy: 0.5 / hz } })
    assert.ok(p.pitch < 1.41)
  }
})
