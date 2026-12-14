import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ITEMS,
  COLS,
  ROWS,
  CaseGrid,
  PuzzleBoard,
  freshBag,
  freshState,
  cleanSettings,
  DEFAULT_SETTINGS,
  validSave,
  snapshot,
  stores,
  encodeSave,
  decodeSave,
  lightAction,
  tickKit,
  tickBody,
  size,
  PIN,
  HZ,
  NOTES,
} from '../src/state.js'
import { PuzzleRules, SequenceLock, HoldProgress } from '../src/puzzles.js'
import { STATIONS, rehearsal } from '../src/guide.js'

function validGrid(g) {
  const used = new Set()
  for (const [id, p] of Object.entries(g.slots)) {
    assert.ok(g.has(id))
    const [w, h] = size(id, p.rot)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = p.x + i,
          y = p.y + j
        assert.ok(x >= 0 && x < COLS && y >= 0 && y < ROWS)
        const cell = x + y * COLS
        assert.ok(!used.has(cell), 'overlapping cells')
        used.add(cell)
      }
  }
  assert.equal(g.inv.list().length, Object.keys(g.slots).length)
}
test('every exercise is isolated, restorable and owns its prerequisites', () => {
  assert.equal(STATIONS.length, 18)
  assert.equal(new Set(STATIONS.map((s) => s.id)).size, 18)
  for (const { id } of STATIONS) {
    const { state, bag } = rehearsal(id)
    assert.ok(validSave(snapshot(state, bag)), id)
    validGrid(bag)
    const second = rehearsal(id)
    bag.remove('torch')
    state.kit.battery = 0
    assert.ok(second.bag.has('torch'))
    assert.equal(second.state.kit.battery, 1)
  }
})
test('grid rejects overlap, invalid rotations and out-of-range items', () => {
  const grid = freshBag(),
    data = grid.serialize()
  assert.ok(!grid.move('torch', 3, 1))
  assert.ok(!grid.move('torch', 7, 4, true))
  assert.ok(!grid.move('oil', 0, -1, true))
  assert.ok(!grid.move('oil', 0.5, 3))
  assert.ok(!grid.add('unknown'))
  assert.ok(!grid.pack('unknown'))
  assert.ok(!grid.add('oil'))
  assert.deepEqual(grid.serialize(), data)
  assert.ok(grid.move('torch', 0, 2, true))
  validGrid(grid)
})
test('inventory and slot layout agree after 2,000 deterministic drag and rotate attempts', () => {
  let seed = 9147
  const rng = (n) => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * n)
  }
  const g = new CaseGrid(),
    keys = Object.keys(ITEMS)
  for (const id of keys) assert.ok(g.add(id) || g.pack(id))
  const before = g.serialize()
  for (let i = 0; i < 2000; i++) {
    const id = keys[rng(keys.length)],
      x = rng(11) - 1,
      y = rng(8) - 1
    const p = { ...g.slots[id] },
      changed = g.move(id, x, y, !!rng(2))
    if (!changed) assert.deepEqual(g.slots[id], p)
    if (i % 151 === 0) assert.ok(g.pack())
    validGrid(g)
  }
  g.restore(before)
  assert.deepEqual(g.serialize(), before)
})
test('restoring a broken layout cannot destroy a working case', () => {
  const g = freshBag(),
    before = g.serialize()
  for (const change of [
    (d) => (d.slots.cell = d.slots.scope),
    (d) => delete d.slots.torch,
    (d) => (d.slots.crate = { x: 0, y: 1, rot: false }),
    (d) => (d.items.items[0][1] = 99),
    (d) => (d.items.items[2] = ['torch', 1]),
    (d) => (d.items.items[2][0] = 'ghost'),
  ]) {
    const d = structuredClone(before)
    change(d)
    assert.throws(() => g.restore(d))
    assert.deepEqual(g.serialize(), before)
  }
})
test('recipes are atomic on missing, duplicate and invalid components', () => {
  const g = freshBag()
  g.add('core')
  const start = g.serialize()
  assert.equal(g.combine(['cap', 'core'], 'fuse'), false)
  assert.equal(g.combine(['core', 'core'], 'fuse'), false)
  assert.equal(g.combine(['core'], 'unknown'), false)
  assert.deepEqual(g.serialize(), start)
  g.add('cap')
  assert.ok(g.combine(['cap', 'core'], 'fuse'))
  assert.ok(g.has('fuse') && !g.has('core') && !g.has('cap'))
})
test('generic puzzle effects roll back when the case rejects a reward', () => {
  const bag = freshBag(),
    flags = {}
  const rule = new PuzzleRules(flags, bag, {
    repair: { take: ['cell'], give: ['core', 'invalid'], once: 'repaired' },
  })
  const before = bag.serialize()
  assert.equal(rule.resolve('repair'), 'full')
  assert.deepEqual(flags, {})
  assert.deepEqual(bag.serialize(), before)
})
test('code, resource and auditory locks require the correct chain and are idempotent', () => {
  const bag = freshBag(),
    state = freshState(),
    board = new PuzzleBoard(state, bag)
  assert.equal(board.turnKey(), false)
  assert.equal(board.install(), false)
  assert.equal(board.enter(PIN), false)
  assert.equal(board.tone(1), 'blocked')
  for (const k of ['cap', 'core']) assert.ok(bag.add(k))
  assert.ok(board.combine() && board.install())
  assert.ok(!bag.has('fuse'))
  assert.ok(!board.enter('0' + PIN))
  assert.ok(board.enter(PIN))
  state.frequency = HZ
  assert.equal(board.canPlay, false)
  bag.add('tape')
  state.frequency = HZ + 0.3
  assert.equal(board.tone(1), 'blocked')
  state.frequency = HZ
  assert.equal(board.tone(NOTES[0]), 'partial')
  assert.equal(board.tone((NOTES[1] % 4) + 1), 'wrong')
  assert.deepEqual(board.sequence, [])
  for (const k of NOTES) board.tone(k)
  assert.ok(bag.has('key'))
  assert.ok(board.turnKey())
  assert.ok(!bag.has('key'))
  for (const k of NOTES) board.tone(k)
  assert.ok(!bag.has('key'))
  assert.ok(board.turnKey())
  assert.ok(validSave(snapshot(state, bag)))
})
test('a timed sequence resets on a wrong token or overdue press', () => {
  const lock = new SequenceLock(['lo', 'hi', 'lo'], { maxGap: 2 })
  assert.equal(lock.push('lo', 0), 'partial')
  assert.equal(lock.push('hi', 4), 'wrong')
  assert.equal(lock.push('lo', 5), 'partial')
  assert.equal(lock.push('hi', 7), 'partial')
  assert.equal(lock.push('lo', 8), 'solved')
  assert.equal(lock.entered.length, 0)
})
test('developing lever decays on release and clamps at both endpoints', () => {
  const h = new HoldProgress(2, 4)
  assert.equal(h.update(1, true), 0.5)
  assert.equal(h.update(1, false), 0.25)
  assert.equal(h.update(1.6, true), 1)
  assert.equal(h.update(20, false), 0)
})
test('independent light sources deplete correctly and preserve the current one on failure', () => {
  const k = freshState().kit
  assert.equal(lightAction(k, 'torch'), '')
  assert.ok(tickKit(k, 145))
  assert.equal(k.battery, 0)
  assert.equal(k.mode, 'none')
  lightAction(k, 'scope')
  assert.ok(tickKit(k, 68))
  assert.equal(k.scope, 0)
  lightAction(k, 'lantern')
  assert.equal(k.matches, 3)
  tickKit(k, 59)
  assert.equal(k.fuel, 0.5)
  assert.ok(tickKit(k, 61))
  lightAction(k, 'lighter')
  tickKit(k, 1e5)
  assert.equal(k.mode, 'lighter')
  for (const id of ['lantern', 'torch', 'scope']) assert.ok(lightAction(k, id))
  assert.equal(k.mode, 'lighter')
})
test('stamina exhaustion has hysteresis, darkness raises pulse and safe light restores sanity', () => {
  const v = freshState().vitals
  const run = (t, o, fps = 60) => {
    let bpm
    for (let i = 0; i < t * fps; i++) bpm = tickBody(v, 1 / fps, o)
    return bpm
  }
  assert.ok(run(7, { sprint: true }) > 110)
  assert.ok(v.worn)
  run(1, {})
  assert.ok(v.worn)
  run(4, {})
  assert.ok(!v.worn)
  const rate = run(15, { dark: true, hold: true })
  assert.ok(rate > 120 && v.sanity < 0.6 && v.breath === 0)
  assert.ok(run(11, { safe: true }) < 80)
  assert.equal(v.sanity, 1)
  assert.equal(v.breath, 1)
})
test('physiology does not depend on frame rate', () => {
  const states = [30, 60, 120].map((fps) => {
    const v = freshState().vitals
    for (let i = 0; i < 8 * fps; i++) tickBody(v, 1 / fps, { dark: true, danger: 0.13 })
    return v
  })
  for (const k of ['sanity', 'darkness', 'stress']) assert.ok(Math.abs(states[0][k] - states[2][k]) < 0.003)
})
test('export/import round trip retains progression and rejects corrupt or newer saves', () => {
  const { state, bag } = rehearsal('chase'),
    s = snapshot(state, bag)
  const encoded = encodeSave(s)
  assert.deepEqual(decodeSave(encoded), s)
  assert.throws(() => decodeSave('{'))
  assert.throws(() => decodeSave(JSON.stringify({ format: 'echo-lab', version: 2, data: s })))
  assert.throws(() => decodeSave(' '.repeat(132000)))
  for (const breakIt of [
    (s) => (s.state.progress.power = false),
    (s) => (s.state.pose.z = -200),
    (s) => (s.state.pose.x = 3.9),
    (s) => (s.state.kit.mode = 'ghost'),
    (s) => (s.state.vitals.sanity = 1.5),
    (s) => (s.state.kit.battery = Infinity),
    (s) => (s.state.progress.hall = 29),
    (s) => (s.state.progress.reel = true),
    (s) => (s.state.pose.pitch = NaN),
    (s) => (s.state.vitals.darkness = -1),
    (s) => (s.state.serial = 4),
    (s) => (s.state.kit.matches = -1),
    (s) => (s.state.notes = 'junk'),
    (s) => (s.state.progress.drawer = '0'),
  ]) {
    const d = structuredClone(s)
    breakIt(d)
    assert.equal(validSave(d), false)
  }
})
test('memory storage preserves manual and automatic slots independently without browser storage', () => {
  const st = stores('test.07', null)
  const s = snapshot(freshState(), freshBag())
  st.save.save(s)
  s.state.elapsed = 32
  st.manual.save(s)
  assert.equal(st.save.load().state.elapsed, 0)
  assert.equal(st.manual.load().state.elapsed, 32)
  st.save.clear()
  assert.equal(st.save.load(), null)
  assert.equal(st.manual.load().state.elapsed, 32)
})
test('settings accepts only valid values and types', () => {
  const s = cleanSettings({
    quality: 'ultra!',
    fov: 200,
    motion: 0,
    volume: '1',
    brightness: 1.55,
    film: false,
    extra: 7,
  })
  assert.deepEqual(s, { ...DEFAULT_SETTINGS, motion: 0, brightness: 1.55, film: false })
})
