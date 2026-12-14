import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three/webgpu'
import {
  FastBloomNode,
  fastBloom,
  PlanarReflection,
  planarReflectionNode,
  LiveMonitor,
  PoseHistory,
  createMonitorMaterial,
  SeamlessLoopSystem,
  Escalator,
  ObservationWatcher,
  SpatialWorld,
  createMaterialLibrary,
  generateSfxSamples,
  footstepPresetFor,
  MATERIAL_NAMES,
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

test('LiveMonitor, PoseHistory, and createMonitorMaterial work cleanly', () => {
  const mon = new LiveMonitor({ width: 256, height: 144, fps: 15 })
  mon.setPose([0, 4, 8], [0, 1.5, 0])
  assert.equal(mon.target.width, 256)
  assert.equal(mon.target.height, 144)

  const { material } = createMonitorMaterial(mon, { scanlines: 0.2, staticAmount: 0.08 })
  assert.ok(material.isNodeMaterial)

  const hist = new PoseHistory(32)
  for (let i = 0; i < 10; i++) hist.push(i * 0.5, i, 1.6, -i * 2, i * 0.1, 0)
  const delayed = hist.sample(4.5, 2.0)
  assert.ok(delayed)
  assert.ok(Math.abs(delayed.time - 2.5) < 0.01)
  assert.equal(delayed.x, 5)
  mon.dispose()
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

test('Escalator reports slope heightAt and smoothly transports rider upward', () => {
  const esc = new Escalator({
    id: 'atrium-up',
    start: [0, 0, 0],
    end: [0, 4.5, -9],
    width: 1.4,
    speed: 1.0,
    stepCount: 20,
  })
  const hMid = esc.heightAt(0, -4.5, 2.2)
  assert.ok(hMid !== null && Math.abs(hMid - 2.25) < 0.05)
  assert.equal(esc.heightAt(5, -4.5, 2.2), null)

  const rider = { x: 0, y: 0.1, z: -0.5 }
  const riding = esc.update(0.5, rider)
  assert.equal(riding, true)
  assert.ok(rider.z < -0.5)
  assert.ok(rider.y > 0.1)
})

test('ObservationWatcher fires onUnwatched only after entity was seen and then looked away', () => {
  const world = new SpatialWorld()
  const watcher = new ObservationWatcher()
  const pos = new THREE.Vector3(0, 0, -8)
  let shifts = 0
  const st = watcher.register({
    id: 'mannequin-1',
    position: pos,
    unwatchedDelay: 0.3,
    onUnwatched: () => {
      shifts++
    },
  })

  const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 100)
  cam.position.set(0, 1.6, 0)
  cam.lookAt(0, 1.35, -8)
  cam.updateMatrixWorld()

  // Looking directly at mannequin
  watcher.update(0.1, cam, world)
  assert.equal(st.watched, true)
  assert.equal(st.everWatched, true)
  assert.equal(shifts, 0)

  // Turn 180 degrees away
  cam.lookAt(0, 1.35, 10)
  cam.updateMatrixWorld()
  watcher.update(0.2, cam, world)
  assert.equal(st.watched, false)
  assert.equal(shifts, 0)

  // Exceed unwatchedDelay -> shift fires once
  watcher.update(0.2, cam, world)
  assert.equal(shifts, 1)

  // Staying turned away doesn't fire repeatedly until re-observed
  watcher.update(1.0, cam, world)
  assert.equal(shifts, 1)
})

test('v0.3.0 mall procedural materials and SFX presets are registered and valid', () => {
  const mallMats = ['polished_marble', 'terrazzo_floor', 'shutter_metal', 'mall_wood', 'cinema_carpet', 'parking_concrete']
  for (const name of mallMats) assert.ok(MATERIAL_NAMES.includes(name), `missing material ${name}`)
  const lib = createMaterialLibrary(2008, { size: 32 })
  for (const name of mallMats) {
    const mat = lib.get(name)
    assert.ok(mat.isNodeMaterial, `${name} should be a NodeMaterial`)
  }
  assert.ok(footstepPresetFor('carpet'))
  lib.dispose()

  const mallSfx = ['pa_chime', 'mall_muzak', 'escalator_hum', 'hvac_drone', 'shutter_slam', 'ride_melody']
  for (const name of mallSfx) {
    assert.ok(SFX_PRESETS.includes(name), `missing sfx ${name}`)
    const buf = generateSfxSamples(name, 22050, 0)
    assert.ok(buf.length > 1000, `${name} should be non-empty`)
    let peak = 0
    for (let i = 0; i < buf.length; i++) {
      assert.ok(Number.isFinite(buf[i]))
      const a = Math.abs(buf[i])
      if (a > peak) peak = a
    }
    assert.ok(peak > 0.01 && peak <= 1.001, `${name} peak ${peak} out of range`)
  }
})
