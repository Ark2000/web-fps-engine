// Pure Node tests for the high-level gameplay subsystems: scene/, lighting/, motion/, items/.
// Bundles the TypeScript sources with esbuild (three external) into tmp/, so no `dist/` build is required.
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import * as THREE from 'three/webgpu'

const root = path.resolve(import.meta.dirname, '..')
const outDir = path.join(root, 'tmp', 'source-modules-test')
const SRC_DIRS = ['scene', 'lighting', 'motion', 'items']

/** @type {any} */ let M

before(async () => {
  fs.mkdirSync(outDir, { recursive: true })
  const outfile = path.join(outDir, `bundle-${process.pid}.mjs`)
  await build({
    stdin: {
      contents: [
        `export * from './src/scene/index.ts'`,
        `export * from './src/lighting/index.ts'`,
        `export * from './src/motion/index.ts'`,
        `export * from './src/items/index.ts'`,
        `export { SpatialWorld, MASK_SOLID, MASK_SIGHT, MASK_ALL } from './src/world/SpatialWorld.ts'`,
        `export { PhysicsWorld } from './src/plugins/physics/PhysicsWorld.ts'`,
      ].join('\n'),
      resolveDir: root,
      loader: 'ts',
      sourcefile: 'source-modules-entry.ts',
    },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['three', 'three/*'],
    logLevel: 'silent',
  })
  M = await import(pathToFileURL(outfile).href)
  fs.rmSync(outfile, { force: true })
})

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} expected ${b} ±${eps}, got ${a}`)

// ================================================================================================ source hygiene

test('subsystems are TSL/node-material only (no GLSL ShaderMaterial / onBeforeCompile) and import three/webgpu', () => {
  for (const dir of SRC_DIRS) {
    for (const f of fs.readdirSync(path.join(root, 'src', dir))) {
      const raw = fs.readFileSync(path.join(root, 'src', dir, f), 'utf8')
      const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '') // code only
      assert.ok(!/ShaderMaterial|RawShaderMaterial|onBeforeCompile|gl_FragColor/.test(src), `${dir}/${f} uses GLSL`)
      assert.ok(!/from 'three'$/m.test(src) && !/from 'three'\s*$/m.test(src), `${dir}/${f} imports bare 'three'`)
      assert.ok(!/setTimeout|setInterval|requestPointerLock/.test(src), `${dir}/${f} uses wall-clock timers / pointer lock`)
    }
  }
})

// ================================================================================================ EntityBus

test('EntityBus: immediate + delayed I/O on the deterministic bus clock, arg override, sender', () => {
  const bus = new M.EntityBus()
  const log = []
  bus.register({ id: 'door', actions: { Open: (arg, sender) => log.push(['Open', arg, sender, bus.time]) } })
  bus.register({ id: 'button' })
  bus.connect('button', 'OnPressed', 'door', 'Open')
  bus.connect('button', 'OnPressed', 'door', 'Open', { delay: 0.5, arg: 'late' })
  assert.equal(bus.fire('button', 'OnPressed', 'now'), 2)
  assert.deepEqual(log, [['Open', 'now', 'button', 0]])
  assert.equal(bus.pendingCount, 1)
  bus.update(0.25)
  assert.equal(log.length, 1, 'delayed input must not fire early')
  bus.update(0.25)
  assert.equal(log.length, 2)
  assert.equal(log[1][1], 'late', 'connection arg overrides fire arg')
  near(log[1][3], 0.5, 1e-9)
})

test('EntityBus: @tag, prefix*, !self, !caller targets; once connections; reset re-arms', () => {
  const bus = new M.EntityBus()
  const hits = []
  for (const id of ['lamp_1', 'lamp_2', 'lamp_3']) {
    bus.register({ id, tags: id === 'lamp_3' ? ['other'] : ['alarm'], actions: { TurnOn: () => hits.push(id) } })
  }
  bus.register({ id: 'relay', actions: { Ping: () => hits.push('relay:ping') } })
  bus.register({ id: 'player', actions: { Hurt: () => hits.push('player:hurt') } })
  bus.connect('relay', 'OnA', '@alarm', 'TurnOn')
  bus.connect('relay', 'OnB', 'lamp_*', 'TurnOn', { once: true })
  bus.connect('relay', 'OnC', '!self', 'Ping')
  bus.connect('relay', 'OnD', '!caller', 'Hurt')
  bus.fire('relay', 'OnA')
  assert.deepEqual(hits.splice(0), ['lamp_1', 'lamp_2'])
  bus.fire('relay', 'OnB')
  bus.fire('relay', 'OnB')
  assert.deepEqual(hits.splice(0), ['lamp_1', 'lamp_2', 'lamp_3'], 'once connection fires a single time')
  bus.fire('relay', 'OnC')
  bus.fire('relay', 'OnD', undefined, 'player')
  assert.deepEqual(hits.splice(0), ['relay:ping', 'player:hurt'])
  bus.reset()
  bus.fire('relay', 'OnB')
  assert.equal(hits.length, 3, 'reset re-arms once connections')
})

test('EntityBus: built-in Enable/Disable/FireUser, listeners, loop guard, missing-target hook', () => {
  const missing = []
  const bus = new M.EntityBus({ maxDepth: 16, onMissing: (t, a) => missing.push(`${t}.${a}`) })
  let n = 0
  bus.register({ id: 'a', actions: { Count: () => n++ } })
  bus.connect('a', 'OnUser1', 'a', 'Count')
  bus.input('a', 'FireUser1')
  assert.equal(n, 1)
  bus.input('a', 'Disable')
  bus.input('a', 'Count')
  assert.equal(n, 1, 'disabled entity ignores inputs')
  bus.input('a', 'Enable')
  bus.input('a', 'Count')
  assert.equal(n, 2)
  // Infinite loop a.OnLoop -> a.FireUser2 -> OnUser2 -> Trigger... must terminate.
  bus.register({ id: 'loop' })
  bus.connect('loop', 'OnTrigger', 'loop', 'Trigger')
  bus.input('loop', 'Trigger')
  const heard = []
  const off = bus.on('a', 'OnCustom', (arg) => heard.push(arg))
  bus.fire('a', 'OnCustom', 7)
  off()
  bus.fire('a', 'OnCustom', 8)
  assert.deepEqual(heard, [7])
  bus.connect('a', 'OnTypo', 'nonexistent', 'Open')
  bus.fire('a', 'OnTypo')
  assert.deepEqual(missing, ['nonexistent.Open'])
})

test('EntityBus: serialize/deserialize restores pending queue, spent once-connections and disabled entities', () => {
  const wire = (bus, log) => {
    bus.register({ id: 'tgt', actions: { Go: (arg) => log.push(arg) } })
    bus.register({ id: 'src' })
    bus.connect('src', 'Out', 'tgt', 'Go', { delay: 2, arg: 'delayed' })
    bus.connect('src', 'Once', 'tgt', 'Go', { once: true, arg: 'once' })
  }
  const logA = []
  const a = new M.EntityBus()
  wire(a, logA)
  a.fire('src', 'Out')
  a.fire('src', 'Once')
  a.update(1)
  const state = JSON.parse(JSON.stringify(a.serialize()))
  const logB = []
  const b = new M.EntityBus()
  wire(b, logB)
  b.deserialize(state)
  b.fire('src', 'Once')
  assert.deepEqual(logB, [], 'spent once connection stays spent after load')
  b.update(0.9)
  assert.deepEqual(logB, [])
  b.update(0.2)
  assert.deepEqual(logB, ['delayed'], 'pending delayed input survives save/load')
})

// ================================================================================================ SceneBuilder

function makeBuilder(extra = {}) {
  const scene = new THREE.Scene()
  const world = new M.SpatialWorld({ cell: 2 })
  const bus = new M.EntityBus()
  const sb = new M.SceneBuilder({ scene, world, bus, ...extra })
  return { scene, world, bus, sb }
}

test('SceneBuilder.addRoom: floor/ceiling/walls with doorway, colliders, surface tags, passable opening', () => {
  const { world, sb } = makeBuilder()
  const room = sb.addRoom({
    id: 'lab',
    x: 0,
    z: 0,
    w: 6,
    d: 4,
    h: 3,
    floorSurface: 'tile',
    wallSurface: 'concrete',
    doors: [{ wall: 'north', offset: 1, width: 1.2, height: 2.2 }],
  })
  // floor + ceiling + north (2 segments + lintel) + south + east + west
  assert.equal(room.brushes.length, 2 + 3 + 3)
  assert.equal(room.openings.length, 1)
  near(room.openings[0].x, 1, 1e-9)
  near(room.openings[0].z, -2.1, 1e-9)
  for (const b of room.brushes) assert.ok(b.colliderId >= 0)
  assert.equal(sb.querySurface(0, 0, 0), 'tile')
  // Walking north through the doorway (x=1) succeeds; walking north elsewhere (x=-1.5) is blocked.
  const p = { x: 1, y: 0, z: 0 }
  world.move(p, 0, -4, 0.24)
  assert.ok(p.z < -2.5, `player should pass the doorway, z=${p.z}`)
  const q = { x: -1.5, y: 0, z: 0 }
  world.move(q, 0, -4, 0.24)
  assert.ok(q.z > -2, `wall should block, z=${q.z}`)
  // Lintel exists above the door.
  const lintel = room.brushes.find((b) => b.min.y >= 2.19 && b.id.includes('north'))
  assert.ok(lintel, 'lintel brush above doorway')
})

test('SceneBuilder brushes use world-meter UVs that tile seamlessly across adjacent brushes', () => {
  const { sb } = makeBuilder()
  const a = sb.addBox({ x: 1, y: -0.1, z: 0, w: 2, h: 0.2, d: 2 })
  const b = sb.addBox({ x: 3, y: -0.1, z: 0, w: 2, h: 0.2, d: 2 })
  const topU = (brush) => {
    const g = brush.mesh.geometry
    const pos = g.getAttribute('position')
    const nor = g.getAttribute('normal')
    const uv = g.getAttribute('uv')
    const us = []
    for (let i = 0; i < pos.count; i++) if (nor.getY(i) > 0.9) us.push([pos.getX(i) + brush.mesh.position.x, uv.getX(i)])
    return us
  }
  for (const [wx, u] of [...topU(a), ...topU(b)]) near(u, wx, 1e-6, 'u == world x (meters)')
  // Shared seam at x=2 has identical u on both brushes.
  const seamA = topU(a).filter(([wx]) => Math.abs(wx - 2) < 1e-6)
  const seamB = topU(b).filter(([wx]) => Math.abs(wx - 2) < 1e-6)
  assert.ok(seamA.length && seamB.length)
  near(seamA[0][1], seamB[0][1], 1e-9)
})

test('SceneBuilder zones: PVS-lite visibility, OnPlayerEnter, smooth atmosphere/reverb blending', () => {
  const changes = []
  const { bus, sb } = makeBuilder({ onZoneChange: (to, from) => changes.push([to?.id, from?.id]) })
  sb.addZone({ id: 'hall', min: [0, 0, 0], max: [10, 4, 10], fogDensity: 0.01, reverbSend: 0.1, visibleZones: ['lobby'], ambientColor: 0xff0000 })
  sb.addZone({ id: 'lobby', min: [10, 0, 0], max: [20, 4, 10], fogDensity: 0.08, reverbSend: 0.8 })
  sb.addZone({ id: 'vault', min: [-20, 0, 0], max: [-10, 4, 10], fogDensity: 0.2 })
  sb.addBox({ x: 5, y: -0.1, z: 5, w: 10, h: 0.2, d: 10, zone: 'hall' })
  const entered = []
  bus.on('*', 'OnPlayerEnter', (_a, src) => entered.push(src))

  sb.update(1 / 60, { x: 5, y: 1.6, z: 5 })
  assert.equal(sb.currentZone.id, 'hall')
  assert.equal(sb.zones.get('vault').group.visible, false, 'vault not in hall PVS')
  assert.equal(sb.zones.get('lobby').group.visible, true)
  assert.equal(sb.zones.get('hall').group.children.length, 1, 'zone brush parented into zone group')
  for (let i = 0; i < 300; i++) sb.update(1 / 60, { x: 5, y: 1.6, z: 5 })
  near(sb.blend.fogDensity, 0.01, 1e-3)
  near(sb.blend.ambientColor.r, 1, 0.01)

  // Step into lobby: blend moves gradually, not instantly.
  sb.update(1 / 60, { x: 15, y: 1.6, z: 5 })
  assert.equal(sb.currentZone.id, 'lobby')
  assert.ok(sb.blend.reverbSend > 0.1 && sb.blend.reverbSend < 0.2, `smooth reverb blend, got ${sb.blend.reverbSend}`)
  for (let i = 0; i < 400; i++) sb.update(1 / 60, { x: 15, y: 1.6, z: 5 })
  near(sb.blend.reverbSend, 0.8, 1e-3)
  assert.equal(sb.zones.get('vault').group.visible, true, 'lobby has no PVS list: everything visible')
  assert.deepEqual(entered, ['hall', 'lobby'])
  assert.deepEqual(changes, [['hall', undefined], ['lobby', 'hall']])
})

test('SceneBuilder triggers: once vs multiple, OnEnter/OnExit/OnTrigger through the EntityBus', () => {
  const { bus, sb } = makeBuilder()
  sb.addTrigger({ id: 'scare', min: [0, 0, 0], max: [2, 3, 2], mode: 'once' })
  sb.addTrigger({ id: 'pad', min: [4, 0, 0], max: [6, 3, 2], mode: 'multiple' })
  const log = []
  for (const out of ['OnEnter', 'OnExit', 'OnTrigger']) bus.on('*', out, (_a, src) => log.push(`${src}.${out}`))
  const walk = (x) => sb.update(1 / 60, { x, y: 1.6, z: 1 })
  walk(-1)
  walk(1)
  walk(3)
  walk(1)
  walk(5)
  walk(7)
  walk(5)
  assert.deepEqual(log, [
    'scare.OnEnter',
    'scare.OnTrigger',
    'pad.OnEnter',
    'pad.OnTrigger',
    'pad.OnExit',
    'pad.OnEnter',
    'pad.OnTrigger',
  ])
  assert.equal(sb.triggers.get('scare').fired, 1)
  bus.input('scare', 'Enable')
  walk(3)
  walk(1)
  assert.equal(sb.triggers.get('scare').fired, 2, 'Enable input re-arms trigger_once')
})

test('SceneBuilder trigger_look: fires after dwell inside the view cone, respects LOS', () => {
  const { bus, sb } = makeBuilder()
  const fired = []
  bus.on('*', 'OnTrigger', (_a, src) => fired.push(src))
  sb.addLookTrigger({ id: 'painting', target: [0, 1.6, -5], angle: 8, dwell: 0.5 })
  sb.addLookTrigger({ id: 'hidden', target: [5, 1.6, -5], angle: 8, dwell: 0.1 })
  sb.addBox({ x: 3, y: 1.5, z: -3, w: 2, h: 3, d: 0.3 }) // wall hiding the second target
  const eye = { x: 0, y: 1.6, z: 0 }
  const away = { x: 1, y: 0, z: 0 }
  const at = { x: 0, y: 0, z: -1 }
  for (let i = 0; i < 60; i++) sb.update(1 / 60, eye, away)
  assert.deepEqual(fired, [])
  for (let i = 0; i < 20; i++) sb.update(1 / 60, eye, at)
  assert.deepEqual(fired, [], 'dwell not reached yet')
  for (let i = 0; i < 20; i++) sb.update(1 / 60, eye, at)
  assert.deepEqual(fired, ['painting'])
  const toHidden = new THREE.Vector3(5, 0, -5).normalize()
  for (let i = 0; i < 60; i++) sb.update(1 / 60, eye, toHidden)
  assert.deepEqual(fired, ['painting'], 'occluded target never fires')
})

// ================================================================================================ LightStyle

test('LightStyle: a=0, m=1, z=2; 10 Hz stepping; smooth interpolation; presets valid; bad letters throw', () => {
  near(M.lightStyleLetter('a'), 0, 1e-9)
  near(M.lightStyleLetter('m'), 1, 1e-9)
  near(M.lightStyleLetter('z'), 2, 1e-9)
  assert.throws(() => M.parseLightStyle('abC'))
  const presets = M.LightStyle.presets()
  for (const p of ['normal', 'flicker_a', 'flicker_b', 'slow_pulse', 'candle', 'fluorescent_bad', 'fluorescent_dying', 'strobe', 'emergency_beacon', 'power_surge', 'off'])
    assert.ok(presets.includes(p), `missing preset ${p}`)
  for (const p of presets) {
    const s = new M.LightStyle(p)
    for (let t = 0; t < 5; t += 0.037) {
      const v = s.sample(t)
      assert.ok(v >= 0 && v <= 2 && Number.isFinite(v))
    }
  }
  const strobe = new M.LightStyle('strobe') // 'mamamamamama'
  near(strobe.sample(0.0), 1, 1e-9)
  near(strobe.sample(0.1), 0, 1e-9)
  near(strobe.sample(0.199), 0, 1e-9)
  near(strobe.sample(0.2), 1, 1e-9)
  const smooth = new M.LightStyle('am', { smooth: true, hz: 1 })
  near(smooth.sample(0.5), 0.5, 1e-6)
  const custom = new M.LightStyle('z', { intensity: 0.5 })
  near(custom.sample(3), 1, 1e-9)
  near(new M.LightStyle('off').sample(1), 0, 1e-9)
  near(new M.LightStyle('slow_pulse').period, 3.6, 1e-9)
})

// ================================================================================================ LightRig

test('LightRig: distance-sorted budget never exceeds maxActiveLights, nearest win, smooth fade, emissive sync', () => {
  const scene = new THREE.Scene()
  const rig = new M.LightRig({ maxActiveLights: 4, fadeSpeed: 8 })
  const handles = []
  const bulbs = []
  for (let i = 0; i < 24; i++) {
    const l = new THREE.PointLight(0xffffff, 5, 10)
    l.position.set(i * 4, 2, 0)
    scene.add(l)
    const bulb = new THREE.MeshStandardNodeMaterial({ emissive: 0xffffff, emissiveIntensity: 3 })
    bulbs.push(bulb)
    handles.push(rig.add({ light: l, style: i === 0 ? 'strobe' : 'normal', emissive: bulb }))
  }
  scene.updateMatrixWorld(true)
  const viewer = { x: 0, y: 1.6, z: 0 }
  let maxVisible = 0
  for (let f = 0; f < 240; f++) {
    viewer.x = f < 120 ? 0 : 60 // teleport halfway
    rig.update(1 / 60, f / 60, viewer)
    const vis = handles.filter((h) => h.light.visible).length
    maxVisible = Math.max(maxVisible, vis)
    assert.equal(vis, rig.visibleCount)
  }
  assert.ok(maxVisible <= 4, `visible lights exceeded budget: ${maxVisible}`)
  const visibleIds = handles.filter((h) => h.light.visible).map((h) => h.light.position.x)
  for (const x of visibleIds) assert.ok(Math.abs(x - 60) <= 8, `far light active at x=${x}`)
  // Far lights still glow emissively (budget only affects real lights).
  near(bulbs[5].emissiveIntensity, 3, 1e-6)
  // Strobe emissive follows style.
  rig.update(1 / 60, 0.1, viewer)
  near(bulbs[0].emissiveIntensity, 0, 1e-6)
  rig.update(1 / 60, 0.2, viewer)
  near(bulbs[0].emissiveIntensity, 3, 1e-6)
  // setOn(false) fades power down quickly.
  const nearest = handles.find((h) => h.light.position.x === 60)
  rig.setOn(nearest, false)
  for (let f = 0; f < 30; f++) rig.update(1 / 60, 1, viewer)
  near(nearest.light.intensity, 0, 1e-3)
  near(bulbs[15].emissiveIntensity, 0, 1e-3)
})

test('FlashlightRig: toggle callback, lagged aim, low-battery dimming, procedural cookie', () => {
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 100)
  const toggles = []
  const fl = new M.FlashlightRig({ camera: cam, cookie: true, onToggle: (on) => toggles.push(on), intensity: 20, drain: 0 })
  assert.ok(fl.cookie.isDataTexture)
  assert.equal(fl.cookie.image.width, 128)
  fl.toggle()
  assert.deepEqual(toggles, [true])
  for (let i = 0; i < 60; i++) fl.update(1 / 60, i / 60)
  near(fl.spot.intensity, 20, 0.2)
  // Snap-turn the camera 90°: the beam lags, then catches up.
  cam.rotation.y = Math.PI / 2
  cam.updateMatrixWorld()
  fl.update(1 / 60, 1)
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(fl.object.quaternion)
  assert.ok(fwd.x > -0.9, 'aim should lag behind a snap turn')
  for (let i = 0; i < 120; i++) fl.update(1 / 60, 1 + i / 60)
  fwd.set(0, 0, -1).applyQuaternion(fl.object.quaternion)
  assert.ok(fwd.x < -0.98, `aim catches up, got ${fwd.x}`)
  fl.battery = 0.05
  let sum = 0
  for (let i = 0; i < 120; i++) {
    fl.update(1 / 60, 3 + i / 60)
    sum += fl.spot.intensity
  }
  assert.ok(sum / 120 < 15, 'low battery dims/flickers')
  fl.toggle()
  assert.deepEqual(toggles, [true, false])
  fl.dispose()
})

// ================================================================================================ Atmosphere

test('Atmosphere: fog/ambient blend toward targets, zone blend apply, lightning flash decays; TSL sky dome', () => {
  const scene = new THREE.Scene()
  const atm = new M.Atmosphere({ scene, fogColor: 0x000000, fogDensity: 0.02, smoothing: 4 })
  assert.ok(scene.fog.isFogExp2)
  atm.setTarget({ fogColor: 0xffffff, fogDensity: 0.1 })
  atm.update(1 / 60, 0)
  assert.ok(scene.fog.density > 0.02 && scene.fog.density < 0.03, 'blends gradually')
  for (let i = 0; i < 300; i++) atm.update(1 / 60, i / 60)
  near(scene.fog.density, 0.1, 1e-3)
  near(scene.fog.color.r, 1, 1e-3)
  const base = atm.ambient.intensity
  atm.flash(1)
  atm.update(1 / 60, 5)
  assert.ok(atm.ambient.intensity > base + 1)
  for (let i = 0; i < 120; i++) atm.update(1 / 60, 5 + i / 60)
  near(atm.ambient.intensity, base, 0.01)

  const { sb } = makeBuilder()
  sb.addZone({ id: 'z', min: [-5, 0, -5], max: [5, 4, 5], fogDensity: 0.3 })
  for (let i = 0; i < 400; i++) sb.update(1 / 60, { x: 0, y: 1.6, z: 0 })
  atm.applyZoneBlend(sb.blend)
  near(scene.fog.density, 0.3, 1e-3)

  const sky = M.createSkyDome({ storm: 0.5 })
  assert.ok(sky.material.isNodeMaterial && sky.material.isMeshBasicNodeMaterial)
  assert.ok(sky.material.colorNode, 'sky colorNode authored in TSL')
  assert.equal(sky.material.side, THREE.BackSide)
  atm.attachSky(sky)
  const cam = new THREE.PerspectiveCamera()
  cam.position.set(3, 4, 5)
  cam.updateMatrixWorld()
  atm.flash(1)
  atm.update(1 / 60, 2, cam)
  assert.ok(sky.uniforms.flash.value > 0.5)
  near(sky.uniforms.time.value, 2, 1e-9)
  assert.deepEqual(sky.mesh.position.toArray(), [3, 4, 5])
  sky.setStorm(4)
  assert.equal(sky.uniforms.storm.value, 1)
  // Alternate constructor form.
  const atm2 = new M.Atmosphere(new THREE.Scene(), { fog: 'linear', fogNear: 2, fogFar: 30, sky: true })
  assert.ok(atm2.fog.isFog && atm2.sky)
  atm.dispose()
  atm2.dispose()
})

// ================================================================================================ CameraRig

function walkInput(over = {}) {
  return { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: -2.3, grounded: true, crouch: false, sprint: false, ...over }
}

test('CameraRig: cadence-accurate alternating footsteps at bob troughs', () => {
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 100)
  const steps = []
  const rig = new M.CameraRig(cam, { stepLength: 0.8, onFootstep: (side, speed) => steps.push([side, rig.state.bobY, speed]) })
  const input = walkInput()
  const dt = 1 / 120
  for (let i = 0; i < 1200; i++) {
    input.z += input.vz * dt
    rig.update(dt, input, i * dt)
  }
  // 10 s × 2.3 m/s / 0.8 m ≈ 28.75 steps.
  assert.ok(steps.length >= 27 && steps.length <= 30, `footsteps=${steps.length}`)
  for (let i = 1; i < steps.length; i++) assert.notEqual(steps[i][0], steps[i - 1][0], 'feet alternate')
  // Footsteps happen at the bottom of the vertical bob (after weight ramps in).
  for (const [, bobY] of steps.slice(5)) assert.ok(bobY < -0.025, `step not at trough: bobY=${bobY}`)
  near(steps[0][2], 2.3, 1e-9)
})

test('CameraRig: strafe roll sign + clamp, crouch eye height, motionScale 0 kills bob', () => {
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 100)
  const rig = new M.CameraRig(cam, { rollAngle: 1.2 })
  for (let i = 0; i < 120; i++) rig.update(1 / 60, walkInput({ vx: 3.8, vz: 0 }), i / 60)
  near(rig.state.roll, -1.2 * (Math.PI / 180), 1e-4, 'full roll right at roll speed')
  for (let i = 0; i < 120; i++) rig.update(1 / 60, walkInput({ vx: -10, vz: 0 }), i / 60)
  near(rig.state.roll, 1.2 * (Math.PI / 180), 1e-4, 'roll clamps at rollAngle')
  for (let i = 0; i < 120; i++) rig.update(1 / 60, walkInput({ vx: 0, vz: 0, crouch: true }), i / 60)
  near(rig.state.eyeHeight, 1.04, 1e-3)
  near(cam.position.y, 1.04, 0.01)

  const calm = new M.CameraRig(new THREE.PerspectiveCamera(), { motionScale: 0 })
  for (let i = 0; i < 120; i++) calm.update(1 / 60, walkInput({ vx: 3, vz: -2 }), i / 60)
  near(calm.state.bobY, 0, 1e-12)
  assert.equal(calm.state.roll === 0 || Object.is(calm.state.roll, -0), true)
})

test('CameraRig: punch springs back, trauma decays, landing dip, zoom spring, soft lookAt attention', () => {
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 100)
  const lands = []
  const rig = new M.CameraRig(cam, { onLand: (s) => lands.push(s) })
  const idle = walkInput({ vz: 0 })
  rig.update(1 / 60, idle, 0)
  rig.punch(4, 0, 0, 3)
  let peak = 0
  for (let i = 0; i < 120; i++) {
    rig.update(1 / 60, idle, i / 60)
    peak = Math.max(peak, rig.punchPitch.value)
  }
  near(peak, 4, 1.2, 'punch peak ≈ requested degrees')
  near(rig.punchPitch.value, 0, 0.05, 'punch returns to rest')
  near(cam.fov, 70, 0.05)

  rig.addTrauma(1)
  rig.update(1 / 60, idle, 0.5)
  assert.ok(Math.abs(cam.rotation.z) > 0 || Math.abs(cam.position.x) > 0)
  for (let i = 0; i < 120; i++) rig.update(1 / 60, idle, 1 + i / 60)
  assert.equal(rig.state.trauma, 0)

  // Fall then land.
  for (let i = 0; i < 10; i++) rig.update(1 / 60, walkInput({ vz: 0, y: 2 - i * 0.1, vy: -6, grounded: false }), 3 + i / 60)
  rig.update(1 / 60, walkInput({ vz: 0, y: 1, vy: 0, grounded: true }), 3.2)
  assert.equal(lands.length, 1)
  near(lands[0], 6, 1e-9)
  let minDip = 0
  for (let i = 0; i < 60; i++) {
    rig.update(1 / 60, walkInput({ vz: 0, y: 1 }), 3.3 + i / 60)
    minDip = Math.min(minDip, rig.state.landOffset)
  }
  assert.ok(minDip < -0.08, `landing dip ${minDip}`)

  rig.setZoom(-20)
  for (let i = 0; i < 120; i++) rig.update(1 / 60, idle, i / 60)
  near(cam.fov, 50, 0.1)
  rig.setZoom(0)

  // lookAt target 90° to the right at weight 0.5 → camera yaws ≈ 45° right without touching input yaw.
  rig.lookAt({ x: 10, y: 1.6, z: 0 }, 0.5, 6)
  for (let i = 0; i < 180; i++) rig.update(1 / 60, idle, i / 60)
  const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ')
  near(e.y, -Math.PI / 4, 0.02)
  rig.lookAt(null, 0, 6)
  for (let i = 0; i < 180; i++) rig.update(1 / 60, idle, i / 60)
  e.setFromQuaternion(cam.quaternion, 'YXZ')
  near(e.y, 0, 0.01)
})

// ================================================================================================ ViewModel

test('ViewModel: equip → ready, useImpulse kick, look sway lag, holster callback', () => {
  const vm = new M.ViewModel()
  const model = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.2), new THREE.MeshBasicNodeMaterial())
  vm.equip(model)
  assert.equal(vm.state, 'equipping')
  assert.equal(vm.root.visible, true)
  for (let i = 0; i < 90; i++) vm.update(1 / 60)
  assert.equal(vm.state, 'ready')
  const restZ = vm.pivot.position.z
  vm.useImpulse(1)
  let maxZ = restZ
  for (let i = 0; i < 20; i++) {
    vm.update(1 / 60)
    maxZ = Math.max(maxZ, vm.pivot.position.z)
  }
  assert.ok(maxZ - restZ > 0.015, 'use impulse kicks the model back')
  vm.update(1 / 60, { lookDx: 0.05 })
  assert.ok(vm.swayYaw.target > 0)
  let done = 0
  vm.holster(() => done++)
  for (let i = 0; i < 120; i++) vm.update(1 / 60)
  assert.equal(vm.state, 'holstered')
  assert.equal(done, 1)
  assert.equal(vm.root.visible, false)
  // Equip a different model while ready swaps via holster.
  vm.equip(model)
  for (let i = 0; i < 90; i++) vm.update(1 / 60)
  const other = new THREE.Group()
  vm.equip(other)
  assert.equal(vm.state, 'holstering')
  for (let i = 0; i < 240; i++) vm.update(1 / 60)
  assert.equal(vm.model, other)
  assert.equal(vm.state, 'ready')
})

// ================================================================================================ SequencePlayer

test('SequencePlayer: spline passes through keys, events in order, blend in/out, onComplete', () => {
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 100)
  const bus = new M.EntityBus()
  const opened = []
  bus.register({ id: 'gate', actions: { Open: (arg) => opened.push(arg) } })
  const captions = []
  const punches = []
  const sp = new M.SequencePlayer(cam, {
    bus,
    onCaption: (t) => captions.push(t),
    rig: { punch: (p) => punches.push(p) },
  })
  let completed = null
  sp.onComplete = (id) => (completed = id)
  sp.play({
    id: 'intro',
    blendIn: 0.5,
    blendOut: 0.5,
    keys: [
      { time: 0, pos: [0, 2, 0], lookAt: [0, 2, -10], fov: 60 },
      { time: 1, pos: [4, 2, 0], lookAt: [4, 2, -10], fov: 50 },
      { time: 2, pos: [8, 3, 0], lookAt: [8, 3, -10], fov: 40, ease: 'inOut' },
    ],
    events: [
      { time: 1.5, type: 'caption', text: 'second' },
      { time: 0.5, type: 'fire', target: 'gate', action: 'Open', arg: 'x' },
      { time: 1.0, type: 'punch', pitch: 3 },
    ],
  })
  // Sample exactly at a key.
  const p = new THREE.Vector3()
  const q = new THREE.Quaternion()
  const fov = sp.sample(1, p, q)
  near(p.x, 4, 1e-9)
  near(fov, 50, 1e-9)
  const player = { pos: new THREE.Vector3(-5, 1.6, 5), quat: new THREE.Quaternion() }
  const frame = (dt) => {
    cam.position.copy(player.pos)
    cam.quaternion.copy(player.quat)
    return sp.update(dt)
  }
  frame(0.05)
  assert.ok(sp.weight > 0 && sp.weight < 0.1, `blend-in starts small: ${sp.weight}`)
  assert.ok(cam.position.x < -4, 'camera near the player pose at blend start')
  for (let i = 0; i < 30; i++) frame(1 / 30)
  near(sp.weight, 1, 1e-9)
  assert.deepEqual(opened, ['x'])
  assert.deepEqual(punches, [3])
  assert.deepEqual(captions, [])
  let active = true
  let frames = 0
  while (active && frames++ < 200) active = frame(1 / 30)
  assert.deepEqual(captions, ['second'])
  assert.equal(completed, 'intro')
  assert.equal(sp.isPlaying, false)
  near(cam.fov, 70, 1e-6, 'player FOV restored')
  near(cam.position.x, -5, 1e-6, 'camera back on the player pose')
})

test('SequencePlayer: pause holds the playhead; skip runs game-state events only, then blends out', () => {
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 100)
  const bus = new M.EntityBus()
  const log = []
  bus.register({ id: 'relay', actions: { Trigger: () => log.push('fire') } })
  const sp = new M.SequencePlayer(cam, { bus, onCaption: (t) => log.push(`cap:${t}`) })
  sp.play({
    keys: [
      { time: 0, pos: [0, 0, 0], euler: [0, 0, 0] },
      { time: 4, pos: [0, 0, -8], euler: [0, 90, 0] },
    ],
    events: [
      { time: 2, type: 'caption', text: 'skipped' },
      { time: 3, type: 'fire', target: 'relay', action: 'Trigger' },
      { time: 3.5, type: 'call', fn: () => log.push('call') },
    ],
    blendOut: 0.2,
  })
  sp.update(0.5)
  sp.pause()
  sp.update(1)
  near(sp.time, 0.5, 1e-9)
  sp.resume()
  sp.skip()
  assert.deepEqual(log, ['fire', 'call'])
  let n = 0
  while (sp.update(0.05) && n++ < 50);
  assert.equal(sp.isPlaying, false)
  assert.equal(M.applyEase('hold', 0.7), 0)
  near(M.catmullRom(0, 1, 2, 3, 0.5), 1.5, 1e-12)
})

// ================================================================================================ Inventory

test('Inventory: stacks, capacity, equip/cycle, documents, onChange, serialize round-trip', () => {
  const defs = [
    { id: 'keycard_red', name: 'Red Keycard', category: 'key' },
    { id: 'battery', name: 'Battery', category: 'consumable', maxStack: 3 },
    { id: 'flashlight', name: 'Flashlight', category: 'tool' },
    { id: 'radio', name: 'Radio', category: 'tool' },
  ]
  const inv = new M.Inventory({ items: defs, capacity: 4 })
  const events = []
  inv.onChange((c) => events.push(c.type))
  assert.equal(inv.add('battery', 5), 3, 'clamped to maxStack')
  assert.equal(inv.add('keycard_red', 2), 1, 'non-stackable holds one')
  assert.throws(() => inv.add('nope'))
  assert.ok(inv.has('battery', 3) && !inv.has('battery', 4))
  assert.equal(inv.equip('keycard_red'), false, 'keys are not equippable')
  inv.add('flashlight')
  inv.add('radio')
  assert.equal(inv.equip('flashlight'), true)
  assert.equal(inv.activeItem.name, 'Flashlight')
  assert.equal(inv.cycle(1), 'radio')
  assert.equal(inv.cycle(1), 'flashlight')
  assert.equal(inv.remove('flashlight'), 1)
  assert.equal(inv.activeId, null, 'removing the active item unequips it')
  inv.addDocument({ id: 'memo_1', title: 'Shift Log', body: 'Generator B is failing.' })
  assert.equal(inv.addDocument({ id: 'memo_1', title: 'dup', body: '' }), false)
  assert.equal(inv.unreadCount, 1)
  inv.markRead('memo_1')
  assert.equal(inv.getDocuments()[0].read, true)
  inv.equip('radio')
  const saved = JSON.parse(JSON.stringify(inv.serialize()))
  const inv2 = new M.Inventory({ items: defs })
  inv2.deserialize(saved)
  assert.equal(inv2.count('battery'), 3)
  assert.equal(inv2.activeId, 'radio')
  assert.equal(inv2.getDocument('memo_1').title, 'Shift Log')
  assert.deepEqual(inv2.list().map((s) => s.def.id), inv.list().map((s) => s.def.id))
  assert.ok(events.includes('add') && events.includes('equip') && events.includes('document') && events.includes('remove'))
  // Capacity: 4 distinct slots max.
  const small = new M.Inventory({ items: defs, capacity: 1 })
  small.add('battery')
  assert.equal(small.add('radio'), 0)
})

// ================================================================================================ CarryController

test('CarryController (plain objects): pickup, spring follow, wall pull-back, throw then settle on the floor', () => {
  const world = new M.SpatialWorld({ cell: 2 })
  world.addAABB(-10, -0.2, -10, 10, 0, 10) // floor
  world.addAABB(-5, 0, -2.2, 5, 3, -2) // wall 2 m ahead
  const drops = []
  const carry = new M.CarryController({ world, holdDistance: 1.3, onDrop: (_h, thrown) => drops.push(thrown) })
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3))
  crate.position.set(0, 1.0, -1.2)
  const item = carry.register(crate, { mass: 2 })
  const eye = new THREE.Vector3(0, 1.6, 0)
  const dir = new THREE.Vector3(0, -0.45, -1).normalize()
  assert.equal(carry.use(eye, dir), true)
  assert.ok(carry.isHolding)
  // Look straight at the wall from close up: the item is held before the wall, never inside it.
  const eye2 = new THREE.Vector3(0, 1.6, -1.2)
  const fwd = new THREE.Vector3(0, 0, -1)
  for (let i = 0; i < 120; i++) carry.update(1 / 60, eye2, fwd)
  assert.ok(crate.position.z > -2 + item.radius - 0.05, `item clipped into wall: z=${crate.position.z}`)
  assert.ok(carry.distance < 1.3)
  // Throw away from the wall; it flies, falls and rests on the floor.
  const back = new THREE.Vector3(0, 0.2, 1).normalize()
  for (let i = 0; i < 30; i++) carry.update(1 / 60, eye2, back)
  carry.throw()
  assert.deepEqual(drops, [true])
  for (let i = 0; i < 600; i++) carry.update(1 / 60, eye2, back)
  assert.equal(item.loose, false, 'settled')
  near(crate.position.y, item.radius, 0.05)
  assert.ok(crate.position.z > 0, 'thrown along view direction')
})

test('CarryController (PhysicsWorld body): grab via physics.pick, wall-safe hold target, release', () => {
  const world = new M.SpatialWorld({ cell: 2 })
  const physics = new M.PhysicsWorld(world)
  physics.solid(-10, -0.2, -10, 10, 0, 10)
  world.addAABB(-5, 0, -2.2, 5, 3, -2)
  const obj = new THREE.Object3D()
  obj.position.set(0, 0.15, -1)
  const body = physics.add(obj, { size: [0.3, 0.3, 0.3], mass: 1 })
  const carry = new M.CarryController({ physics })
  const eye = new THREE.Vector3(0, 1.6, 0)
  const dir = new THREE.Vector3(0, -1.45, -1).normalize()
  assert.ok(carry.use(eye, dir))
  assert.equal(carry.held.kind, 'body')
  assert.equal(physics.held, body)
  const fwd = new THREE.Vector3(0, 0, -1)
  for (let i = 0; i < 90; i++) {
    carry.update(1 / 60, eye, fwd)
    physics.step(1 / 60, [], carry.holdTarget)
  }
  assert.ok(carry.holdTarget.target.z > -2, 'hold target pulled in front of the wall')
  assert.ok(body.pos.z > -2.05 && body.pos.y > 1.2, `body carried: ${body.pos.toArray()}`)
  carry.drop()
  assert.equal(physics.held, null)
})

// ================================================================================================ InteractionSystem

test('InteractionSystem: hover/prompt, instant use → OnUse, locked denial, key item consume, hold progress', () => {
  const world = new M.SpatialWorld({ cell: 2 })
  const bus = new M.EntityBus()
  const inv = new M.Inventory({ items: [{ id: 'fuse', name: 'Fuse', category: 'key' }] })
  const log = []
  const is = new M.InteractionSystem({
    world,
    bus,
    inventory: inv,
    cooldown: 0,
    onHover: (t) => log.push(`hover:${t?.id ?? 'none'}`),
    onDenied: (t, r) => log.push(`denied:${t.id}:${r}`),
    onUse: (t) => log.push(`use:${t.id}`),
  })
  is.add({ id: 'button', x: 0, y: 1.5, z: -1.5, prompt: 'Press' })
  is.add({ id: 'fusebox', x: 3, y: 1.5, z: -1.5, range: 4, prompt: 'Insert fuse', lockedPrompt: 'Needs a fuse', requiresItem: 'fuse', consumeItem: true })
  is.add({ id: 'valve', x: -3, y: 1.5, z: -1.5, range: 4, prompt: 'Turn', holdTime: 1 })
  const outs = []
  bus.on('*', 'OnUse', (_a, src) => outs.push(src))
  bus.on('*', 'OnUseLocked', (_a, src) => outs.push(`${src}!locked`))
  const eye = { x: 0, y: 1.5, z: 0 }
  const aim = (x) => {
    const d = new THREE.Vector3(x, 0, -1.5).normalize()
    return { x: d.x, y: d.y, z: d.z }
  }
  is.update(1 / 60, eye, aim(0), false)
  assert.equal(is.hovered.id, 'button')
  assert.equal(is.prompt, 'Press')
  is.update(1 / 60, eye, aim(0), true)
  assert.deepEqual(outs, ['button'])
  is.update(1 / 60, eye, aim(0), false)

  is.update(1 / 60, eye, aim(3), false)
  assert.equal(is.prompt, 'Needs a fuse')
  is.update(1 / 60, eye, aim(3), true)
  is.update(1 / 60, eye, aim(3), false)
  assert.deepEqual(outs, ['button', 'fusebox!locked'])
  inv.add('fuse')
  assert.equal(is.prompt, 'Insert fuse')
  is.update(1 / 60, eye, aim(3), true)
  is.update(1 / 60, eye, aim(3), false)
  assert.equal(inv.has('fuse'), false, 'fuse consumed')
  assert.deepEqual(outs, ['button', 'fusebox!locked', 'fusebox'])

  // Hold-to-use: progress accumulates while held, resets when released early, completes at 1.
  is.update(1 / 60, eye, aim(-3), false)
  for (let i = 0; i < 30; i++) is.update(1 / 60, eye, aim(-3), true)
  near(is.progress, 0.5, 0.03)
  is.update(1 / 60, eye, aim(-3), false)
  assert.equal(is.progress, 0)
  for (let i = 0; i < 62; i++) is.update(1 / 60, eye, aim(-3), true)
  assert.deepEqual(outs.slice(-1), ['valve'])
  // Bus inputs: Lock / Disable.
  bus.input('button', 'Lock')
  is.update(1 / 60, eye, aim(0), false)
  is.update(1 / 60, eye, aim(0), true)
  assert.equal(outs.at(-1), 'button!locked')
  bus.input('button', 'Disable')
  is.update(1 / 60, eye, aim(0), false)
  assert.notEqual(is.hovered?.id, 'button')
  assert.ok(log.includes('hover:button') && log.includes('denied:fusebox:missing_item') && log.includes('use:valve'))
})

// ================================================================================================ hot paths

test('hot-path update() loops run allocation-light at scale (smoke: 10k frames)', () => {
  const { sb } = makeBuilder()
  for (let i = 0; i < 20; i++) sb.addZone({ id: `z${i}`, min: [i * 5, 0, 0], max: [i * 5 + 5, 4, 5] })
  for (let i = 0; i < 50; i++) sb.addTrigger({ id: `t${i}`, min: [i * 2, 0, 0], max: [i * 2 + 1, 3, 1], mode: 'multiple' })
  const rig = new M.LightRig({ maxActiveLights: 8 })
  for (let i = 0; i < 60; i++) {
    const l = new THREE.PointLight()
    l.position.set(i * 2, 2, 0)
    rig.add({ light: l, style: 'flicker_a' })
  }
  const cam = new M.CameraRig(new THREE.PerspectiveCamera())
  const eye = { x: 0, y: 1.6, z: 0.5 }
  const fwd = { x: 0, y: 0, z: -1 }
  const input = walkInput({ vx: 2, vz: 0 })
  const t0 = performance.now()
  for (let f = 0; f < 10000; f++) {
    eye.x = (f * 0.01) % 100
    input.x = eye.x
    sb.update(1 / 60, eye, fwd)
    rig.update(1 / 60, f / 60, eye)
    cam.update(1 / 60, input, f / 60)
  }
  const ms = performance.now() - t0
  assert.ok(ms < 5000, `10k frames took ${ms.toFixed(0)} ms`)
})
