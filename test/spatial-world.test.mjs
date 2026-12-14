import test from 'node:test'
import assert from 'node:assert/strict'
import { SpatialWorld, MASK_ALL } from '../dist/index.js'

test('dense grids retain collisions and sight blockers across query buffer growth', () => {
  for (const count of [256, 512, 1024]) {
    const world = new SpatialWorld()
    for (let i = 0; i < count; i++) {
      world.addBox({ x: 0, y: 10, z: 0, w: 1, h: 1, d: 1 })
    }
    const id = world.addBox({ x: 0, y: 1, z: 0, w: 1, h: 2, d: 1 })
    assert.equal(world.blocked(0, 0, 0), true, `obstacle after ${count} candidates`)
    const hit = {}
    assert.equal(world.raycast({ x: 0, y: 1, z: 3 }, { x: 0, y: 0, z: -1 }, 5, undefined, hit), true)
    assert.equal(hit.colliderId, id)
    assert.equal(world.lineOfSight({ x: 0, y: 1, z: 3 }, { x: 0, y: 1, z: -3 }), false)
    const player = { x: 0, z: 0 }
    assert.equal(world.resolveCircle(player, 0.24, 0.12, 1.73), true)
    assert.ok(Math.hypot(player.x, player.z) >= 0.74)
    const out = new Int32Array(3)
    assert.equal(world.query(0, 0, 1, MASK_ALL, out), out.length)
  }
})

test('sliding doors remain collidable when crossing positive and negative grid cells', () => {
  const world = new SpatialWorld()
  const id = world.addBox({ x: 0, y: 1, z: 0, w: 1, h: 2, d: 1 })
  let previous = { x: 0, z: 0 }
  for (const [x, z] of [[9.5, 0], [-9.5, 0], [-9.5, 9.5], [9.5, -9.5], [0, 0]]) {
    world.updateAABB(id, x - 0.5, x + 0.5, z - 0.5, z + 0.5)
    assert.equal(world.blocked(previous.x, 0, previous.z), false)
    assert.equal(world.blocked(x, 0, z), true)
    const hit = {}
    assert.equal(world.raycast({ x, y: 1, z: z + 3 }, { x: 0, y: 0, z: -1 }, 5, undefined, hit), true)
    assert.equal(hit.colliderId, id)
    previous = { x, z }
  }
})

test('door resizing and repeated moves preserve neighboring colliders and query deduplication', () => {
  const world = new SpatialWorld()
  const id = world.addBox({ x: 1, y: 1, z: 1, w: 1, h: 2, d: 1 })
  const neighbor = world.addBox({ x: 1, y: 1, z: 1, w: 0.25, h: 2, d: 0.25 })
  const out = new Int32Array(8)
  for (let i = 0; i < 4; i++) {
    world.updateAABB(id, -5, 5, -5, 5)
    assert.equal(world.blocked(4, 0, 4), true)
    assert.equal(world.query(0, 0, 10, MASK_ALL, out), 2)
    world.updateAABB(id, 0.6, 1.4, 0.6, 1.4)
    assert.equal(world.blocked(4, 0, 4), false)
    assert.equal(world.query(1, 1, 0.5, MASK_ALL, out), 2)
    assert.deepEqual(new Set(out.subarray(0, 2)), new Set([id, neighbor]))
  }
  world.updateAABB(id, 0.7, 1.3, 0.7, 1.3)
  assert.equal(world.query(1, 1, 0.5, MASK_ALL, out), 2)
  world.updateAABB(id, 9, 10, 9, 10)
  assert.equal(world.query(1, 1, 0.5, MASK_ALL, out), 1)
  assert.equal(out[0], neighbor)
})
