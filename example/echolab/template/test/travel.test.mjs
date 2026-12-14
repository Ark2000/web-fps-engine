import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LinearTravel } from '../src/travel.js'
import { DRAWER, SLIDE, drawerFront, drawerLimit, doorLimit, doorCenter } from '../src/door.js'

const door = (p = 0) => new LinearTravel({ metres: SLIDE.travel, pixels: 312 }, p)
function sweep(seconds, hz) {
  const axis = door()
  axis.grab()
  const n = Math.round(seconds * hz)
  let speed = 0,
    level = 0
  for (let i = 0; i < n; i++) {
    axis.move(187 / n)
    axis.step(seconds / n)
    level = Math.max(level, axis.sound?.level || 0)
    speed = Math.max(speed, axis.speed)
  }
  axis.release()
  for (let i = 0; i < 3 * hz; i++) axis.step(1 / hz)
  return { speed, level, end: axis.value }
}

test('slide noise follows metres per second, independent of event and update rate', () => {
  for (const hz of [24, 30, 60, 90, 144, 240]) {
    const quick = sweep(0.38, hz),
      quiet = sweep(3.25, hz)
    assert.ok(quick.level > 0.9)
    assert.ok(quiet.level < 0.21 && quiet.level > 0.15)
    assert.ok(Math.abs(quiet.speed - ((187 / 312) * SLIDE.travel) / 3.25) < 0.003)
    assert.ok(Math.abs(quick.end - quiet.end) < 0.00001)
    assert.ok(Math.abs(quiet.end - 187 / 312) < 0.00001)
  }
})
test('click, cancel, drag and assisted motion respect separate stops', () => {
  const axis = door()
  axis.grab()
  axis.move(2)
  axis.release()
  assert.equal(axis.target, 1)
  axis.step(0.14)
  axis.grab()
  axis.move(100)
  axis.step(0.035)
  const frozen = axis.value
  axis.release(true)
  for (let i = 0; i < 144; i++) {
    assert.equal(axis.step(1 / 144), frozen)
    assert.equal(axis.sound, null)
  }
  axis.toggle()
  const lo = doorLimit(0.83)
  for (let i = 0; i < 90; i++) axis.step(1 / 30, lo)
  assert.ok(doorCenter(axis.value) + SLIDE.halfWidth + SLIDE.guard <= 0.83001)
  axis.step(0.036)
  assert.equal(axis.value, lo, 'standing clear does not restart an interrupted command')
})
test('drawer stops short of the torso including the swept corners and is quiet at rest', () => {
  for (let z = -0.37; z < 1.46; z += 0.04) {
    const x = -4.81
    const axis = new LinearTravel({ metres: DRAWER.travel, pixels: 179 }, 0)
    const limit = drawerLimit(x, z)
    axis.toggle()
    for (let i = 0; i < 180; i++) axis.step(1 / 60, 0, limit)
    const dz = Math.max(0, Math.abs(z - DRAWER.z) - DRAWER.halfWidth)
    assert.equal(axis.value, limit)
    assert.ok(Math.hypot(Math.max(0, x - drawerFront(axis.value) - DRAWER.lip), dz) >= DRAWER.guard - 0.0001)
    assert.equal(axis.sound, null)
  }
})
