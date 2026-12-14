import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerformanceMeter, performanceSetting } from '../dist/index.js'

test('performance toggle and elapsed frame intervals', () => {
  assert.equal(performanceSetting().value, false)
  assert.equal(performanceSetting(true).value, true)
  const meter = new PerformanceMeter()
  for (let i = 0; i < 24; i++) assert.match(meter.sample(1280, 720, i * 1000 / 60), /— FPS/)
  assert.equal(meter.sample(1280, 720, 400), '60 FPS   16.67 ms   1280×720')
  assert.equal(meter.sample(800, 600, 800), '3 FPS   400.00 ms   800×600')
  meter.reset()
  assert.match(meter.sample(800, 600, 5000), /— FPS/)
})
