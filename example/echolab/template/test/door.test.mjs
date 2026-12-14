import { SLIDE, doorCenter, doorLimit, doorFace, doorContact, DoorGrip } from '../src/door.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'

test('the same sliding door opens from either side and cannot close through the player', () => {
  assert.equal(doorFace(-4), 1)
  assert.equal(doorFace(-7), -1)
  for (let x = -0.67; x < 1.48; x += 0.01) {
    const edge = doorCenter(doorLimit(x)) + SLIDE.halfWidth
    assert.ok(edge + SLIDE.guard <= x + 0.00001)
  }
  const a = doorContact({}, 0.45, 1, 1),
    b = doorContact({}, 0.45, -1, 1)
  assert.equal(a.x, b.x)
  assert.ok(a.z > SLIDE.depth && b.z < SLIDE.depth)
})
test('the hand transfers to the pull and keeps contact through the full door travel', () => {
  for (const hz of [30, 60, 120]) {
    for (const side of [-1, 1]) {
      const grip = new DoorGrip(side, 0, true),
        point = {}
      for (let frame = 0; frame <= hz * 2; frame++) {
        grip.advance(1 / hz, frame / (2 * hz), point)
        assert.ok(point.x >= SLIDE.minX && point.x <= SLIDE.maxX)
      }
      assert.equal(grip.transfer, 1)
      assert.ok(Math.abs(point.x - doorCenter(1) - SLIDE.pull) < 1e-5)
      assert.ok(grip.release < 0.00001)
    }
  }
})
