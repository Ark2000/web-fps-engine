import test from 'node:test'
import assert from 'node:assert/strict'
import { checkSeries, csv, checkCapture, rows } from '../example/mall/verify.mjs'

function pairs() {
  return ['cold', 'warm'].flatMap((cache) =>
    [1, 2, 3].map((iteration) => ({
      platform: {
        machine: 'qa',
        runtime: 'native',
        adapter: { vendor: 'test', fallback: false, timestamps: false },
        mode: 'throughput',
      },
      profile: 'nativeStandard',
      build: '1'.repeat(64),
      settings: { width: 1280 },
      cache,
      iteration,
    })),
  )
}

test('Capture sets require intact, paired series and a constant build', () => {
  const records = pairs()
  assert.deepEqual(checkSeries(records, ['nativeStandard']), [])
  assert.match(checkSeries([...records, records[0]])[0], /Duplicate/)
  assert.match(checkSeries(records.slice(0, -1))[0], /incomplete/)
  assert.match(checkSeries(records, ['nativeStandard', 'webCompatible'])[0], /Missing/)
  assert.throws(() => checkSeries(records, undefined, 2))
  records[5].build = '2'
  assert.match(checkSeries(records)[0], /Build changed/)
  records[5].settings.width = 1920
  assert.ok(checkSeries(records).some((m) => m.includes('settings')))
})

test('CSV columns cover optional passes, preserve empty values and quote input', () => {
  const text = csv([
    { name: 'a,"b"', frames: 20, gpuMs: null },
    { name: '=2+2', frames: 25, gpuMs: 3, shadowMs: 0.125 },
  ])
  assert.equal(text, '\uFEFFname,frames,gpuMs,shadowMs\r\n"a,""b""",20,,\r\n"\'=2+2",25,3,0.125\r\n')
})

test('Integrity checks preserve valid performance misses and flag broken samples', () => {
  const common = { reference: 'Mall', workload: 'scene', revision: 'rev', engine: 'engine', locked: true, seed: 1 }
  const def = { runtime: 'native', tier: 'standard', width: 1280, height: 720, fps: 60, p99: 22 }
  const q = { bodies: 50, lod: 32, shadows: 1024, residency: 896, reflectionSteps: 0 }
  const scene = {
    ...common,
    inventory: { standard: { instances: 123 } },
    profiles: { nativeStandard: def },
    targets: { standard: q },
    phases: Array.from({ length: 8 }, (_, i) => ['B0' + (i + 1), 'phase ' + i]),
  }
  function interval(s) {
    const frames = 50 * s
    return {
      frames,
      fps: 50,
      elapsedMs: s * 1000,
      over50ms: 0,
      metrics: {
        frameMs: { samples: frames, mean: 20, p50: 20, p95: 20, p99: 20, p999: 20, max: 20 },
        activeBodies: { max: 50 },
        contacts: { max: 25 },
        audioVoices: { max: 2 },
        missingInstances: { max: 0 },
        pagesIn: { max: 1 },
        evictions: { max: 1 },
        processBytes: { max: 25 },
        heapBytes: { max: 20 },
        candidates: { mean: 123 },
        visible: { mean: 100, max: 105 },
        culled: { mean: 23 },
        nonEmptyDraws: { mean: 2 },
        draws: { mean: 2 },
        shadowTriangles: { mean: 2 },
        triangles: { mean: 102, max: 106 },
        gpuMs: null,
      },
    }
  }
  const r = {
    ...common,
    ...pairs()[0],
    tier: 'standard',
    schema: 1,
    inventory: scene.inventory.standard,
    summary: interval(160),
    settings: {
      durationSeconds: 160,
      routeSeconds: 160,
      width: 1280,
      height: 720,
      output: 'rgba8unorm',
      occlusion: true,
      shadowSize: 1024,
      lodPixels: 32,
      reflectionSteps: 0,
      pageLimit: 896,
      maxFramesInFlight: 2,
      overlay: false,
      vsync: false,
      frameCap: null,
    },
    phases: Object.fromEntries(
      scene.phases.map(([id, label], i) => [id, { ...interval(20), firstFrame: i * 1000, label }]),
    ),
    memory: {
      trackedGpuBytes: 36,
      textureBytes: 32,
      bufferBytes: 4,
      offscreenTargetBytes: 1280 * 720 * 4,
      samples: [{}],
      physicalGpuBytes: null,
    },
    acceptance: { eligible: true, reasons: [], targets: def, fps: false, p99: true, warmHitches: null, score: 83.3333 },
    audio: { cues: 6, rms: 0.01, peak: 0.2, sampleRate: 24000, frames: 3840000, channels: 2 },
    gc: { count: 2 },
    unavailable: { physicalGpuBytes: 'not exposed', gpu: 'timestamp queries unavailable' },
  }
  assert.deepEqual(checkCapture(scene, r), [])
  assert.ok(checkCapture(scene, { ...r, build: '__BUILD_HASH__' }).includes('identity'))
  r.phases.B01.metrics.earlyDepthTriangles = { mean: 130, max: 140 }
  assert.ok(checkCapture(scene, r).includes('B01 depth accounting'))
  delete r.phases.B01.metrics.earlyDepthTriangles
  const phase = r.phases.B01.metrics
  phase.readbackWaitMs = { ...phase.frameMs, mean: 4, p50: 3 }
  assert.deepEqual(checkCapture(scene, r), [])
  phase.readbackWaitMs.samples--
  assert.ok(checkCapture(scene, r).includes('B01 readback wait'))
  phase.readbackWaitMs = { ...phase.frameMs, max: 32 }
  assert.ok(checkCapture(scene, r).includes('B01 readback wait'))
  delete phase.readbackWaitMs
  assert.equal(rows(r).length, 9)
  r.phases.B04.metrics.visible.mean = 120
  r.phases.B07.metrics.activeBodies.max = 9
  r.phases.B08.firstFrame = 2
  r.acceptance.fps = true
  r.summary.frames++
  const issues = checkCapture(scene, r)
  for (const id of ['B04 visibility', 'physics', 'B08 order', 'score', 'phase totals'])
    assert.ok(issues.includes(id), id)
})
