import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DeviceMotion } from '../src/device-motion.js'
test('insertion, rejected throw, power latch, pause and fast-forward use a single clock', () => {
  const m = new DeviceMotion()
  m.insert = 0
  assert.equal(m.fuseOffset, 1)
  m.advance(0.4, 'panel')
  assert.equal(m.fuseOffset, 0)
  m.trip = 0
  m.advance(0.146, 'panel')
  assert.ok(m.lever(false) > 0.8)
  m.advance(0.4, 'panel')
  assert.equal(m.lever(false), 0)
  m.start('panel')
  assert.equal(m.lever(true), 0)
  m.advance(0.31, 'panel')
  assert.equal(m.lever(true), 1)
  m.advance(20, 'pause')
  assert.equal(m.elapsed, 0.31)
  assert.equal(m.advance(0.52, 'panel'), 'panel')
  assert.equal(m.advance(0.8, 'panel'), null)
  assert.equal(m.lever(true), 1)
})
test('the key can be seen before leaving the receiver and it retracts on skip', () => {
  const m = new DeviceMotion()
  m.start('radio')
  m.advance(0.721, 'radio')
  assert.equal(m.eject, 1)
  assert.equal(m.take, 0)
  m.advance(0.453, 'radio')
  assert.ok(m.take > 0 && m.take < 1)
  m.cancel()
  assert.equal(m.eject, 0)
  assert.equal(m.panel, null)
})
