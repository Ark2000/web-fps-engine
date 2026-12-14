import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three/webgpu'

import {
  SpatialWorld,
  MASK_SOLID,
  MASK_SIGHT,
  FirstPersonController,
  InstancePool,
  Stats,
  DynamicResolution,
  SaveStore,
  I18n,
} from '../dist/index.js'
import { PhysicsWorld } from '../dist/plugins/physics/PhysicsWorld.js'
import { NavGraph } from '../dist/plugins/ai/index.js'

test('InstancePool handles >32 instances (100) without 32-bit bitmask wrap bug', () => {
  const geo = new THREE.BoxGeometry(1, 1, 1)
  const mat = new THREE.MeshBasicMaterial()
  const pool = new InstancePool(geo, mat, { capacity: 16 })
  const handles = []
  const m = new THREE.Matrix4()

  for (let i = 0; i < 100; i++) {
    // Spread along X: 0..99
    m.makeTranslation(i * 3, 0, -5)
    handles.push(pool.add(m))
  }
  assert.equal(pool.size, 100)

  // Camera looking at X=150 (around instance 50), narrow FOV
  const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 30)
  cam.position.set(150, 0, 5)
  cam.lookAt(150, 0, -5)
  cam.updateMatrixWorld()
  const frustum = new THREE.Frustum()
  frustum.setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
  )

  const visibleCount = pool.cull([frustum])
  assert(visibleCount > 0 && visibleCount < 30, `Expected subset visible, got ${visibleCount}`)

  // Force all visible for static shadow pass
  assert.equal(pool.cull([frustum], true), 100)

  // Remove instances > 32 and verify swap-remove integrity
  for (let i = 30; i < 60; i++) pool.remove(handles[i])
  assert.equal(pool.size, 70)
  assert.equal(pool.cull([], true), 70)

  // Hide specific high-index handle
  pool.setVisible(handles[95], false)
  assert.equal(pool.cull([], true), 69)
  pool.dispose()
})

test('SpatialWorld resolves AABB & rotated OBB collisions, raycasts, and LOS cleanly', () => {
  const world = new SpatialWorld({ cell: 2, bounds: [-50, -50, 50, 50] })
  // Solid wall along Z=0 from X=-5..5
  const wallId = world.addBox({ x: 0, y: 1.5, z: 0, w: 10, h: 3, d: 0.4 })
  // Rotated OBB pillar at (5, 5)
  world.addBox({ x: 5, y: 1.5, z: 5, w: 2, h: 3, d: 1, yaw: Math.PI / 4 })

  // Walk into wall from Z=2 toward Z=-2 — must not tunnel through
  const p = { x: 0, y: 0, z: 2 }
  world.move(p, 0, -10, 0.25)
  assert(p.z >= 0.4, `Player tunneled through wall: z=${p.z}`)

  // Line of sight blocked by wall
  assert.equal(world.lineOfSight({ x: 0, y: 1.5, z: 2 }, { x: 0, y: 1.5, z: -2 }), false)

  // Disabling collider (like opening a door) opens LOS
  world.setEnabled(wallId, false)
  assert.equal(world.lineOfSight({ x: 0, y: 1.5, z: 2 }, { x: 0, y: 1.5, z: -2 }), true)

  // Scratch query buffer returns unique collider IDs
  const out = new Int32Array(32)
  const n = world.query(5, 5, 3, MASK_SOLID | MASK_SIGHT, out)
  assert.equal(n, 1)
})

test('PhysicsWorld prevents shoving props through thin walls and syncs InstancePool', () => {
  const spatial = new SpatialWorld({ cell: 2 })
  const phys = new PhysicsWorld(spatial)
  // Thin wall at X = 0.5
  phys.solid(0.45, 0, -5, 0.55, 3, 5)

  const geo = new THREE.BoxGeometry(0.3, 0.3, 0.3)
  const mat = new THREE.MeshBasicMaterial()
  const pool = new InstancePool(geo, mat, { capacity: 8, dynamic: true })
  const handle = pool.add(new THREE.Matrix4().makeTranslation(0.2, 0.15, 0))

  const body = phys.add(
    { position: new THREE.Vector3(0.2, 0.15, 0), quaternion: new THREE.Quaternion() },
    { size: [0.3, 0.3, 0.3], mass: 1, pool, handle },
  )

  // Actor aggressively walks right into the body toward the wall
  const actor = { x: -0.05, z: 0, vx: 4, vz: 0, r: 0.25, top: 1.7 }
  for (let i = 0; i < 60; i++) {
    phys.step(1 / 60, [actor])
  }
  assert(body.pos.x < 0.55, `Body shoved through wall! x=${body.pos.x}`)
  assert(!body.gone)
  pool.dispose()
})

test('NavGraph finds shortest path across multi-floor switchback', () => {
  const g = new NavGraph()
  const a = g.addNode(0, 0, 0)
  const b = g.addNode(5, 0, 0)
  const c = g.addNode(5, 2, -3)
  const d = g.addNode(0, 4, 0)
  g.connect(a, b)
  g.connect(b, c)
  g.connect(c, d)

  const path = g.route({ x: 0.1, y: 0, z: 0.1 }, { x: 0, y: 4, z: 0 })
  assert.equal(path.length, 4)
  assert.equal(path[0].id, a)
  assert.equal(path[3].id, d)
})

test('Stats ring buffer and DynamicResolution quantised scaling work cleanly', () => {
  const stats = new Stats(120)
  const dyn = new DynamicResolution({ targetMs: 16.7, window: 60, hysteresisSec: 0.5 })
  assert.equal(dyn.scale, 1)
  for (let i = 0; i < 60; i++) stats.record(28, 4, 50, 50000)
  dyn.update(0.25, stats)
  const changed = dyn.update(0.3, stats)
  assert.equal(changed, true)
  assert(dyn.scale < 1)
})

test('FirstPersonController respects stairs heightAt and zero-alloc state reuse', () => {
  const world = new SpatialWorld({ cell: 2 })
  world.heightAt = (x) => Math.max(0, Math.min(4, x * 0.5))
  const fpc = new FirstPersonController(world)
  const ref = fpc.state
  for (let i = 0; i < 30; i++) {
    fpc.update(1 / 60, { forward: 0, right: 1, lookDx: 0, lookDy: 0, sprint: false, crouch: false })
  }
  assert.equal(fpc.state, ref)
  assert(fpc.state.x > 0.5 && fpc.state.y > 0.2)
})

test('SaveStore falls back cleanly without localStorage and I18n tracks missing keys', () => {
  const store = new SaveStore('test-key', 2, {
    1: (old) => ({ ...old, migrated: true }),
  })
  assert.equal(store.save({ hp: 100 }), false) // no localStorage in Node
  assert.equal(store.persistent, false)
  assert.deepEqual(store.load(), { hp: 100 })

  const i18n = new I18n({
    langs: ['en', 'zh'],
    dict: { en: { hello: 'Hello' }, zh: { hello: '你好' } },
  })
  i18n.lang = 'zh'
  assert.equal(i18n.t('hello'), '你好')
  assert.equal(i18n.t('untranslated'), 'untranslated')
  assert(i18n.missing().includes('zh:untranslated'))
})
