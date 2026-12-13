import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FrameCapture, SightGate, SpatialWorld, CellBatch, RenderPipeline } from '../dist/index.js'
import { BoxGeometry, MeshBasicMaterial, Matrix4, PerspectiveCamera, Group } from 'three/webgpu'
test('dense grid does not lose a near obstacle after the 256th candidate', () => {
  const world = new SpatialWorld()
  for (let i = 0; i < 300; i++) world.addBox({ x: 0, y: 10, z: 0, w: 1, h: 1, d: 1 })
  const id = world.addBox({ x: 0, y: 1, z: 0, w: 1, h: 2, d: 1 })
  assert.ok(world.blocked(0, 0, 0))
  world.updateAABB(id, 9, 10, -0.5, 0.5)
  assert.ok(world.blocked(9.5, 0, 0))
  assert.ok(!world.blocked(0, 0, 0))
  world.updateAABB(id, -10, -9, -0.5, 0.5)
  assert.ok(world.raycast({ x: -9.5, y: 1, z: 4 }, { x: 0, y: 0, z: -1 }, 6))
})
test('capture aligns completed frame and ignores interruption, sorted metrics leave trace intact', () => {
  const cap = new FrameCapture(2)
  const record = (interval, draws) => cap.record({ interval, submit: 1, draws, triangles: draws * 12 })
  record(1200, 6)
  record(50, 7)
  cap.interrupt()
  record(4000, 10)
  assert.ok(record(10, 14))
  const data = cap.report(true)
  assert.deepEqual(data.trace, [
    [50, 1, 6, 72],
    [10, 1, 10, 120],
  ])
  assert.equal(data.intervalMs.p95, 50)
  assert.equal(data.over33ms, 1)
  assert.equal(data.fps, 1000 / 30)
  assert.equal(cap.count, 2)
})
test('frustum gate respects parent transforms, both endpoints and re-arming', () => {
  const gate = new SightGate(),
    group = new Group(),
    cam = new PerspectiveCamera(50, 1, 0.1, 50)
  group.add(cam)
  group.position.x = 12
  gate.begin(cam)
  assert.ok(gate.visible(12, 0, -4))
  assert.ok(!gate.visible(0, 0, -4))
  assert.ok(!gate.ready('a', 1, false, false))
  assert.ok(!gate.ready('a', 1, true, false))
  assert.ok(!gate.ready('a', 1, false, true))
  assert.ok(gate.ready('a', 0.3, false, false))
  assert.ok(!gate.ready('a', 0.3, false, false))
})
test('cell batches copy transforms, keep distinct materials and span all geometry', () => {
  const b = new CellBatch(5),
    g = new BoxGeometry(),
    m = new MeshBasicMaterial(),
    t = new Matrix4()
  for (const x of [0, 1, 9]) b.add(g, m, t.makeTranslation(x, 0, 0), 0xaabbcc)
  b.add(g, m.clone(), t)
  const group = b.finish()
  assert.equal(group.children.length, 3)
  assert.equal(group.userData.instances, 4)
  assert.equal(group.children[0].count, 2)
  assert.equal(group.children[0].instanceMatrix.array[12], 0)
  assert.equal(b.finish().children.length, 0)
})
test('physical capture resolution survives a CSS resize and restores normal scaling', () => {
  const camera = new PerspectiveCamera()
  const pipe = Object.assign(Object.create(RenderPipeline.prototype), {
    engine: {
      tier: { dpr: 1, maxPixels: 1280 * 720 },
      caps: { maxTexture: 4096 },
      renderer: { setPixelRatio() {}, setSize() {} },
    },
    camera,
    userScale: 1,
    uniforms: { pixel: { value: { set() {} } }, near: {}, far: {} },
    cssWidth: 800,
    cssHeight: 600,
  })
  pipe.setFixedViewport({ width: 3840, height: 2160 })
  pipe.resize(480, 320)
  assert.deepEqual([pipe.renderWidth, pipe.renderHeight, camera.aspect], [3840, 2160, 16 / 9])
  assert.throws(() => pipe.setFixedViewport({ width: 8000, height: 2000 }), RangeError)
  pipe.setFixedViewport(null)
  assert.deepEqual([pipe.renderWidth, pipe.renderHeight, camera.aspect], [480, 320, 1.5])
})
