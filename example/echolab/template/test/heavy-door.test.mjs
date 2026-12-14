import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HeavyDoor } from '../src/heavy-door.js'
import { SLIDE } from '../src/door.js'

for (const hz of [24, 60, 144, 240]) {
  test('heavy door respects acceleration and speed at ' + hz + ' Hz', () => {
    const door = new HeavyDoor()
    door.grab()
    door.move(5000)
    let frames = 0
    while (door.value < 1 && frames < 3 * hz) {
      const before = door.value
      door.step(1 / hz)
      assert.ok((door.value - before) * hz * SLIDE.travel <= 1.550001)
      if (!frames) assert.ok(door.velocity <= 3.401 / hz)
      frames++
    }
    assert.ok(frames / hz > 2.1 && frames / hz < 2.2)
    assert.equal(door.value, 1)
    assert.equal(door.sound.kind, 'stop')
  })
}
test('release discards pointer backlog and stops within braking distance', () => {
  const door = new HeavyDoor()
  door.grab()
  door.move(900)
  door.step(.55)
  const at = door.value
  door.release(false, true)
  for (let i = 0; i < 90; i++) door.step(1 / 60)
  assert.ok(door.value > at && (door.value - at) * SLIDE.travel < .24)
  assert.equal(door.velocity, 0)
})
test('reversal brakes first, and collision prevents closing on the player', () => {
  const door = new HeavyDoor(.6)
  door.grab()
  door.move(500)
  door.step(.45)
  door.move(-500)
  door.step(.05)
  assert.ok(door.velocity > 0 && door.velocity < 1.55)
  for (let i = 0; i < 180; i++) {
    door.step(1 / 60, .57)
    assert.ok(door.value >= .57)
  }
  assert.equal(door.value, .57)
  assert.equal(door.velocity, 0)
  assert.ok(door.blocked)
})
