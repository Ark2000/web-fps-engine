import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three/webgpu'
import {
  FastBloomNode,
  fastBloom,
  PlanarReflection,
  planarReflectionNode,
  SeamlessLoopSystem,
  generateSfxSamples,
  footstepPresetFor,
  SFX_PRESETS,
} from '../dist/index.js'

test('FastBloomNode instantiates with configurable levels 1..4 and resizes cleanly', () => {
  const dummyTex = new THREE.DataTexture(new Uint8Array(16), 2, 2)
  const b1 = new FastBloomNode(dummyTex, { levels: 1, resolutionScale: 0.25 })
  const b2 = new FastBloomNode(dummyTex, { levels: 2, resolutionScale: 0.25 })
  assert.equal(b1.levels, 1)
  assert.equal(b2.levels, 2)
  b1.setSize(1280, 720)
  b2.setSize(1280, 720)
  assert.ok(b1.getTextureNode())
  assert.ok(b2.getTextureNode())
  const wrapped = fastBloom(dummyTex, { levels: 2 })
  assert.ok(wrapped)
  b1.dispose()
  b2.dispose()
})

test('PlanarReflection resizes, excludes receiver meshes, and builds a TSL reflection node', () => {
  const refl = new PlanarReflection({ planeY: 0, resolutionScale: 0.35, updateEvery: 2 })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicNodeMaterial())
  refl.exclude(floor)
  assert.equal(refl.excludeObjects.length, 1)
  refl.resize(1280, 720)
  assert.equal(refl.target.width, Math.round(1280 * 0.35))
  assert.equal(refl.target.height, Math.round(720 * 0.35))
  const node = planarReflectionNode(refl, { strength: 0.45 })
  assert.ok(node)
  refl.setPlaneY(5.0)
  assert.equal(refl.planeY.value, 5.0)
  refl.dispose()
})

test('SeamlessLoopSystem shifts player cleanly and respects cooldown & maxLoops', () => {
  const loops = new SeamlessLoopSystem()
  let fired = 0
  loops.add({
    id: 'hall-loop',
    min: [-2, 0, -22],
    max: [2, 4, -20],
    offset: [0, 0, 16],
    direction: [0, 0, -1],
    cooldown: 0.5,
    maxLoops: 2,
    onLoop: (c) => {
      fired = c
    },
  })

  const pos = { x: 0, y: 1.6, z: -21 }
  // Walking backward should not trigger
  assert.equal(loops.update(0.016, pos, { x: 0, y: 0, z: 1 }), null)
  assert.equal(pos.z, -21)

  // Walking forward triggers seamless shift
  assert.equal(loops.update(0.016, pos, { x: 0, y: 0, z: -2 }), 'hall-loop')
  assert.equal(pos.z, -5)
  assert.equal(fired, 1)

  // Cooldown blocks immediate retrigger
  pos.z = -21
  assert.equal(loops.update(0.1, pos, { x: 0, y: 0, z: -2 }), null)
  // After cooldown expires, second trigger fires
  assert.equal(loops.update(0.5, pos, { x: 0, y: 0, z: -2 }), 'hall-loop')
  assert.equal(loops.getCount('hall-loop'), 2)

  // maxLoops=2 stops third trigger
  pos.z = -21
  assert.equal(loops.update(1.0, pos, { x: 0, y: 0, z: -2 }), null)
})

test('mall-themed SFX presets are no longer shipped', () => {
  for (const name of ['pa_chime', 'mall_muzak', 'escalator_hum', 'shutter_slam', 'ride_melody']) {
    assert.ok(!SFX_PRESETS.includes(name), `sfx ${name} should be removed`)
  }
  assert.ok(footstepPresetFor('carpet'))
  const buf = generateSfxSamples('hvac_drone', 22050, 0)
  assert.ok(buf.length > 1000)
  let peak = 0
  for (let i = 0; i < buf.length; i++) {
    assert.ok(Number.isFinite(buf[i]))
    peak = Math.max(peak, Math.abs(buf[i]))
  }
  assert.ok(peak > 0.01 && peak <= 1.001, `hvac_drone peak ${peak} out of range`)
})
