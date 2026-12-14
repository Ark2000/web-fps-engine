import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, PerspectiveCamera, SRGBColorSpace, Vector3 } from 'three/webgpu'
import * as root from '../dist/index.js'
import { FlashlightRig, ViewLightMount, createReflectorCookie } from '../dist/lighting/index.js'

const { SpatialWorld, MASK_SIGHT } = root
const close = (actual, expected, eps = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < eps, actual + ' vs ' + expected)
const cameraAtEye = () => {
  const camera = new PerspectiveCamera()
  camera.position.y = 1.6
  return camera
}

test('view light is independent of the animated prop and uses the displayed camera pose', () => {
  assert.equal(root.ViewLightMount, ViewLightMount)
  assert.equal(root.createReflectorCookie, createReflectorCookie)
  const world = new SpatialWorld()
  const camera = cameraAtEye()
  const parent = new Group(), model = new Group()
  parent.add(camera)
  camera.add(model)
  parent.position.set(-2, 0, 3)
  parent.rotation.y = Math.PI / 2
  camera.rotation.x = -0.15
  const offset = new Vector3(-0.1, -0.08, -0.04)
  const mount = new ViewLightMount({ offset })
  assert.equal(mount.update(0, camera, world), mount)
  close(mount.distance, 8)
  close(mount.origin.distanceTo(camera.localToWorld(offset.clone())), 0)
  close(mount.direction.distanceTo(camera.getWorldDirection(new Vector3())), 0)
  const before = mount.origin.clone()
  model.scale.setScalar(0.08)
  model.position.set(1, -3, 0.5)
  model.visible = false
  mount.update(1 / 60, camera, world)
  close(mount.origin.distanceTo(before), 0)
})

test('thin doors retract immediately and re-extend smoothly with a frame-rate independent response', () => {
  const camera = cameraAtEye(), world = new SpatialWorld()
  const a = new ViewLightMount(), b = new ViewLightMount()
  for (const mount of [a, b]) mount.update(0, camera, world)
  const id = world.addBox({ x: 0, y: 1.6, z: -0.061, w: 1, h: 1, d: 0.008 })
  for (const mount of [a, b]) {
    mount.update(0, camera, world)
    close(mount.distance, 0.057)
    close(mount.origin.distanceTo(camera.position), 0)
    close(mount.near, 1)
  }
  world.setEnabled(id, false)
  a.update(1 / 30, camera, world)
  b.update(1 / 60, camera, world).update(1 / 60, camera, world)
  close(a.near, b.near)
  assert.ok(a.near > 0 && a.near < 1)
  a.reset()
  close(a.update(0, camera, world).near, 0)
  close(a.update(0, camera, world, 0.057).distance, 0.057)
  close(a.origin.distanceTo(camera.position), 0)
})

test('side walls, angled corners, rear walls and floor constrain the mount even off the centre ray', () => {
  const camera = cameraAtEye()
  for (const yaw of [0, 0.51, -0.76]) {
    const world = new SpatialWorld(), mount = new ViewLightMount()
    const x = -0.09 * Math.cos(yaw), z = 0.09 * Math.sin(yaw)
    world.addBox({ x, z, y: 1.6, w: 0.03, h: 0.32, d: 0.1, yaw })
    mount.update(0, camera, world)
    close(mount.distance, 8)
    close(mount.origin.distanceTo(camera.position), 0)
  }
  const world = new SpatialWorld(), mount = new ViewLightMount({ floorY: 0 })
  world.addBox({ x: 0, y: 1.6, z: 0.07, w: 4, h: 4, d: 0.01 })
  mount.update(0, camera, world)
  close(mount.distance, 8)
  assert.ok(mount.origin.z <= camera.position.z)
  camera.position.set(0, 0.23, -2)
  camera.rotation.x = -Math.PI / 2
  mount.update(1 / 60, camera, world)
  close(mount.distance, 0.23)
  close(mount.origin.distanceTo(camera.position), 0)
})

test('lighting mask and conservative fallback handle non-solid surfaces and crowded cells', () => {
  const world = new SpatialWorld(), camera = cameraAtEye()
  const mount = new ViewLightMount(), custom = new ViewLightMount({ mask: MASK_SIGHT })
  world.addBox({ x: 0, y: 1.6, z: -0.12, w: 2, h: 2, d: 0.02, mask: MASK_SIGHT })
  close(mount.update(0, camera, world).near, 0)
  close(custom.update(0, camera, world).distance, 0.11)
  for (let i = 0; i < 70; i++)
    world.addBox({ x: 0.85, z: -0.2, y: 10 + i, w: 0.03, d: 0.03, h: 0.01 })
  close(mount.update(0, camera, world).near, 1)
})

test('beam converges on the aim point and limits lag across fast turns without changing legacy behaviour', () => {
  const camera = cameraAtEye(), world = new SpatialWorld()
  const mount = new ViewLightMount()
  world.addBox({ x: 0, y: 1.6, z: -2.1, w: 4, h: 3, d: 0.2 })
  mount.update(0, camera, world)
  const limited = new FlashlightRig({ camera, on: true, maxLagAngle: 0.054, sway: 0 })
  const old = new FlashlightRig({ camera, on: true, sway: 0 })
  limited.update(0, 0, 0, mount.origin, mount.distance)
  const axis = new Vector3(0, 0, -1).applyQuaternion(limited.object.quaternion)
  const to = camera.position.clone().addScaledVector(mount.direction, mount.distance).sub(mount.origin)
  close(axis.distanceTo(to.normalize()), 0)
  old.update(0, 0)
  camera.rotation.y = 1.86
  for (const lamp of [limited, old]) lamp.update(1 / 60, 0.1)
  close(limited.object.quaternion.angleTo(camera.quaternion), 0.054)
  assert.ok(old.object.quaternion.angleTo(camera.quaternion) > 1)
  limited.resetAim()
  limited.update(0, 0)
  close(limited.object.quaternion.angleTo(camera.quaternion), 0)
  limited.dispose()
  old.dispose()
})

test('reflector profile is deterministic, layered and disposable. Legacy cookie remains opt-in', () => {
  const camera = cameraAtEye()
  const legacy = new FlashlightRig({ camera, cookie: true })
  assert.equal(legacy.cookie.image.width, 128)
  assert.equal(legacy.spot.decay, 2)
  assert.ok(!legacy.spot.colorNode)
  const lamp = new FlashlightRig({ camera, reflector: {}, castShadow: true })
  const other = createReflectorCookie()
  assert.equal(lamp.spot.decay, 0)
  assert.equal(lamp.spot.map, lamp.cookie)
  assert.equal(typeof lamp.spot.colorNode, 'function')
  assert.equal(lamp.cookie.colorSpace, SRGBColorSpace)
  assert.deepEqual(lamp.cookie.image.data, other.image.data)
  const { width, data } = other.image
  const read = (x, channel = 0) => data[4 * (128 * width + 128 + x) + channel]
  assert.ok(read(0) > 246 && read(0) > read(14) && read(14) > read(38))
  assert.ok(read(38) > read(74) && read(74) > 16 && read(74) > read(74, 2))
  assert.ok(read(127) < 3)
  let disposed = 0
  lamp.cookie.addEventListener('dispose', () => disposed++)
  lamp.dispose()
  assert.equal(disposed, 1)
  other.dispose()
  legacy.dispose()
})

test('invalid mount and lens inputs fail early and zero smoothing limit preserves exact tracking', () => {
  for (const options of [
    { offset: { x: 0, y: 0, z: 0.02 } }, { offset: { x: NaN, y: 0, z: -1 } },
    { range: 0 }, { range: Infinity }, { floorY: NaN }, { response: 0 },
    { retractAt: -1 }, { extendAt: 0.36 }, { extendAt: Infinity },
  ]) assert.throws(() => new ViewLightMount(options), RangeError)
  const camera = cameraAtEye()
  for (const reflector of [{ minimumThrow: -1 }, { minimumThrow: NaN }, { halfDistance: 0 }, { halfDistance: Infinity }])
    assert.throws(() => new FlashlightRig({ camera, reflector }), RangeError)
  for (const maxLagAngle of [-1, NaN, Math.PI + 0.01])
    assert.throws(() => new FlashlightRig({ camera, maxLagAngle }), RangeError)
  const lamp = new FlashlightRig({ camera, maxLagAngle: 0, sway: 0, reflector: { minimumThrow: 0 }, decay: 1 })
  assert.equal(lamp.spot.decay, 1)
  lamp.update(0, 0)
  camera.rotation.y = 0.88
  lamp.update(0, 0)
  close(lamp.object.quaternion.angleTo(camera.quaternion), 0)
  lamp.dispose()
})
