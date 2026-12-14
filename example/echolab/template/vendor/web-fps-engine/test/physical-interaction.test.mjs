import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, OrthographicCamera, Vector3 } from 'three/webgpu'
import * as W from 'web-fps-engine'
import * as items from 'web-fps-engine/items'

const right = { axisX: 1, axisY: 0 }
const near = (value, expected, epsilon = 1e-7) =>
  assert.ok(
    Math.abs(value - expected) <= epsilon,
    'expected ' + expected + ' ±' + epsilon + ', received ' + value,
  )
const track = (value = 0, options = {}) =>
  new items.LinearTravel({ metres: 2, pixels: 200, follow: 23, ...options }, value)
const settle = (axis, hz = 60) => {
  for (let i = 0; i < hz * 3; i++) axis.step(1 / hz)
  return axis.value
}

test('public root and items expose identical physical interaction APIs', () => {
  for (const name of [
    'projectTrack',
    'gripReach',
    'GripMemory',
    'LinearTravel',
    'RailStroke',
    'DetentedDial',
    'LeverStroke',
    'GripInput',
  ]) {
    assert.equal(typeof items[name], 'function', name)
    assert.equal(W[name], items[name], name)
  }
})

test('arbitrary rails follow actual projected pixels from both faces and oblique perspectives', () => {
  let count = 0
  for (const aspect of [0.56, 1, 2.37]) {
    for (const camera of [
      new PerspectiveCamera(71, aspect, 0.01, 80),
      new OrthographicCamera(-aspect, aspect, 1, -1, 0.01, 80),
    ]) {
      for (const side of [-1, 1])
        for (const yaw of [-0.72, 0, 0.65]) {
          camera.position.set(1.8 * Math.sin(yaw), 1.7, side * 2.2)
          camera.lookAt(0, 0.8, 0)
          camera.rotateZ(0.12)
          camera.updateMatrixWorld()
          for (const axis of [
            new Vector3(1, 0, 0),
            new Vector3(0, 2, 0),
            new Vector3(0.2, 0.3, -1),
            new Vector3(-0.8, 0.36, 0),
          ]) {
            const c = new Vector3(0.39, 0.93, -0.14)
            const a = c.clone().project(camera)
            const b = c.clone().addScaledVector(axis, 0.001).project(camera)
            const dx = (b.x - a.x) * aspect,
              dy = a.y - b.y
            const d = items.projectTrack(camera, c, axis)
            near(d.axisX, dx / Math.hypot(dx, dy))
            near(d.axisY, dy / Math.hypot(dx, dy))
            const reverse = items.projectTrack(camera, c, axis.clone().negate())
            near(reverse.axisX, -d.axisX)
            near(reverse.axisY, -d.axisY)
            count++
          }
        }
    }
  }
  assert.equal(count, 144)
})

test('end-on and behind-eye cases have a stable, normalized fallback', () => {
  const c = new PerspectiveCamera()
  assert.deepEqual(items.projectTrack(c, { x: 0, y: 0, z: -2 }, { x: 0, y: 0, z: 1 }), { axisX: 0, axisY: 1 })
  assert.deepEqual(
    items.projectTrack(c, { x: 0.1, y: 0, z: 1 }, { x: 1, y: 2, z: 0 }, { axisX: 3, axisY: 4 }),
    { axisX: 0.6, axisY: 0.8 },
  )
  assert.throws(() => new items.RailStroke(track(), { axisX: 0, axisY: 0 }), RangeError)
  assert.throws(() => track(0, { pixels: 0 }), RangeError)
  assert.throws(() => track(NaN), RangeError)
})

test('view-model reach projects to the same screen point without stretching the arm', () => {
  const shoulder = new Vector3(0.358, -0.4, 0.089),
    camera = new PerspectiveCamera(59, 1.72, 0.02, 9)
  for (let i = -24; i <= 24; i++) {
    const p = new Vector3(i * 0.08, Math.sin(i) * 0.94, -1.6)
    const hand = p.clone().multiplyScalar(items.gripReach(p, shoulder, 0.895))
    near(hand.distanceTo(shoulder), 0.895)
    const q = p.project(camera)
    hand.project(camera)
    near(hand.x, q.x)
    near(hand.y, q.y)
  }
  assert.equal(items.gripReach({ x: 0, y: 0, z: -1 }, { x: 5, y: 0, z: 0 }, 0.5), 0)
  assert.equal(items.gripReach({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: -5 }, 0.5), 0)
})

test('release classification distinguishes between-frame swipe, quiet tap, long hold and cancellation', () => {
  for (const [name, dx, dy, ms, cancel, target] of [
    ['drag', 63, 2, 6, false, 0.362],
    ['tap', 2, -1, 239, false, 1],
    ['hold', 3, 1, 345, false, 0],
    ['drag', 0, 13, 100, false, 0],
    ['cancel', 194, 1, 40, true, 0],
  ]) {
    const a = track()
    const s = new items.RailStroke(a, right, { stamp: 70 })
    s.move(dx, dy)
    assert.equal(s.finish(cancel, 70 + ms), name)
    assert.equal(s.finish(!cancel), name, 'release is idempotent')
    s.move(90, 0)
    s.advance(0.2)
    near(settle(a), target)
    assert.equal(a.held, false)
  }
  const a = track(0.4)
  let s = new items.RailStroke(a, right)
  assert.throws(() => new items.RailStroke(a, right), /held/)
  s.advance(0.5)
  assert.equal(s.finish(), 'hold')
  s = new items.RailStroke(a, right, { source: 'pad' })
  assert.equal(s.finish(), 'hold', 'no one-tap pad trigger')
  s = new items.RailStroke(a, right)
  assert.equal(s.finish(false, undefined, true), 'hold', 'completed handoff suppresses assist')
  near(settle(a), 0.4)
})

test('coast is bounded, opposite swipes arrest motion, and a stationary hand never drifts', () => {
  const a = track(0.3)
  let s = new items.RailStroke(a, right)
  s.move(61, 0)
  s.advance(0.02)
  a.step(0.02)
  s.finish()
  assert.ok(a.target > 0.605 && a.target <= 0.652)
  const at = a.value
  s = new items.RailStroke(a, right)
  near(a.target, at)
  s.move(-33, 0)
  s.advance(0.1)
  settle(a)
  near(a.value, at - 33 / 200)
  s.finish()
  near(settle(a), at - 33 / 200)
  s = new items.RailStroke(a, right)
  s.move(115, 0)
  s.advance(0.01)
  a.step(0.01)
  const frozen = a.value
  s.finish(true)
  near(settle(a), frozen)
})

test('sampling at 24–240 Hz preserves travel, physical speed, volume, walking and source scaling', () => {
  for (const hz of [24, 30, 60, 90, 120, 144, 240]) {
    const a = track(0, { loudSpeed: 1 })
    const s = new items.RailStroke(a, { axisX: 3, axisY: 4 }, { source: 'touch', pixels: 90 })
    for (let i = 0; i < hz * 2; i++) {
      s.move(27 / (hz * 2), 36 / (hz * 2))
      s.advance(1 / hz)
      a.step(1 / hz)
    }
    near(a.target, 0.5)
    near(a.velocity, 0.5, 0.001)
    near(a.level, 0.5, 0.001)
    s.walk(0.43)
    s.advance(0.01)
    near(a.target, 0.715)
    settle(a, hz)
    s.finish()
    near(settle(a, hz), 0.715)
    near(a.level, 0)
    assert.equal(a.sound, null)
  }
})

test('buffered movement waits for transfer and obeys a moving obstacle without stored force', () => {
  const a = track(0.24)
  const s = new items.RailStroke(a, right)
  s.move(160, 0)
  s.advance(0.23, false)
  near(a.step(0.23), 0.24)
  s.advance(0.04, true)
  a.step(0.04, 0, 0.46)
  assert.equal(a.sound.kind, 'blocked')
  for (let i = 0; i < 60; i++) {
    s.move(9, 0)
    s.advance(1 / 60)
    assert.ok(a.step(1 / 60, 0, 0.46) <= 0.46)
  }
  assert.equal(a.sound, null)
  near(a.target, 0.46)
  near(a.step(0.15, 0, 0.31), 0.46)
  near(a.step(0.15, 0, 1), 0.46)
  s.move(-11, 0)
  s.advance(0.04)
  near(a.target, 0.405)
  s.finish(true)
  near(settle(a), 0.46)
})

test('recover a moving target only within reach, grace time, aim and line of sight', () => {
  const world = new W.SpatialWorld()
  const i = new items.InteractionSystem({ world })
  const t = i.add({ id: 'rail', x: 0.34, y: 1, z: -1.6, range: 2 })
  const eye = { x: 0, y: 1, z: 0 },
    p = { x: 0, z: 0, yaw: Math.PI - 0.01, pitch: 0 }
  const m = new items.GripMemory('rail', p, 8)
  p.yaw = -Math.PI + 0.01
  const resolve = (pose = p, time = 8.3) => m.resolve(i, pose, eye, time)
  assert.equal(resolve(), t)
  assert.equal(resolve(p, 8.74), null)
  assert.equal(resolve({ ...p, x: 0.3 }), null)
  assert.equal(resolve({ ...p, pitch: 0.2 }), null)
  i.hovered = i.add({ id: 'other', x: 0, y: 1, z: -1 })
  assert.equal(resolve(), null, 'another hovered target has priority')
  i.hovered = null
  i.setEnabled('rail', false)
  assert.equal(resolve(), null)
  i.setEnabled('rail', true)
  i.setPosition('rail', { x: 0.65, y: 1, z: -2.4 })
  assert.equal(resolve(), null)
  i.setPosition('rail', { x: 0.65, y: 1, z: -1.5 })
  assert.equal(resolve(), t)
  world.addAABB(-1, 0, -1.2, 1, 2, -1)
  assert.equal(resolve(), null)
})

test('spring lever rejects a short drag, activates once past threshold and ignores late samples', () => {
  for (const cancel of [false, true])
    for (const up of [33, 68, 119]) {
      const s = new items.LeverStroke(4, 140, { travel: 100 })
      near(s.move(4, 138), 0)
      assert.equal(s.moved, false)
      const value = Math.min(1, up / 100)
      near(s.move(108, 140 - up), value)
      near(s.step(0.3), value)
      assert.equal(s.release(cancel), !cancel && up >= 68)
      assert.equal(s.release(), false)
      near(s.move(20, 0), value)
      near(s.step(0.3), value * Math.exp(-6.6), 0.001)
      near(s.step(0.2), 0)
    }
  const reversed = new items.LeverStroke(100, 0, { travel: 60, direction: { axisX: -1, axisY: 0 } })
  near(reversed.move(46, 10), 0.9)
  near(reversed.move(96, 11), 4 / 60)
  assert.equal(reversed.release(), false)
})

test('detents reject chatter; rim travel unwraps, re-anchors across the spindle and reverses at a stop', () => {
  const d = new items.DetentedDial(7, 0, { initial: 8, detentPixels: 10 })
  assert.equal(d.move(7, 5.8), 8)
  assert.equal(d.move(7, 6), 9)
  assert.equal(d.move(7, 4.6), 9)
  assert.equal(d.move(7, 4), 8)
  assert.equal(d.move(7, 30), 11)
  const config = {
    initial: 3,
    cx: 0,
    cy: 0,
    radius: 100,
    unitsPerRadian: 1,
    min: 0,
    max: 4,
    finePerPixel: 0.02,
  }
  const rim = new items.DetentedDial(100, 0, config)
  near(rim.move(-100, 0), 3)
  near(rim.move(0, -100), 4)
  near(rim.move(-100, 0), 4 - Math.PI * 0.5)
  near(rim.move(-99, -10), 4 - Math.PI * 0.5 + Math.atan2(10, 99))
  const fine = new items.DetentedDial(0, 0, config)
  near(fine.move(3, 0), 3)
  near(fine.move(50, 0), 4)
  near(fine.move(31, 15), 3.32)
})

// The synthetic host exercises browser failure paths that are not portable
// between headless browsers (lost capture, pointer lock and controller loss).
function gripHost() {
  const target = new EventTarget(),
    doc = new EventTarget(),
    win = new EventTarget()
  target.ownerDocument = doc
  doc.defaultView = win
  doc.visibilityState = 'visible'
  const captured = new Set()
  target.setPointerCapture = (id) => captured.add(id)
  target.hasPointerCapture = (id) => captured.has(id)
  target.releasePointerCapture = (id) => captured.delete(id)
  let lock
  const input = {
    enabled: true,
    locked: false,
    target,
    touch: { used: false },
    invertY: false,
    onLock(fn) {
      lock = fn
      return () => {
        lock = null
      }
    },
    trigger: false,
    binding(name) {
      return ['use', 'jump', 'walk'].includes(name) ? {} : undefined
    },
    down(name) {
      return name === 'gripTrigger' && this.trigger
    },
    pressed(name) {
      return this.down(name)
    },
    releaseAll() {
      this.trigger = false
    },
  }
  const events = []
  let eligible = true
  const grip = new items.GripInput(input, {
    start(source, e, centered) {
      events.push([source, e?.pointerId, centered])
      return eligible
    },
    move(x, y) {
      events.push(['move', x, y])
    },
    end(cancel) {
      events.push([cancel ? 'cancel' : 'end'])
    },
  })
  const pointer = (type, id = 4, x = 20, y = 30, other = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: id,
      pointerType: 'mouse',
      clientX: x,
      clientY: y,
      button: 0,
      ...other,
    })
    const el = ['pointerdown', 'lostpointercapture'].includes(type) ? target : win
    el.dispatchEvent(event)
    return event
  }
  return {
    input,
    grip,
    events,
    pointer,
    captured,
    doc,
    win,
    lock(value) {
      input.locked = value
      lock?.(value)
    },
    eligible(value) {
      eligible = value
    },
  }
}

test('scene capture consumes only an accepted press, retains its owner and includes the final sample', () => {
  const h = gripHost(),
    { events, grip, pointer, captured } = h
  h.eligible(false)
  assert.equal(pointer('pointerdown').defaultPrevented, false)
  assert.equal(grip.source, null)
  h.eligible(true)
  assert.equal(pointer('pointerdown').defaultPrevented, true)
  assert.equal(grip.source, 'mouse')
  assert.ok(captured.has(4))
  pointer('pointermove', 58, -500, 910)
  pointer('pointerup', 58)
  pointer('pointermove', 4, 21, 28)
  pointer('pointerup', 4, 30, 26)
  assert.deepEqual(events, [
    ['mouse', 4, false],
    ['mouse', 4, false],
    ['move', 1, -2],
    ['move', 9, -2],
    ['end'],
  ])
  assert.equal(grip.source, null)
  pointer('pointerdown')
  pointer('lostpointercapture')
  pointer('pointerup')
  assert.equal(events.at(-1)[0], 'cancel')
  assert.equal(captured.size, 0)
  grip.dispose()
  assert.equal(pointer('pointerdown').defaultPrevented, false)
})

test('locked pointer uses native movement once and cancels on lock loss, blur, visibility and disabled input', () => {
  const { events, grip, pointer, doc, win, lock, input } = gripHost()
  lock(true)
  pointer('pointerdown')
  pointer('pointermove', 4, 20, 30, { movementX: -81, movementY: 3 })
  pointer('pointerup', 4, 20, 30, { movementX: -81, movementY: 3 })
  assert.deepEqual(events, [['mouse', 4, true], ['move', -81, 3], ['end']])
  pointer('pointerdown')
  lock(false)
  pointer('pointerdown')
  win.dispatchEvent(new Event('blur'))
  pointer('pointerdown', 4, 55, 22, { pointerType: 'touch' })
  assert.equal(input.touch.used, true)
  doc.visibilityState = 'hidden'
  doc.dispatchEvent(new Event('visibilitychange'))
  pointer('pointerdown')
  input.enabled = false
  grip.endFrame()
  assert.equal(events.filter((e) => e[0] === 'cancel').length, 4)
  assert.equal(grip.source, null)
  assert.equal(pointer('pointerdown').defaultPrevented, false)
  grip.dispose()
})

test('Canvas buttons work without elements, suppress duplicate owners and retain unclaimed taps for one frame', () => {
  const h = gripHost(),
    { grip, events } = h
  const button = (name, phase, id = 9, x = 15) =>
    grip.canvasButton(name, phase, { pointerId: id, clientX: x, clientY: 60, pointerType: 'touch' })
  assert.equal(button('unknown', 'down'), false)
  assert.equal(button('use', 'down'), true)
  assert.equal(button('use', 'down', 7), false)
  assert.equal(button('use', 'up', 7), false)
  assert.equal(button('walk', 'down', 6), true)
  assert.equal(grip.down('walk'), true)
  button('use', 'move', 9, 35)
  button('use', 'up', 9, 40)
  assert.deepEqual(events, [['touch', 9, true], ['move', 20, 0], ['move', 5, 0], ['end']])
  assert.equal(grip.pressed('use'), false)
  button('walk', 'cancel', 6)
  assert.equal(grip.pressed('walk'), false)
  h.eligible(false)
  button('use', 'down')
  button('use', 'up')
  assert.equal(grip.pressed('use'), true)
  assert.equal(grip.down('use'), false)
  grip.endFrame()
  assert.equal(grip.pressed('use'), false)
  button('walk', 'down')
  grip.releaseAll()
  assert.equal(grip.down('walk'), false)
  grip.dispose()
  assert.equal(button('walk', 'down'), false)
})

test('pad travel ignores look sensitivity and inversion, suppresses turning until neutral and survives disconnect', () => {
  const { input, grip, events, win } = gripHost()
  const pan = (dx, dy, rate) => {
    const out = { dx, dy }
    grip.padGrip(out, rate)
    return out
  }
  input.trigger = true
  input.invertY = true
  const zero = { dx: 0, dy: 0 }
  assert.deepEqual(pan(0.02, -0.01, 2), zero)
  assert.deepEqual(pan(0.08, -0.04, 8), zero)
  assert.deepEqual(events, [
    ['pad', undefined, true],
    ['move', 4.25, 2.125],
    ['move', 4.25, 2.125],
  ])
  input.trigger = false
  assert.deepEqual(pan(0.02, 0, 2), zero)
  assert.equal(events.at(-1)[0], 'end')
  assert.deepEqual(pan(0.01, 0, 2), zero)
  pan(0, 0, 2)
  assert.deepEqual(pan(0.01, 0, 2), { dx: 0.01, dy: 0 })
  input.trigger = true
  pan(0.08, 0.08, 2)
  win.dispatchEvent(new Event('gamepaddisconnected'))
  assert.equal(grip.source, null)
  assert.equal(events.at(-1)[0], 'cancel')
  grip.dispose()
})

test('overshoot and reversal in one event burst retain the last direction', () => {
  const a = track(0.4, { coast: 0 })
  const s = new items.RailStroke(a, right)
  s.move(420, 2)
  s.move(-52, 2)
  s.finish()
  near(settle(a), 0.74)
  const t = new items.RailStroke(a, right)
  t.move(-320, 0)
  t.move(33, 0)
  t.finish()
  near(settle(a), 0.165)
})
