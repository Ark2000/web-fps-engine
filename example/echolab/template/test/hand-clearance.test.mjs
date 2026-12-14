import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, PerspectiveCamera, Vector3 } from 'three/webgpu'
import { LinearTravel, SpatialWorld } from 'web-fps-engine'
import { SLIDE, doorCenter, doorLimit } from '../src/door.js'
import { clearEye, hardwareClearance } from '../src/hardware-clearance.js'
import { CarryClearance, frameTool } from '../src/carry.js'

const fixture = () => ({
  door: { position: new Vector3(SLIDE.center, 0, SLIDE.depth) },
  key: { visible: false },
  switch: { parent: { position: new Vector3(2.246, 0, -5.17) } },
  panel: { position: new Vector3(3.439, 1.377, -5.097) },
})

test('only protruding hardware displaces the eye, on the correct side of a moving leaf', () => {
  const live = fixture()
  for (const face of [1, -1]) {
    const z = SLIDE.depth + (face > 0 ? 0.345 : -0.349)
    const x = SLIDE.center + face * SLIDE.wheel
    const eye = new Vector3(x, 1.58, z)
    assert.equal(clearEye(eye, live, true, z, null, 1 / 60), null)
    assert.equal(eye.z, z)
    for (const opening of [0, 0.12, 0.2]) {
      live.door.position.x = doorCenter(opening)
      for (const key of [false, true]) {
        for (const dx of [0, -SLIDE.wheelRadius, SLIDE.wheelRadius]) {
          const axle = live.door.position.x + face * SLIDE.wheel
          eye.set(axle + dx, 1.048, z)
          clearEye(eye, live, key, z, null, 1 / 60)
          const front = dx ? 0.3168 : face > 0 && key ? 0.5432 : 0.366
          assert.ok(face * (eye.z - SLIDE.depth) - front >= 0.136)
          assert.equal(eye.x, axle + dx)
          assert.equal(eye.y, 1.048)
        }
      }
    }
    live.door.position.x = SLIDE.center
  }
})

test('crouched opening caps single-frame advance at 34 mm at 60 Hz on either face', () => {
  for (const face of [1, -1])
    for (const hz of [30, 60, 120]) {
      const live = fixture()
      const slide = new LinearTravel({ metres: SLIDE.travel, pixels: 312, follow: 23 }, 0)
      const x = SLIDE.center + face * SLIDE.wheel
      const z = SLIDE.depth + (face > 0 ? 0.345 : -0.349)
      const eye = new Vector3(x, 1.01, z)
      const dt = 1 / hz
      let offset = clearEye(eye, live, true, z, null, dt)
      const start = eye.z
      live.key.visible = true
      eye.z = z
      offset = clearEye(eye, live, true, z, offset, dt)
      assert.equal(eye.z, start, 'no step on key insertion')
      assert.ok((start - z) * face > (face > 0 ? 0.33 : 0.15))
      slide.toggle()
      for (let i = 0; i < hz; i++) {
        live.door.position.x = doorCenter(slide.step(dt, doorLimit(x), 1))
        const previous = eye.z
        eye.z = z
        offset = clearEye(eye, live, true, z, offset, dt)
        assert.ok((previous - eye.z) * face <= (0.034 * 60) / hz + 1e-9, 'eye jumped into the opening')
      }
      assert.equal(eye.z, z)
      assert.equal(offset, null)
    }
})

test('a crouch crossing the switch and breaker clears the protrusions and releases on exit', () => {
  const live = fixture()
  for (const [x, y, z, front] of [
    [2.246, 1.319, -4.9765, -4.967],
    [3.951, 1.13, -4.587, -4.645],
  ]) {
    const eye = new Vector3(x, y, z)
    let offset = clearEye(eye, live, false, z, null, 1 / 60)
    assert.ok(eye.z - front >= 0.136)
    for (let i = 1; i <= 60; i++) {
      eye.set(x, y, z + i * 0.01)
      offset = clearEye(eye, live, false, eye.z, offset, 1 / 60)
      assert.ok(eye.z - front >= 0.136)
    }
    assert.equal(offset, null)
  }
})

test('the adjacent cabinet does not push the eye during a sideways pass across the switch', () => {
  const live = fixture()
  const isolated = { ...live, panel: null }
  for (const [x, z] of [
    [2.246, -4.9765],
    [2.314, -4.9765],
    [2.384, -4.9765],
    [2.37, -4.94],
  ]) {
    const eye = new Vector3(x, 1.58, z)
    const expected = eye.clone()
    clearEye(expected, isolated, false, z, null, 1 / 60)
    clearEye(eye, live, false, z, null, 1 / 60)
    assert.equal(eye.z, expected.z, 'side face pushed the eye at ' + x)
    assert.ok(eye.z - z < 0.058)
  }
})

test('the raised lantern clears the vertical door strip and its screw on a narrow zoom', () => {
  const live = fixture()
  live.door.position.x = doorCenter(0.22)
  // Traces from the 41 degree, 9:21 crouch transition. Each ray runs from
  // the corrected eye to an actual guard vertex that used to cross a screw.
  for (const [x, z, vertex] of [
    [1.01908, -5.030619, [1.011696, 1.751963, -5.276605]],
    [1.11908, -5.050564, [1.004728, 1.753772, -5.27011]],
  ]) {
    const eye = new Vector3(x, 1.46, z)
    const travel = new Vector3(...vertex).sub(eye)
    const scale = hardwareClearance(eye, live, travel)
    assert.ok(scale > 0.8 && scale < 1, 'unbounded guard at ' + x)
    const tip = eye.clone().addScaledVector(travel, scale)
    assert.ok(tip.z > SLIDE.depth + 0.133 + 0.009, 'screw clearance at ' + x)
  }
})

test('mounted lens, lid and lantern guard clear both metal and the camera near plane', () => {
  const live = fixture(),
    world = new SpatialWorld()
  const camera = new PerspectiveCamera(74, 16 / 9, 0.028, 49)
  const lab = { live, world, camera, targets: [] }
  const points = {
    torch: [
      [0, 0, -0.17],
      [-0.045, 0, -0.158],
      [0.045, 0, -0.158],
      [0, 0.045, -0.158],
      [0, -0.045, -0.158],
    ],
    lighter: [
      [0.005, 0.066, 0],
      [-0.071, 0.056, 0.0105],
      [0.028, 0.019, 0.0105],
    ],
    lantern: [
      [0, -0.021, 0],
      [-0.074, -0.065, 0],
      [0.074, -0.065, 0],
      [0, 0.071, 0.05],
      [0, -0.146, 0.074],
    ],
  }
  for (const [face, key] of [
    [1, false],
    [1, true],
    [-1, true],
  ]) {
    live.key.visible = key
    const z = SLIDE.depth + (face > 0 ? 0.345 : -0.349)
    camera.position.set(SLIDE.center + face * SLIDE.wheel, 1.048, z)
    clearEye(camera.position, live, key, z, null, 1 / 60)
    const front = face === 1 && key ? 0.5432 : 0.366
    for (const [fov, aspect] of [
      [41, 16 / 9],
      [74, 16 / 9],
      [83, 390 / 844],
      [99, 21 / 9],
    ]) {
      camera.fov = fov
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      camera.rotation.set(0, face === 1 ? 0 : Math.PI, 0, 'YXZ')
      camera.updateMatrixWorld()
      for (const [id, samples] of Object.entries(points)) {
        const space = new CarryClearance()
        space.update(1 / 60, lab)
        const pivot = new Group()
        frameTool(pivot, id, camera, space.near, 0, 0, space)
        space.fit(lab, pivot.position, id)
        if (id === 'torch') {
          const axis = new Vector3(0, 0, -1)
          const target = axis
            .clone()
            .multiplyScalar(Math.max(0.125, space.beam))
            .addScaledVector(pivot.position, -space.scale)
          if (target.z < 0) pivot.quaternion.setFromUnitVectors(axis, target.normalize())
        }
        for (const sample of samples) {
          const p = pivot.localToWorld(new Vector3(...sample)).multiplyScalar(space.scale)
          assert.ok(-p.z > camera.near + 0.002, id + ' clipped at ' + fov)
          camera.localToWorld(p)
          assert.ok((p.z - SLIDE.depth) * face - front > 0.009, id + ' intersects metal at ' + fov)
        }
      }
    }
  }
})
