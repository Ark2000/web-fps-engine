import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, SpotLight, Vector3 } from 'three/webgpu'
import { FlashlightRig } from '../dist/lighting/index.js'

const camera = new PerspectiveCamera()
const ndc = (rig, depth) =>
  new Vector3(0, 0, -depth).applyMatrix4(rig.spot.shadow.camera.projectionMatrix).z

test('flashlight projection retains shadow and cookie-only defaults', () => {
  const shadowed = new FlashlightRig({ camera, castShadow: true })
  assert.equal(shadowed.spot.shadow.camera.near, 0.1)
  assert.equal(shadowed.spot.shadow.bias, -0.0005)
  assert.equal(shadowed.spot.shadow.normalBias, 0)
  assert.ok(Math.abs(ndc(shadowed, 0.1) + 1) < 1e-8)
  const cookie = new FlashlightRig({ camera, cookie: true })
  const native = new SpotLight()
  assert.equal(cookie.spot.shadow.camera.near, native.shadow.camera.near)
  assert.equal(cookie.spot.shadow.bias, native.shadow.bias)
  assert.equal(cookie.spot.castShadow, false)
  cookie.dispose()
  shadowed.dispose()
  native.dispose()
})

test('a close cookie projects both sides of an oblique wall with or without shadows', () => {
  for (const castShadow of [false, true]) {
    const rig = new FlashlightRig({
      camera, castShadow, cookie: true, distance: 16,
      shadowNear: 0.012, shadowBias: -0.000016, shadowNormalBias: 0.006,
    })
    const { spot } = rig
    assert.equal(spot.castShadow, castShadow)
    assert.equal(spot.shadow.bias, -0.000016)
    assert.equal(spot.shadow.normalBias, 0.006)
    assert.ok(ndc(rig, 0.011) < -1)
    assert.ok(ndc(rig, 0.013) > -1)
    rig.update(1 / 60, 0)
    spot.shadow.updateMatrices(spot)
    for (const d of [0.052, 0.098, 0.124]) assert.ok(Math.abs(ndc(rig, d)) < 1)
    assert.ok(ndc(rig, 16.01) > 1)
    rig.dispose()
  }
})

test('invalid projection options fail early and explicit zero bias is preserved', () => {
  const construct = (opts) => new FlashlightRig({ camera, castShadow: true, distance: 4, ...opts })
  for (const shadowNear of [-1, 0, 4, 5, NaN, Infinity])
    assert.throws(() => construct({ shadowNear }), /shadowNear/)
  for (const shadowBias of [Infinity, -Infinity, NaN])
    assert.throws(() => construct({ shadowBias }), /shadowBias/)
  for (const shadowNormalBias of [-0.1, Infinity, NaN])
    assert.throws(() => construct({ shadowNormalBias }), /shadowNormalBias/)
  const rig = construct({ shadowBias: 0, shadowNormalBias: 0 })
  assert.equal(rig.spot.shadow.bias, 0)
  assert.equal(rig.spot.shadow.normalBias, 0)
  rig.dispose()
})
