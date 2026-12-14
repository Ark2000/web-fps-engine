import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { FrameTrace, Residency, SceneWriter, STRIDE, distribution } from '../dist/runtime/index.js'
import { bundle, provenance, reference } from '../example/mall/build.mjs'

const { api } = await bundle()
const { Game, Replay, RouteAudio, LEVELS, STILL, DURATION, LIGHTING, PHASES, phaseAt, cameraAt, renderOptions } = api
await api.initSimulation()
const standard = api.compileMall('standard')
const logicalData = (mall) => mall.scene.data.subarray(0, mall.scene.count * STRIDE)
const original = logicalData(standard).slice()
function gameTest(fn) {
  const game = new Game(standard)
  try {
    fn(game)
  } finally {
    game.dispose()
  }
  assert.ok(
    Buffer.from(logicalData(standard).buffer, 0, original.byteLength).equals(Buffer.from(original.buffer)),
    'the game must restore the exact scene on close',
  )
}
function ticks(game, count, input = STILL) {
  for (let i = 0; i < count; i++) game.step(1 / 60, input)
}

test('Bilinear HUD samples stay inside their glyph cells at non-integer scales', () => {
  const ui = new api.Dashboard()
  ui.text(Array.from({ length: 94 }, (_, i) => String.fromCharCode(i + 33)).join(''), 0.25, 0.5, 17)
  const quads = ui.finish()
  assert.equal(quads.length, 94 * 12)
  for (let i = 1; i < 95; i++) {
    const start = (i - 1) * 12 + 4
    const [u, v, w, h] = quads.subarray(start, start + 4)
    const x = (i % 64) * 64
    const y = 1536 + Math.floor(i / 64) * 80
    assert.ok(u >= x + 0.5 && v >= y + 0.5 && u + w <= x + 63.5 && v + h <= y + 79.5)
  }
})

test('Mall v1.0 workload lock, profile controls and lighting schedule', () => {
  assert.equal(provenance().locked, true, 'Version workload changes separately and preserve the v1.0 inputs')
  assert.deepEqual(
    reference(),
    JSON.parse(fs.readFileSync(new URL('../example/mall/reference.lock.json', import.meta.url))),
  )
  const contract = JSON.parse(fs.readFileSync(new URL('../example/mall/contract.json', import.meta.url)))
  assert.equal(contract.id, api.VERSION)
  assert.equal(contract.route.seed, api.SEED)
  assert.equal(contract.route.collapseAt, api.COLLAPSE)
  assert.equal(contract.route.physicsHz, api.TICK_HZ)
  assert.deepEqual(contract.quality.lighting, LIGHTING)
  assert.deepEqual(renderOptions('nativeReference'), renderOptions('webHigh'))
  assert.deepEqual(renderOptions('nativeStandard'), renderOptions('webCompatible'))
  assert.equal(DURATION, 160)
  assert.equal(PHASES.length, 8)
  assert.deepEqual(new Set(Array.from({ length: DURATION }, (_, t) => cameraAt(t).light)), new Set(LIGHTING))
  assert.equal(cameraAt(0).light, 'business')
  assert.equal(cameraAt(94).torch, true)
  assert.equal(cameraAt(111).eye[1], cameraAt(111).lift + 1.68)
  assert.deepEqual(cameraAt(160).eye, cameraAt(0).eye)
  assert.deepEqual(cameraAt(160).look, cameraAt(0).look)
  assert.throws(() => cameraAt(NaN), RangeError)
})

test('All 9600 deterministic camera positions are clear of opaque architecture', () => {
  const count = Array(8).fill(0)
  for (let i = 0; i < api.TICK_HZ * DURATION; i++) {
    const t = i / api.TICK_HZ
    const [x, y, z] = cameraAt(t).eye
    count[phaseAt(t)]++
    assert.ok(!standard.world.blocked(x, y - 0.16, z, 0.12, 0.4), 'camera collision at ' + t)
  }
  assert.deepEqual(count, Array(8).fill(1200))
})

test('Tier prefixes, referenced inventory, LRU uploads and real stress activation', () => {
  let prefix
  for (const tier of ['standard', 'high', 'extreme']) {
    const target = LEVELS[tier]
    const mall = tier === 'standard' ? standard : api.compileMall(tier)
    const data = logicalData(mall)
    if (prefix)
      assert.ok(Buffer.from(data.buffer, 0, prefix.byteLength).equals(prefix), 'changed object identity on ' + tier)
    prefix = Buffer.from(data.buffer, 0, data.byteLength)
    const n = mall.inventory()
    for (const [key, source] of Object.entries({
      instances: 'objects',
      meshes: 'meshes',
      triangles: 'triangles',
      materials: 'materials',
      textureRegions: 'textures',
      lights: 'lights',
      emitters: 'audio',
      animated: 'animated',
    })) {
      assert.ok(n[key] >= target[source], tier + ' misses ' + source)
    }
    assert.deepEqual(n.floors, { above: 5, below: 2 })
    assert.ok(n.floorArea >= 100000 && n.floorArea <= 150000)
    assert.equal(n.shops, 120)
    assert.equal(n.accessible, n.shops)
    assert.equal(n.elevators, 6)
    assert.equal(n.escalators, 24)
    assert.deepEqual(n.supermarket, {
      products: 34880,
      shelving: 242,
      carts: 60,
      fixtures: 144,
      meshes: 160,
      variants: 768,
    })
    const pages = new Residency(mall.scene, target.residency)
    let out = 0,
      uploads = 0
    for (let t = 0; t <= 160; t += 0.5) {
      const frame = pages.update(cameraAt(t).eye, (offset, source, count) => {
        assert.ok(count <= source.length)
        assert.ok(offset + count * 4 <= pages.capacity * STRIDE * 4)
        uploads++
      })
      assert.equal(frame.missed, 0, tier + ' dropped detail at ' + t)
      assert.ok(frame.candidates <= n.instances)
      assert.ok(frame.resident <= target.residency)
      out += frame.evicted
    }
    assert.ok(uploads > 320 && out > 0)
    pages.dispose()
    const replay = new Replay(mall)
    try {
      replay.frame(121.99)
      assert.equal(replay.stock.active, 0)
      replay.frame(122)
      assert.equal(replay.stock.active, target.bodies)
      replay.frame(122.9)
      assert.ok(replay.stock.contacts > 0)
      assert.throws(() => replay.frame(120), /monotonic/)
    } finally {
      replay.dispose()
    }
  }
})

test('Identical body poses and stereo mix on different render cadences, reset after disposal', () => {
  const run = (times) => {
    const replay = new Replay(standard),
      audio = new RouteAudio(standard)
    try {
      for (const t of times) {
        replay.frame(t)
        audio.advance(t)
      }
      return {
        data: standard.specials.slice(0, 50).map((i) => logicalData(standard).slice(i * STRIDE, (i + 1) * STRIDE)),
        audio: audio.summary(),
      }
    } finally {
      replay.dispose()
      audio.dispose()
    }
  }
  const first = run([0, 80, 121, 122, 123.5])
  const second = run([0, 80.3, 122.21, 122.39, 122.91, 123.12, 123.5])
  assert.deepEqual(first, second)
  assert.ok(first.audio.peak > 0 && first.audio.peak <= 1 && first.audio.cues === 6)
  assert.ok(Buffer.from(logicalData(standard).buffer, 0, original.byteLength).equals(Buffer.from(original.buffer)))
})

test('Each moving escalator traverses exactly one storey and every lift serves every floor', () =>
  gameTest((game) => {
    for (const e of standard.escalators) {
      const sign = Math.sign(e.speed),
        y = e.base + (sign < 0 ? 6 : 0)
      Object.assign(game.position, { x: e.x, y, z: -6.48 * sign })
      game.yaw = sign > 0 ? Math.PI : 0
      ticks(game, 190, { ...STILL, forward: 1 })
      assert.equal(game.position.y, y + sign * 6)
    }
    for (const el of standard.lifts) {
      Object.assign(game.position, { x: Math.sign(el.x) * 45.5, y: 0, z: el.z })
      for (const floor of [4, 3, 2, 1, 0, -1, -2, 0]) {
        game.press('KeyE')
        for (let t = 0; t < 610 && game.panel !== 'lift'; t++) ticks(game, 1)
        assert.equal(game.panel, 'lift')
        for (let i = 0; i < 7 && game.selection !== floor; i++)
          game.press(game.selection < floor ? 'ArrowUp' : 'ArrowDown')
        game.press('KeyE')
        for (let t = 0; t < 680 && !game.walking; t++) ticks(game, 1)
        const { x, y, z } = game.position
        assert.ok(game.walking && !standard.world.blocked(x, y, z, 0.25))
        assert.equal(y, floor * 6)
      }
    }
  }))

test('Pick a visible shelf product, carry it, release it to gravity and restore on reset', () =>
  gameTest((game) => {
    Object.assign(game.position, { x: -17.5, y: -6, z: 2 })
    game.yaw = Math.PI / 2
    game.pitch = 0
    const id = game.stock.candidate(game.view)
    assert.ok(standard.productIds.includes(id))
    const before = logicalData(standard)[id * STRIDE]
    game.press('KeyE')
    ticks(game, 90)
    assert.ok(game.stock.carrying)
    assert.ok(logicalData(standard)[id * STRIDE] < before - 0.45)
    game.press('KeyE')
    ticks(game, 180)
    assert.ok(!game.stock.carrying)
    const y = logicalData(standard)[id * STRIDE + 1]
    assert.ok(y > -6 && y < -5.7)
  }))

test('Agent input replays the complete mission through movement, elevator calls, a wrong PIN and recovery', () =>
  gameTest((game) => {
    assert.throws(() => api.stepAgent(game, { frames: 3601 }), RangeError)
    assert.throws(() => api.stepAgent(game, { input: { forward: Infinity } }), TypeError)
    const lines = fs
      .readFileSync(new URL('../example/mall/tests/escape.jsonl', import.meta.url), 'utf8')
      .trim()
      .split(/\r?\n/)
    const story = lines.map((line) => {
      const obs = api.stepAgent(game, JSON.parse(line))
      if (obs.panel === 'code' && game.code.length === 0) {
        for (const k of '1234') game.press('Digit' + k)
        assert.equal(game.stage, 2)
        assert.equal(game.code, '')
        assert.match(game.notice, /DENIED/)
      }
      return obs
    })
    assert.equal(story[5].floor, 'B1')
    assert.equal(story[7].stage, 2)
    assert.ok(story[7].activeBodies > 0)
    assert.equal(story[10].floor, '1F')
    assert.equal(story.at(-1).panel, 'end')
    assert.equal(story.at(-1).stage, 3)
  }))

test('Measured frame pacing is time-weighted, nearest-rank and explicit about unavailable metrics', () => {
  const trace = new FrameTrace()
  for (const ms of [4, 10, 51, 15]) {
    trace.record(
      {
        frameMs: ms,
        readbackWaitMs: ms - 2,
        mainMs: 2,
        simulationMs: 0.2,
        physicsMs: 0,
        audioVoices: 0,
        audioMs: 0,
        processBytes: null,
        heapBytes: null,
        activeBodies: 0,
        contacts: 0,
      },
      { stream: { candidates: 80, missed: 0 } },
      { gpuMs: null, passes: null, visible: 20, triangles: 240 },
    )
  }
  const summary = trace.summarize()
  assert.equal(summary.fps, 50)
  assert.equal(summary.metrics.frameMs.p50, 10)
  assert.equal(summary.metrics.readbackWaitMs.p50, 8)
  assert.equal(summary.metrics.readbackWaitMs.samples, trace.count)
  assert.equal(summary.metrics.frameMs.p999, 51)
  assert.equal(summary.metrics.culled.mean, 60)
  assert.equal(summary.over50ms, 1)
  assert.equal(summary.gpuPassMs, null)
  assert.equal(summary.metrics.processBytes, null)
  assert.equal(summary.metrics.gpuMs, null)
  assert.equal(trace.export().frames[0].length, trace.export().columns.length)
  assert.equal(distribution(new Float64Array()), null)
  assert.equal(distribution(Float64Array.from({ length: 1000 }, (_, i) => 1000 - i)).p999, 999)
  assert.equal(api.retention([98, 100, 104]).withinFivePercent, true)
  assert.equal(api.retention([90, 100, 106]).withinFivePercent, false)
  assert.equal(api.retention([null, null, null]), null)
})

test('Efficiency rejects changes to quality, GPU vendor, cache, machine and scene identity', () => {
  const fixture = (profile) => ({
    profile,
    workload: 'fixture',
    engine: 'one',
    locked: true,
    tier: 'standard',
    acceptance: { eligible: true, score: 100 },
    cache: 'warm',
    platform: { runtime: api.THRESHOLDS[profile].runtime, machine: 'same', adapter: { vendor: 'amd' } },
    settings: { ...renderOptions(profile), durationSeconds: 160 },
    summary: { fps: profile === 'nativeStandard' ? 120 : 90, metrics: { frameMs: { p99: 12 } } },
  })
  const n = fixture('nativeStandard'),
    w = fixture('webCompatible')
  const pair = api.pairReports(n, w)
  assert.equal(pair.webToNativeFpsPercent, 75)
  assert.deepEqual([pair.nativeFps, pair.webFps, pair.nativeP99Ms, pair.webP99Ms], [120, 90, 12, 12])
  for (const change of [
    { workload: 'two' },
    { cache: 'cold' },
    { locked: false },
    { engine: 'diff' },
    { platform: { ...w.platform, machine: 'other' } },
    { platform: { ...w.platform, adapter: { vendor: 'nvidia' } } },
    { acceptance: { eligible: false } },
    { settings: { ...w.settings, shadowSize: 512 } },
    { settings: { ...w.settings, occlusion: false } },
  ]) {
    assert.throws(() => api.pairReports(n, { ...w, ...change }), /Efficiency/)
  }
})

test('A small GPU budget counts missed objects and evicts only unneeded pages', () => {
  const s = new SceneWriter()
  const mat = s.material({ color: 0xffffff, roughness: 1 })
  for (const x of [0, 12, 50]) s.add(s.bank.box, mat, x, 0, 0, 1, 1, 1, 0, 0, 1, 15)
  const cache = new Residency(s, 1)
  assert.equal(cache.update([0, 0, 0], () => {}).missed, 1)
  const result = cache.update([50, 0, 0], () => {})
  assert.equal(result.evicted, 1)
  assert.equal(result.missed, 0)
  assert.equal(cache.positions[0], -1)
  assert.ok(cache.positions[2] >= 0)
})
