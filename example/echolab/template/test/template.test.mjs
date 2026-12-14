import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STATIONS, JOURNAL, station, nextStation } from '../src/guide.js'
import { PIN, HZ, NOTES, BODY, SIGNAL, PLAYER, CAMERA, LIGHT_SECONDS } from '../src/profile.js'
import { cleanKeys, allowedKey, actions } from '../src/controls.js'
import { Captions, tracks, boothWalk } from '../src/tracks.js'
import { freshBag, freshState, snapshot, validSave, lightAction, stores } from '../src/state.js'

test('the same calibration settings drive the manual, journal and tape recording', () => {
  assert.match(PIN, /^\d{3}$/)
  assert.ok(HZ >= 88 && HZ <= 108 && Number.isInteger(HZ * 10))
  assert.ok(NOTES.length >= 2 && NOTES.every((n) => Number.isInteger(n) && n > 0 && n <= 4))
  assert.ok(SIGNAL.tolerance >= 0 && SIGNAL.start >= 88 && SIGNAL.start <= 108)
  assert.ok(station('panel').answer.includes(PIN))
  assert.ok(station('radio').answer.includes(HZ.toFixed(1)))
  assert.ok(station('radio').answer.includes(NOTES.join('、')))
  assert.ok(JOURNAL.some((x) => x.includes(PIN) && x.includes(HZ.toFixed(1))))
  const played = tracks.film.events
    .filter((e) => e.sound?.startsWith('tone'))
    .map((e) => Number(e.sound.slice(4)))
  assert.deepEqual(played, NOTES)
})
test('caption channels have independent lifetimes and respect accessibility settings', () => {
  const c = new Captions()
  const both = { subtitles: true, soundHints: true }
  c.cue('recording', 2)
  c.cue('knock', 3, 'soundHints')
  assert.equal(c.line(both), 'recording')
  assert.equal(c.line(both, true), 'knock')
  assert.equal(c.line({ subtitles: true }), 'recording')
  assert.equal(c.line({ soundHints: true }), 'knock')
  assert.equal(c.line({}), '')
  c.advance(2.25)
  assert.equal(c.line(both), 'knock')
  c.advance(1)
  assert.equal(c.line(both), '')
  c.cue('voice')
  c.clear()
  assert.equal(c.line(both), '')
})
test('recorded steps pan with the actor and do not change the note sequence', () => {
  const footsteps = tracks.film.events.filter((e) => e.sound === 'footstep_metal')
  assert.equal(footsteps.length, 5)
  for (const e of footsteps) {
    assert.equal(e.at[0], boothWalk.x(e.time))
    assert.equal(e.at[2], boothWalk.z)
  }
})
test('all track events run on a monotone timeline with valid camera poses', () => {
  for (const [id, track] of Object.entries(tracks)) {
    assert.equal(track.id, id)
    assert.equal(track.keys[0].time, 0)
    let t = -1
    for (const key of track.keys) {
      assert.ok(key.time > t && key.fov >= 28 && key.fov <= 90)
      for (const v of [key.pos, key.lookAt]) assert.ok(v.length === 3 && v.every(Number.isFinite))
      t = key.time
    }
    let prev = -1
    for (const e of track.events) {
      assert.ok(e.time >= prev && e.time <= t, id)
      prev = e.time
      if (e.type === 'caption') assert.ok(e.text && e.duration > 0)
      if (e.type === 'sfx') assert.ok(e.sound && e.gain > 0)
    }
  }
})
test('all eighteen demos can be stepped through exactly once before the index wraps', () => {
  let s = STATIONS[0]
  for (const expected of STATIONS) {
    assert.equal(s, expected)
    assert.ok(s.goal && s.text && s.where)
    s = nextStation(s.id)
  }
  assert.equal(s, STATIONS[0])
})
test('the camera and locomotion defaults agree, stamina has recovery headroom', () => {
  assert.equal(PLAYER.eye, CAMERA.eyeHeight)
  assert.equal(PLAYER.crouchEye, CAMERA.crouchEyeHeight)
  assert.ok(PLAYER.crouchSpeed < PLAYER.walkSpeed && PLAYER.walkSpeed < PLAYER.sprintSpeed)
  assert.ok(BODY.resumeAt > BODY.exhaustedAt && BODY.resumeAt <= 1)
  assert.ok(BODY.investigateAt > BODY.hallucinationAt && Math.min(...Object.values(LIGHT_SECONDS)) > 0)
})
test('alternate keys cannot shadow built-ins, reserved shortcuts or other bindings', () => {
  for (const action of Object.values(actions))
    for (const k of action.keys || []) assert.equal(allowedKey(k), false)
  for (const reserved of ['Escape', 'Enter', 'KeyB', 'KeyM', 'KeyR', 'KeyN', {}, null, 7])
    assert.equal(allowedKey(reserved), false)
  const cleaned = cleanKeys({
    forward: 'KeyJ',
    back: 'KeyJ',
    right: 'KeyD',
    left: 'KeyN',
    bogus: 'KeyY',
    hold: 'KeyK',
  })
  assert.deepEqual(cleaned, { forward: 'KeyJ', hold: 'KeyK' })
})
test('invalid light names and impossible active states are rejected without draining resources', () => {
  const s = freshState(),
    before = structuredClone(s.kit)
  for (const bad of [null, '', {}, 'other', 'constructor', ['torch']]) {
    assert.ok(lightAction(s.kit, bad))
    assert.deepEqual(s.kit, before)
  }
  for (const patch of [
    { mode: ['torch'] },
    { mode: 'lantern', lastMode: 'torch' },
    { lastMode: 'none' },
    { mode: 'scope', lastMode: 'scope', scope: 0 },
    { mode: 'torch', battery: 0 },
    { matches: 9 },
  ]) {
    s.kit = { ...before, ...patch }
    assert.equal(validSave(snapshot(s, freshBag())), false)
  }
})
test('a storage failure disables persistence only for its affected slot and keeps a playable copy', () => {
  const memory = new Map()
  const storage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem(key, text) {
      if (key.endsWith('.manual')) throw Error('quota')
      memory.set(key, text)
    },
    removeItem: (key) => memory.delete(key),
  }
  const slots = stores('quota.07', storage)
  const first = snapshot(freshState(), freshBag())
  assert.equal(slots.save.save(first), true)
  first.state.elapsed = 42
  assert.equal(slots.manual.save(first), false)
  assert.equal(slots.manual.persistent, false)
  assert.equal(slots.save.persistent, true)
  assert.equal(slots.manual.load().state.elapsed, 42)
  assert.equal(stores('quota.07', storage).save.load().state.elapsed, 0)
  memory.set(slots.save.key, 'bad json')
  assert.equal(slots.save.load(), null)
  assert.equal(slots.manual.load().state.elapsed, 42)
})

test('touchscreen lamp controls skip unavailable resources, do not consume matches when previewing', async () => {
  const { nextLight } = await import('../src/state.js')
  const { kit } = freshState()
  for (const expected of ['torch', 'lantern', 'lighter', 'scope', 'none']) {
    const copy = structuredClone(kit)
    assert.equal(nextLight(kit), expected)
    assert.deepEqual(kit, copy)
    lightAction(kit, expected)
  }
  Object.assign(kit, { matches: 0, battery: 0, scope: 0 })
  assert.equal(nextLight(kit), 'lighter')
  lightAction(kit, 'lighter')
  assert.equal(nextLight(kit), 'none')
})
test('all station pages have a specific touchscreen route', async () => {
  const { instructions, goalText } = await import('../src/guide.js')
  for (const s of STATIONS) {
    assert.ok(instructions(s, true).length > 15)
    assert.doesNotMatch(instructions(s, true) + goalText(s, true), /WASD|按 [A-Z]|左键|右键|Esc|Tab/)
    assert.equal(instructions(s, false), s.text)
  }
})

test('touch look converts CSS pixels to radians, remains stable across orientation and honors sensitivity', async () => {
  const { touchLookScale } = await import('../src/controls.js')
  const scale = touchLookScale(844, 390)
  assert.ok(83 * scale > 0.42 && 83 * scale < 0.49)
  assert.equal(scale, touchLookScale(390, 844))
  assert.equal(scale * 0.35, touchLookScale(390, 844, 0.35))
  assert.ok(touchLookScale(0, 0) <= 0.008)
  assert.ok(touchLookScale(1080, 1920) > 0.002)
})
