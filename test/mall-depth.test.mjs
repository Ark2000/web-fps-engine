import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { SceneWriter, STRIDE, Surface, Shape, topologies } from '../dist/runtime/index.js'

// Exercise the exact private CPU decoder used for each mapped GPU readback.
const module = await build({
  entryPoints: ['src/runtime/counters.ts'],
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
})
const { solidDepthMask, drawTotals, COUNTERS } = await import(
  'data:text/javascript;base64,' + Buffer.from(module.outputFiles[0].contents).toString('base64')
)
const has = (mask, i) => !!(mask & (1 << i))
test('A cutout never writes a closed depth silhouette, including at reduced LOD', () => {
  const scene = new SceneWriter()
  const black = scene.material({ surface: Surface.Plain, color: 0, roughness: 0.5 })
  const foliage = scene.material({ surface: Surface.Leaf, color: 0xffffff, roughness: 1 })
  const decal = scene.material({ surface: Surface.Mark, color: 0x888888, roughness: 0.8 })
  const mesh = scene.bank.profile(Array.from({ length: 9 }, (_, i) => ({ radius: 0.5, y: i / 8 - 0.5, curve: 1 })))
  scene.add(scene.bank.box, black, 1, 0, 0, 1, 1, 1)
  const profile = scene.add(mesh, black, 0, 0, 0, 1, 1, 1)
  scene.add(scene.bank.card, foliage, 1, 2, 3, 2, 2, 0.01, 0, 65)
  const original = solidDepthMask(scene)
  assert.ok(!has(original, Shape.Card) && !has(original, Shape.Glass))
  for (const shape of [Shape.Profile, Shape.Low, Shape.Box, Shape.Ring]) assert.ok(has(original, shape))
  scene.data[profile * STRIDE + 12] = foliage
  const reduced = solidDepthMask(scene)
  assert.ok(!has(reduced, Shape.Profile) && !has(reduced, Shape.Low) && has(reduced, Shape.Box))
  scene.add(scene.bank.box, decal, 3, 0, 0, 1, 1, 1, 0, 71)
  assert.ok(!has(solidDepthMask(scene), Shape.Box))
})

test('Prepass triangles and indirect draws are charged once more but visibility is counted once', () => {
  const indirect = new Uint32Array(COUNTERS)
  const set = (slot, instances) => {
    indirect[slot * 5] = topologies[slot % Shape.Count]
    indirect[slot * 5 + 1] = instances
  }
  set(Shape.Box, 10)
  set(Shape.Low, 4)
  set(Shape.Card, 2)
  set(Shape.Glass, 1)
  set(Shape.Count + Shape.Box, 3)
  set(Shape.Count * 2 + Shape.Low, 5)
  const mask = (1 << Shape.Box) | (1 << Shape.Low) | (1 << Shape.Profile)
  const base = drawTotals(indirect, 0, 41, 8)
  const fast = drawTotals(indirect, mask, 41, 8)
  const depth = 10 * 12 + 4 * 32
  assert.equal(base.triangles, 41 + depth + 4 + 12 + 36 + 160)
  assert.equal(fast.earlyDepthTriangles, depth)
  assert.equal(fast.triangles, base.triangles + depth)
  assert.equal(fast.nonEmptyDraws, base.nonEmptyDraws + 2)
  assert.equal(fast.shadowTriangles, 3 * 12 + 5 * 32)
  assert.equal(fast.visible, 17)
  assert.equal(fast.lod, 4)
  assert.equal(fast.visible, base.visible)
})
