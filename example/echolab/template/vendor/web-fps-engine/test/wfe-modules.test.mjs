/**
 * WFE module tests (pure Node `node:test`, headless — no browser, no GPU, no AudioContext).
 *
 * The modules are bundled straight from `src/` with esbuild (three stays external, so this file and the bundle
 * share one `three` instance). That keeps the suite independent of which entries `dist/` currently exports.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import * as THREE from 'three/webgpu'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'node_modules', '.cache', 'wfe-test')
const outfile = path.join(outDir, 'wfe-modules.bundle.mjs')
fs.mkdirSync(outDir, { recursive: true })

await build({
  stdin: {
    contents: `
      export * from './src/scene/EntityBus.ts'
      export * from './src/scene/SceneBuilder.ts'
      export * from './src/lighting/LightStyle.ts'
      export * from './src/lighting/LightRig.ts'
      export * from './src/motion/index.ts'
      export * from './src/items/index.ts'
      export * from './src/library/index.ts'
      export { SpatialWorld, MASK_SOLID, MASK_SIGHT, MASK_DOOR } from './src/world/SpatialWorld.ts'
    `,
    resolveDir: root,
    loader: 'ts',
    sourcefile: 'wfe-modules-entry.ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  outfile,
  external: ['three', 'three/*'],
  logLevel: 'error',
})

const W = await import(pathToFileURL(outfile).href)

// ------------------------------------------------------------------------------------------------- helpers

function fakeSounds() {
  const played = []
  return { played, play: (name, o) => (played.push({ name, ...(o ?? {}) }), null) }
}

function lookAtDir(eye, p) {
  const d = new THREE.Vector3(p.x - eye.x, p.y - eye.y, p.z - eye.z)
  return d.normalize()
}

function finite(n) {
  return typeof n === 'number' && Number.isFinite(n)
}

// ================================================================================================= scene

test('EntityBus: immediate, delayed, once, tag selectors, listeners and serialize round-trip', () => {
  const bus = new W.EntityBus()
  const log = []
  bus.register({ id: 'door_a', tags: ['doors'], actions: { Open: (arg) => log.push(['a', arg]) } })
  bus.register({ id: 'door_b', tags: ['doors'], actions: { Open: (arg) => log.push(['b', arg]) } })
  bus.connect('btn', 'OnPressed', '@doors', 'Open', { arg: 'fast' })
  bus.connect('btn', 'OnPressed', 'door_a', 'Open', { delay: 0.5, once: true })
  let heard = 0
  bus.on('btn', 'OnPressed', () => heard++)

  assert.equal(bus.fire('btn', 'OnPressed', 'x'), 2)
  assert.deepEqual(log, [
    ['a', 'fast'],
    ['b', 'fast'],
  ])
  assert.equal(bus.pendingCount, 1)
  bus.update(0.25)
  assert.equal(log.length, 2)
  const saved = bus.serialize()
  bus.update(0.3)
  assert.deepEqual(log[2], ['a', 'x'])
  bus.fire('btn', 'OnPressed')
  assert.equal(bus.pendingCount, 0, 'once connection is spent')
  assert.equal(heard, 2)

  // Restore the snapshot taken while the delayed input was pending.
  bus.deserialize(saved)
  assert.equal(bus.pendingCount, 1)
  assert.deepEqual(bus.resolve('door*').sort(), ['door_a', 'door_b'])
})

test('SceneBuilder: rooms with doorways, library materials as MaterialSource, surfaces and triggers', () => {
  const scene = new THREE.Scene()
  const world = new W.SpatialWorld()
  const bus = new W.EntityBus()
  const lib = W.createMaterialLibrary(3, { size: 16 })
  const sb = new W.SceneBuilder({ scene, world, bus, materials: lib })
  const room = sb.addRoom({
    id: 'lab',
    x: 0,
    z: 0,
    w: 6,
    d: 6,
    h: 3,
    floorMaterial: 'ceramic_tile',
    wallMaterial: 'plaster_aged',
    ceilingMaterial: 'concrete',
    doors: [{ wall: 'north', width: 1.2 }],
    zone: true,
  })
  assert.ok(room.brushes.length >= 6)
  assert.equal(room.openings.length, 1)
  assert.equal(sb.querySurface(0.5, 0.05, 0.5), 'tile')
  assert.equal(room.brushes.find((b) => b.id === 'lab:floor').mesh.material, lib.get('ceramic_tile'))
  const uv = room.brushes[0].mesh.geometry.getAttribute('uv')
  assert.ok(uv && uv.count > 0)

  let entered = 0
  bus.connect('t1', 'OnTrigger', '!self', 'FireUser1')
  bus.on('t1', 'OnUser1', () => entered++)
  sb.addTrigger({ id: 't1', min: [-1, 0, -1], max: [1, 2, 1] })
  sb.update(0.016, { x: 0, y: 1.6, z: 0 })
  assert.equal(entered, 1)
  assert.equal(sb.currentZone?.id, 'lab')
  sb.dispose()
  lib.dispose()
})

// ================================================================================================= lighting

test('LightStyle: letter mapping, presets, smooth sampling and period', () => {
  assert.equal(W.lightStyleLetter('a'), 0)
  assert.equal(W.lightStyleLetter('m'), 1)
  assert.equal(W.lightStyleLetter('z'), 2)
  assert.equal(W.sampleLightStyle('am', 0.15, 10, false), 1)
  assert.ok(Math.abs(W.sampleLightStyle('am', 0.05, 10, true) - 0.5) < 1e-6)
  const ls = new W.LightStyle('strobe')
  assert.ok(ls.period > 0)
  for (let t = 0; t < 3; t += 0.07) {
    const v = ls.sample(t)
    assert.ok(v >= 0 && v <= 2)
  }
  assert.throws(() => W.lightStyleLetter('A'))
})

test('LightRig: distance budget caps visible lights and emissive follows style/power', () => {
  const rig = new W.LightRig({ maxActiveLights: 2 })
  const mats = []
  for (let i = 0; i < 4; i++) {
    const l = new THREE.PointLight(0xffffff, 5, 10)
    l.position.set(i * 4, 2, 0)
    const m = new THREE.MeshStandardNodeMaterial({ emissive: 0xffffff, emissiveIntensity: 2 })
    mats.push(m)
    rig.add({ light: l, id: `l${i}`, emissive: m })
  }
  for (let f = 0; f < 120; f++) rig.update(1 / 60, f / 60, { x: 0, y: 1.6, z: 0 })
  assert.ok(rig.visibleCount <= 2)
  assert.ok(rig.get('l0').light.visible)
  rig.setOn('l3', false)
  for (let f = 0; f < 60; f++) rig.update(1 / 60, 2 + f / 60, { x: 0, y: 1.6, z: 0 })
  assert.ok(mats[3].emissiveIntensity < 0.05, 'switched-off fixture stops glowing')
  assert.ok(mats[1].emissiveIntensity > 1.5, 'far fixtures keep glowing outside the budget')
})

// ================================================================================================= motion

test('CameraRig: stride footsteps, crouch damping, impulses and finite pose', () => {
  const cam = new THREE.PerspectiveCamera(75, 1, 0.05, 100)
  let steps = 0
  const rig = new W.CameraRig(cam, { onFootstep: () => steps++ })
  const input = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: -2.3, grounded: true, crouch: false }
  for (let i = 0; i < 120; i++) {
    input.z += input.vz / 60
    rig.update(1 / 60, input, i / 60)
  }
  assert.ok(steps >= 4 && steps <= 7, `~2 s walk at 2.3 m/s should take ~5 steps, got ${steps}`)
  const standY = cam.position.y
  input.vz = 0
  input.crouch = true
  for (let i = 0; i < 90; i++) rig.update(1 / 60, input, 2 + i / 60)
  assert.ok(cam.position.y < standY - 0.4, 'crouch lowers the eye')
  const q0 = cam.quaternion.clone()
  rig.punch(4, 0, 0)
  for (let i = 0; i < 6; i++) rig.update(1 / 60, input, 4 + i / 60)
  assert.ok(cam.quaternion.angleTo(q0) > 0.01, 'impulse rotates the view')
  for (let i = 0; i < 240; i++) rig.update(1 / 60, input, 5 + i / 60)
  assert.ok(cam.quaternion.angleTo(q0) < 0.01, 'impulse spring settles')
  for (const v of [cam.position.x, cam.position.y, cam.position.z, cam.fov]) assert.ok(finite(v))
})

test('ViewModel: equip spring reaches ready, holster callback fires', () => {
  const vm = new W.ViewModel()
  const model = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.3), new THREE.MeshBasicNodeMaterial())
  vm.equip(model)
  for (let i = 0; i < 120; i++) vm.update(1 / 60, { lookDx: 0.002, speed: 2, bobPhase: i * 0.1, bobWeight: 1 })
  assert.ok(vm.isReady)
  let done = false
  vm.holster(() => (done = true))
  for (let i = 0; i < 180; i++) vm.update(1 / 60, {})
  assert.ok(done)
  for (const v of [vm.pivot.position.x, vm.pivot.position.y, vm.pivot.position.z]) assert.ok(finite(v))
})

test('SequencePlayer: keyed camera path moves the camera and fires Entity I/O events', () => {
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 100)
  const bus = new W.EntityBus()
  let opened = 0
  bus.register({ id: 'gate', actions: { Open: () => opened++ } })
  const seq = new W.SequencePlayer(cam, { bus })
  seq.play({
    id: 'intro',
    blendIn: 0,
    blendOut: 0,
    keys: [
      { time: 0, pos: [0, 1.6, 0], lookAt: [0, 1.6, -5] },
      { time: 1, pos: [0, 1.6, -3], lookAt: [0, 1.6, -8], ease: 'smooth' },
    ],
    events: [{ time: 0.5, type: 'fire', target: 'gate', action: 'Open' }],
  })
  assert.ok(seq.isPlaying)
  for (let i = 0; i < 90 && seq.isPlaying; i++) {
    seq.update(1 / 60)
    bus.update(1 / 60)
  }
  assert.equal(opened, 1)
  assert.ok(cam.position.z < -1, `camera followed the path (z=${cam.position.z})`)
  assert.equal(W.applyEase('linear', 0.25), 0.25)
})

// ================================================================================================= items

test('Inventory: stacks, equip, documents and serialize round-trip', () => {
  const inv = new W.Inventory({
    items: [
      { id: 'fuse', name: 'Fuse', category: 'consumable' },
      { id: 'wrench', name: 'Wrench', category: 'tool' },
    ],
  })
  const changes = []
  inv.onChange((c) => changes.push(c.type))
  inv.add('fuse', 3)
  inv.add('wrench')
  assert.equal(inv.count('fuse'), 3)
  assert.equal(inv.remove('fuse', 1), 1)
  assert.ok(inv.has('fuse', 2) && !inv.has('fuse', 3))
  assert.ok(inv.equip('wrench'))
  assert.equal(inv.activeId, 'wrench')
  inv.addDocument({ id: 'memo', title: 'Memo', body: 'Shift change at 0600.' })
  const state = JSON.parse(JSON.stringify(inv.serialize()))
  const inv2 = new W.Inventory({ items: [...inv.defs.values()] })
  inv2.deserialize(state)
  assert.equal(inv2.count('fuse'), 2)
  assert.ok(inv2.hasDocument('memo'))
  assert.ok(changes.includes('add') && changes.includes('remove'))
})

test('CarryController: picks up a registered object, follows the hold point, drops it', () => {
  const world = new W.SpatialWorld()
  world.addAABB(-10, -1, -10, 10, 0, 10)
  const carry = new W.CarryController({ world })
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshBasicNodeMaterial())
  box.position.set(0, 1.2, -1.2)
  box.updateMatrixWorld()
  carry.register(box, { mass: 2 })
  const eye = new THREE.Vector3(0, 1.6, 0)
  const dir = lookAtDir(eye, box.position)
  const h = carry.pick(eye, dir)
  assert.ok(h, 'object is in reach')
  carry.pickup(h, eye)
  assert.ok(carry.isHolding)
  const fwd = new THREE.Vector3(0, 0, -1)
  for (let i = 0; i < 90; i++) carry.update(1 / 60, eye, fwd)
  assert.ok(Math.abs(box.position.x) < 0.1 && box.position.z < -0.5, 'object follows the hold point')
  carry.drop()
  assert.ok(!carry.isHolding)
})

test('InteractionSystem: hover, missing-item denial, hold-to-use and OnUse output', () => {
  const world = new W.SpatialWorld()
  const bus = new W.EntityBus()
  const inv = new W.Inventory({ items: [{ id: 'keycard', name: 'Keycard', category: 'key' }] })
  const denied = []
  const sys = new W.InteractionSystem({ world, bus, inventory: inv, cooldown: 0, onDenied: (_t, r) => denied.push(r) })
  let used = 0
  sys.add({ id: 'reader', x: 0, y: 1.5, z: -1.5, requiresItem: 'keycard', prompt: 'Swipe', holdTime: 0.3, onUse: () => used++ })
  let outputs = 0
  bus.on('reader', 'OnUse', () => outputs++)
  const eye = { x: 0, y: 1.6, z: 0 }
  const dir = lookAtDir(eye, { x: 0, y: 1.5, z: -1.5 })
  sys.update(1 / 60, eye, dir, false)
  assert.equal(sys.hovered?.id, 'reader')
  sys.update(1 / 60, eye, dir, true)
  assert.deepEqual(denied, ['missing_item'])
  inv.add('keycard')
  sys.update(1 / 60, eye, dir, false)
  for (let i = 0; i < 30; i++) sys.update(1 / 60, eye, dir, true)
  assert.equal(used, 1)
  assert.equal(outputs, 1)
})

// ================================================================================================= library

test('materials: 18 TSL PBR materials with surfaces, signature nodes and DataTexture fallback', () => {
  assert.equal(typeof globalThis.document, 'undefined', 'headless')
  const lib = W.createMaterialLibrary(42, { size: 32 })
  const expected = [
    'concrete',
    'concrete_grime',
    'plaster_aged',
    'ceramic_tile',
    'rusted_steel',
    'brushed_metal',
    'hazard_stripe',
    'aged_wood',
    'asphalt_wet',
    'industrial_glass',
    'emissive_tube',
    'cardboard_paper',
    'polished_marble',
    'terrazzo_floor',
    'shutter_metal',
    'mall_wood',
    'cinema_carpet',
    'parking_concrete',
  ]
  assert.deepEqual([...lib.names], expected)
  for (const name of expected) {
    const m = lib.get(name)
    assert.ok(m.isMeshStandardNodeMaterial, `${name} is a node material`)
    assert.equal(typeof m.userData.surface, 'string')
    assert.ok(m.userData.wfeSignature, `${name} carries the WFE signature`)
    assert.ok(m.colorNode && m.roughnessNode, `${name} has TSL color/roughness nodes`)
    assert.ok(m.map instanceof THREE.DataTexture, `${name} falls back to DataTexture headless`)
    assert.ok(m.normalMap && m.roughnessMap && m.metalnessMap)
    assert.equal(m.map.wrapS, THREE.RepeatWrapping)
  }
  assert.equal(lib.get('ceramic_tile').userData.surface, 'tile')
  assert.equal(lib.get('rusted_steel').userData.surface, 'metal')
  assert.equal(lib.get('aged_wood').userData.surface, 'wood')
  assert.ok(lib.get('industrial_glass').transparent)
  assert.ok(lib.get('emissive_tube').emissiveIntensity > 1)
  assert.throws(() => lib.get('marble'))
  // Weathering uniforms are shared, live-tunable TSL uniforms.
  assert.equal(lib.weathering.height.value, 0.45)
  lib.weathering.height.value = 0.6
  assert.equal(lib.weathering.height.value, 0.6)
  // Instances share textures but not emissive state.
  const inst = lib.instance('emissive_tube', { emissiveIntensity: 0.5 })
  assert.notEqual(inst, lib.get('emissive_tube'))
  assert.equal(inst.map, lib.get('emissive_tube').map)
  assert.equal(inst.emissiveIntensity, 0.5)
  lib.dispose()
})

test('materials: procedural pixels are deterministic, seeded, tileable-sized and in range', () => {
  for (const name of W.MATERIAL_NAMES) {
    const a = W.generateMaterialPixels(name, 32, 9)
    const b = W.generateMaterialPixels(name, 32, 9)
    assert.deepEqual(a.albedo, b.albedo, `${name} deterministic`)
    assert.equal(a.albedo.length, 32 * 32 * 4)
    // Not a flat color.
    let min = 255
    let max = 0
    for (let i = 0; i < a.albedo.length; i += 4) {
      min = Math.min(min, a.albedo[i + 1])
      max = Math.max(max, a.albedo[i + 1])
    }
    assert.ok(max - min >= 3, `${name} has visible variation (${min}..${max})`)
    // Normals point outward (blue channel > 0.5).
    for (let i = 0; i < a.normal.length; i += 4) assert.ok(a.normal[i + 2] >= 127)
  }
  const s1 = W.generateMaterialPixels('concrete', 32, 1)
  const s2 = W.generateMaterialPixels('concrete', 32, 2)
  assert.notDeepEqual(s1.albedo, s2.albedo, 'seed changes the pattern')
})

test('sfx: every preset & variant is finite, bounded [-1,1], non-silent and deterministic', () => {
  const sr = 22050
  assert.equal(W.SFX_PRESETS.length, 26)
  for (const p of W.SFX_PRESETS) {
    const info = W.SFX_INFO[p]
    for (let v = 0; v < info.variants; v++) {
      const s = W.generateSfxSamples(p, sr, v)
      assert.ok(s instanceof Float32Array)
      assert.ok(s.length > sr * 0.05, `${p} has length`)
      let peak = 0
      let energy = 0
      for (let i = 0; i < s.length; i++) {
        const x = s[i]
        assert.ok(Number.isFinite(x), `${p}#${v} finite`)
        const ax = Math.abs(x)
        if (ax > peak) peak = ax
        energy += x * x
      }
      const rms = Math.sqrt(energy / s.length)
      assert.ok(peak <= 1 && peak > 0.3, `${p}#${v} peak ${peak}`)
      assert.ok(rms > 1e-3, `${p}#${v} rms ${rms}`)
    }
    assert.deepEqual(W.generateSfxSamples(p, sr, 0), W.generateSfxSamples(p, sr, 0), `${p} deterministic`)
  }
  // Footstep variants differ from each other.
  assert.notDeepEqual(W.generateSfxSamples('footstep_metal', sr, 0), W.generateSfxSamples('footstep_metal', sr, 1))
  // Keypad variants are different notes.
  assert.notDeepEqual(W.generateSfxSamples('ui_keypad', sr, 0), W.generateSfxSamples('ui_keypad', sr, 5))
})

test('sfx: loops are exact-length and wrap seamlessly; surface mapping covers material tags', () => {
  const sr = 24000
  for (const p of ['transformer_hum', 'room_tone']) {
    const info = W.SFX_INFO[p]
    assert.ok(info.loop)
    const s = W.generateSfxSamples(p, sr)
    assert.equal(s.length, Math.round(info.duration * sr))
    // Boundary jump no larger than typical sample-to-sample motion inside the loop.
    let maxStep = 0
    for (let i = 1; i < s.length; i++) maxStep = Math.max(maxStep, Math.abs(s[i] - s[i - 1]))
    assert.ok(Math.abs(s[0] - s[s.length - 1]) <= maxStep * 1.05, `${p} wraps without a click`)
  }
  for (const surface of W.FOOTSTEP_SURFACES) assert.equal(W.footstepPresetFor(surface), `footstep_${surface}`)
  assert.equal(W.footstepPresetFor('plaster'), 'footstep_concrete')
  assert.equal(W.footstepPresetFor('asphalt'), 'footstep_water')
  assert.equal(W.footstepPresetFor(undefined), 'footstep_concrete')
  const lib = W.createMaterialLibrary(1, { size: 8 })
  for (const n of lib.names) assert.ok(W.SFX_PRESETS.includes(W.footstepPresetFor(lib.surfaceOf(n))))
  lib.dispose()
})

test('SoundLibrary: caches buffers, rotates variants and routes through an AudioEngine', () => {
  const created = []
  const ctx = {
    sampleRate: 8000,
    currentTime: 0,
    createBuffer(ch, len, rate) {
      const data = new Float32Array(len)
      const b = { numberOfChannels: ch, length: len, sampleRate: rate, getChannelData: () => data }
      created.push(b)
      return b
    },
  }
  const plays = []
  const loops = []
  const engine = {
    ctx,
    play: (buf, o) => (plays.push({ buf, o }), { id: plays.length }),
    loop: (id, buf, o) => (loops.push({ id, buf, o }), { id }),
    stopLoop: () => {},
  }
  const sl = new W.SoundLibrary(engine, { seed: 3 })
  const variants = new Set()
  for (let i = 0; i < 6; i++) {
    sl.play('footstep_concrete')
    variants.add(plays[plays.length - 1].buf)
  }
  assert.ok(variants.size >= 2, 'variants rotate')
  for (let i = 1; i < plays.length; i++) assert.notEqual(plays[i].buf, plays[i - 1].buf, 'no immediate repeats')
  assert.ok(created.length <= 3, 'buffers are cached per variant')
  sl.footstep('metal', { at: { x: 1, y: 0, z: 2 }, weight: 1.2 })
  assert.deepEqual(plays.at(-1).o.at, { x: 1, y: 0, z: 2 })
  sl.loop('hum', 'transformer_hum', { at: { x: 0, y: 3, z: 0 } })
  assert.equal(loops[0].o.bus, 'ambience')
  for (const p of plays) assert.ok(p.o.rate > 0.9 && p.o.rate < 1.1)
})

test('prefabs: doors, light fixtures, switches and all props wire into world, bus, interactions & rig', () => {
  const scene = new THREE.Scene()
  const world = new W.SpatialWorld()
  const bus = new W.EntityBus()
  const inventory = new W.Inventory()
  const interactions = new W.InteractionSystem({ world, bus, inventory, cooldown: 0 })
  const lights = new W.LightRig({ maxActiveLights: 4 })
  const sounds = fakeSounds()
  const materials = W.createMaterialLibrary(5, { size: 16 })
  const kit = new W.PrefabKit({ materials, parent: scene, world, bus, interactions, inventory, lights, sounds })
  const step = (n = 1, dt = 1 / 60) => {
    for (let i = 0; i < n; i++) {
      kit.update(dt)
      bus.update(dt)
    }
  }

  // --- door: locked by keycard, unlocked by a picked-up keycard prop -------------------------------------
  let slams = 0
  const door = kit.door({ id: 'door_lab', x: 0, z: -3, requiresItem: 'keycard', onSlam: () => slams++ })
  assert.ok(door.leafCollider >= 0 && world.colliders[door.leafCollider].enabled)
  assert.equal(world.colliders[door.leafCollider].tag, 'metal')
  const eye = { x: 0, y: 1.6, z: -1.2 }
  const toDoor = lookAtDir(eye, interactions.get('door_lab').use)
  interactions.update(1 / 60, eye, toDoor, false)
  assert.equal(interactions.hovered?.id, 'door_lab')
  interactions.update(1 / 60, eye, toDoor, true)
  assert.ok(sounds.played.some((s) => s.name === 'ui_locked'), 'locked feedback is the detent thud')
  assert.ok(!door.isOpen)

  const card = kit.prop('keycard', { id: 'card1', x: 2, y: 0.8, z: 0 })
  assert.ok(card.interactive)
  bus.input('card1', 'Collect')
  assert.ok(inventory.has('keycard'))
  assert.ok(card.state.collected && !card.group.visible)
  assert.ok(sounds.played.some((s) => s.name === 'ui_pickup'))

  let fullyOpen = 0
  bus.on('door_lab', 'OnFullyOpen', () => fullyOpen++)
  interactions.update(1 / 60, eye, toDoor, false)
  interactions.update(1 / 60, eye, toDoor, true)
  assert.ok(door.isOpen, 'keycard opens the door')
  step(180)
  assert.equal(fullyOpen, 1)
  assert.ok(!world.colliders[door.leafCollider].enabled, 'open leaf no longer blocks')
  assert.ok(Math.abs(door.pivot.rotation.y) > 1)
  bus.input('door_lab', 'Close')
  step(240)
  assert.ok(world.colliders[door.leafCollider].enabled, 'closed leaf blocks again')
  assert.ok(slams >= 1 && sounds.played.some((s) => s.name === 'door_metal_slam'), 'weighted slam')

  // --- light fixtures + switch wired by tag ------------------------------------------------------------------
  const lampA = kit.light({ id: 'lamp_a', x: 0, y: 3, z: 0, kind: 'tube' })
  const lampB = kit.light({ id: 'lamp_b', x: 3, y: 3, z: 0, kind: 'cage', style: 'flicker_a' })
  kit.light({ id: 'lamp_c', x: -3, y: 3, z: 0, kind: 'pendant' })
  bus.addTag('lamp_a', 'corridor')
  bus.addTag('lamp_b', 'corridor')
  assert.equal(lights.lights.length, 3)
  assert.ok(lampA.rigLight && lampA.diffuser.userData.surface === 'glass')
  const sw = kit.switch({ id: 'sw1', x: 1, z: -2.9, on: true, targets: '@corridor' })
  sw.press()
  assert.equal(sw.on, false)
  assert.equal(lampA.on, false)
  assert.equal(lampB.on, false)
  assert.ok(sounds.played.some((s) => s.name === 'ui_switch'))
  bus.input('sw1', 'TurnOn')
  assert.ok(lampA.on && lampB.on)
  bus.input('lamp_b', 'SetStyle', 'strobe')
  assert.equal(lampB.rigLight.style.name, 'strobe')
  step(30)
  lights.update(1 / 60, 1, { x: 0, y: 1.6, z: 0 })

  // --- every prop kind builds, with meter UVs and colliders where solid ------------------------------------
  for (const kind of W.PROP_KINDS) {
    const before = world.colliders.length
    const p = kit.prop(kind, { x: 5, z: 5, y: kind === 'pipe' ? 2.5 : kind === 'vent' || kind === 'fusebox' ? 1.4 : 0 })
    assert.equal(p.kind, kind)
    let meshes = 0
    p.group.traverse((o) => {
      if (o.isMesh) {
        meshes++
        assert.ok(o.geometry.getAttribute('uv'), `${kind} mesh has UVs`)
        assert.equal(typeof o.userData.surface, 'string')
      }
    })
    assert.ok(meshes >= 1, `${kind} has geometry`)
    const solid = !['keycard', 'clipboard', 'vent'].includes(kind)
    assert.equal(world.colliders.length > before, solid, `${kind} collider registration`)
  }
  const crate = kit.items.find((p) => p.kind === 'crate')
  assert.equal(world.colliders[crate.colliders[0]].tag, 'wood')
  const fuse = kit.items.find((p) => p.kind === 'fusebox')
  bus.input(fuse.id, 'Open')
  step(60)
  assert.ok(fuse.state.open)

  const clip = kit.prop('clipboard', { id: 'clip1', x: 1, y: 0.8, z: 1, document: { title: 'Night log', body: 'Hum at panel 4.' } })
  bus.input('clip1', 'Collect')
  assert.ok(inventory.has('clipboard') && inventory.hasDocument('clip1_doc'))

  kit.dispose()
  assert.equal(scene.children.length, 0, 'dispose removes every prefab group')
  materials.dispose()
})
