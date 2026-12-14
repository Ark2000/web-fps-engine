import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, PerspectiveCamera, Vector3 } from 'three/webgpu'
import { SpatialWorld } from 'web-fps-engine'
import { CarryClearance, frameTool } from '../src/carry.js'
import { SLIDE } from '../src/door.js'

function fixture(aspect = 21 / 9, fov = 99) {
  const camera = new PerspectiveCamera(fov, aspect, 0.028, 49)
  camera.position.set(0, 1.604, 0)
  return { camera, world: new SpatialWorld(), targets: [], live: {} }
}

function pose(lab, id, sprint = false) {
  const { camera } = lab
  camera.updateMatrixWorld()
  const clearance = new CarryClearance()
  for (let i = 0; i < 45; i++) clearance.update(1 / 60, lab)
  const pivot = new Group()
  if (sprint) pivot.position.set(-0.05, -0.04, 0)
  frameTool(pivot, id, camera, clearance.near, 0)
  clearance.fit(lab, pivot.position, id)
  const world = (...local) =>
    camera.localToWorld(pivot.localToWorld(new Vector3(...local)).multiplyScalar(clearance.scale))
  return { world, clearance }
}

test('the 99 degree corridor turn keeps the outer lamp rim on the eye side of the wall', () => {
  const lab = fixture()
  const { camera, world } = lab
  // Sprinting into frame 86 of the turn at the left corridor wall.
  camera.position.set(-0.977, 1.604, -12.65)
  camera.quaternion.set(-0.2944013528, -0.4654171366, -0.1675665119, 0.8177017772)
  world.addBox({ x: -1.39, y: 1.81, z: -14.612, w: 0.29, h: 3.62, d: 8.403 })
  for (const [id, radius] of [
    ['torch', 0.17],
    ['lantern', 0.167],
  ]) {
    const p = pose(lab, id, true)
    const edge = p.world(0, 0, 0).x - radius * p.clearance.scale
    assert.ok(edge > -1.245 + 0.02, id + ' reaches x=' + edge)
  }
})

test('the steel door wheel leaves the lighter lid and flame beyond the near plane at 99 degrees', () => {
  const lab = fixture()
  const { camera, world } = lab
  lab.doorBody = world.addAABB(-1.38, 0, SLIDE.depth - 0.098, 1.764, 2.744, SLIDE.depth + 0.094)
  lab.live.door = { position: { x: SLIDE.center } }
  camera.position.set(-0.44, 1.604, -4.96)
  for (const [pitch, yaw] of [
    [-0.8, 0],
    [-0.329, -1.349],
  ]) {
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    const p = pose(lab, 'lighter')
    for (const end of [
      [-0.071, 0.056, 0.0105],
      [0.005, 0.066, 0],
      [0.028, 0.019, 0.0105],
    ]) {
      const z = -camera.worldToLocal(p.world(...end)).z
      assert.ok(z > camera.near + 0.002, 'clipped lighter at ' + z)
    }
  }
})

test('each tool crosses the lower edge with a visible emitter in portrait, zoom and both camera modes', () => {
  for (const [aspect, fov] of [
    [390 / 844, 83],
    [844 / 390, 74],
    [16 / 9, 61],
    [16 / 9, 41],
    [21 / 9, 99],
  ]) {
    const lab = fixture(aspect, fov)
    lab.camera.rotation.x = -1.16
    for (const [id, tail, source] of [
      ['torch', [0, -0.024, 0.044], [0, 0, -0.17]],
      ['lantern', [0, -0.149, 0.067], [0, -0.021, 0]],
      ['lighter', [0, -0.044, 0.009], [0.005, 0.066, 0]],
    ]) {
      const p = pose(lab, id)
      const end = p.world(...tail).project(lab.camera)
      const point = p.world(...source).project(lab.camera)
      assert.ok(end.y < -1 && Math.abs(end.x) < 1, id + ' lost bottom contact ' + end.toArray())
      assert.ok(
        point.toArray().every((v) => Math.abs(v) < 1),
        id + ' emitter outside ' + point.toArray(),
      )
    }
  }
})
