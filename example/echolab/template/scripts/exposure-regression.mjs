import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { openLab, screenshots } from './driver.mjs'
import { softwareOnly } from './chrome.mjs'
import { decode, sample, round, width, height } from './light-pixels.mjs'

const poses = {
  wall: [1.53, -8.42, -1.74, -0.06],
  desk: [-0.3, -7.65, 0.64, -0.06],
  threshold: [0.2, -5.56, 0, 0.29],
  ceiling: [2.34, 3.13, 0, 0.61],
}
// All measurements use display pixels from the real 960x540 composite. The
// plaster and tile meet at y=267-293. The shadow patch is below the desk or porthole.
const regions = {
  plaster: [400, 190, 160, 70],
  tile: [436, 298, 112, 38],
  black: [67, 425, 92, 42],
  scene: [80, 140, 800, 245],
  tubes: [381, 253, 203, 24],
  halo: [380, 282, 200, 23],
  far: [177, 154, 80, 42],
}
const stopDifference = (x, y) => Math.abs(Math.log2(x / y))
const same = (a, b) => Math.abs(a - b) < 0.00001

// The driver owns the game clock. Keep its 60 Hz input/physics and submit a
// real scene every 50 ms. Drain asynchronous GPU readbacks before stepping
// again so wall-clock speed cannot decide which game tick sees new light.
async function expose([frames, dt]) {
  const p = qa.o.pipeline,
    meter = p.autoExposure,
    rows = []
  for (let i = 0; i < frames; i++) {
    // PassNode can reuse its input within a browser frame. Cross a fresh
    // animation frame even on ticks that do not schedule a GPU readback.
    const rafMs = await new Promise(requestAnimationFrame)
    if (dt > 0) advance(dt)
    qa.render(dt || 1 / 20, qa.now)
    const begin = performance.now()
    while (meter.snapshot().pending) {
      await new Promise(requestAnimationFrame)
      if (performance.now() - begin > 8000) throw Error('Exposure readback timeout')
    }
    const s = meter.snapshot()
    if (s.error || !Number.isFinite(p.effectiveExposure) || !(p.effectiveExposure > 0))
      throw Error('Invalid meter state ' + JSON.stringify(s))
    if (qa.flash > 0 || qa.threat.vision || qa.sequence.isPlaying || qa.s.blackout)
      throw Error('Unexpected story or circuit lighting')
    rows.push({
      rafMs,
      now: qa.now,
      elapsed: qa.s.elapsed,
      mode: qa.s.kit.mode,
      top: qa.top,
      torch: qa.lab.flash.spot.intensity,
      exposure: p.effectiveExposure,
      bloom: p.uniforms.bloomStrength.value,
      ...s,
    })
  }
  return rows
}

async function plate(pairs) {
  const w = 672,
    h = 378,
    band = 40,
    layers = []
  for (const [i, [png, label, metric]] of pairs.entries()) {
    const left = (i % 2) * w,
      top = Math.floor(i / 2) * (h + band)
    layers.push({ input: await sharp(png).resize(w, h).png().toBuffer(), left, top })
    const title =
      '<svg xmlns="http://www.w3.org/2000/svg" width="672" height="40">' +
      '<g font-family="Microsoft YaHei, Noto Sans SC, sans-serif" font-size="17">' +
      '<text x="16" y="27" fill="#f2ead5" font-weight="bold">' +
      label +
      '</text>' +
      '<text x="655" y="27" text-anchor="end" fill="#c7dfce">' +
      metric +
      '</text></g></svg>'
    layers.push({ input: Buffer.from(title), left, top: top + h })
  }
  return sharp({
    create: { width: 2 * w, height: (pairs.length * (h + band)) / 2, channels: 3, background: '#101817' },
  })
    .composite(layers)
    .png()
    .toBuffer()
}

export async function exposureRegression({ gl = false, screenshot = false, output } = {}) {
  const d = await openLab({ gl, width, height })
  const { page, read } = d,
    images = {},
    points = {},
    checks = {},
    trace = [],
    issues = []
  const expect = (ok, msg) => {
    if (!ok) issues.push(msg)
  }
  const save = async (name, bytes) => {
    if (output) await writeFile(resolve(output, name), bytes)
  }
  const settings = (overrides) =>
    read((values) => {
      Object.assign(qa.settings, values)
      qa.applySettings()
    }, overrides)
  const pose = async (name) => {
    await d.place(...poses[name])
    await d.top(null)
    assert.ok(
      await read(() => !qa.view.active && qa.lab.canOccupy({ pose: qa.fp.state, progress: qa.s.progress })),
      name + ' unavailable',
    )
  }
  const drive = async (frames, dt = 1 / 20) => {
    const rows = await read(expose, [frames, dt])
    trace.push(...rows)
    return rows.at(-1)
  }
  const capture = async (name, frames, dt) => {
    const s = await drive(frames, dt)
    const camera = await read(() => {
      const c = qa.o.camera
      return [...c.position.toArray(), ...c.quaternion.toArray(), c.fov]
    })
    const png = await page.screenshot({ timeout: 25000 })
    const rgb = await decode(png)
    await save(name + '.png', png)
    if (screenshot || output || name.startsWith('bloom-')) images[name] = png
    const { y: scene, clip } = sample(rgb, regions.scene)
    const { y: plaster, p95: wallP95 } = sample(rgb, regions.plaster),
      tile = sample(rgb, regions.tile).y
    const point = (points[name] = {
      ...s,
      camera,
      scene,
      clip,
      plaster,
      wallP95,
      tile,
      contrast: round(plaster - tile),
      black: sample(rgb, regions.black).y,
    })
    if (name.startsWith('bloom')) {
      for (const region of ['tubes', 'halo', 'far']) point[region] = sample(rgb, regions[region]).y
    }
    return point
  }
  const publish = async (name, labels) => {
    if (!screenshot && !output) return
    const png = await plate(
      labels.map(([id, title]) => {
        const p = points[id],
          metric = id.startsWith('bloom-')
            ? '光晕区域亮度 ' + p.halo.toFixed(1) + ' / 255'
            : '墙面亮度 ' + p.plaster.toFixed(1) + ' / 255'
        return [images[id], title, metric + '　　有效曝光 ' + p.exposure.toFixed(2) + '×']
      }),
    )
    await save(name + '.png', png)
    if (screenshot) {
      await writeFile('reports/' + name + '.png', png)
      screenshots.add(name)
    }
  }

  async function adaptation(id) {
    await d.demo('light')
    await pose(id)
    await read(() => {
      qa.o.pipeline.autoExposure.reset(1)
    })
    const start = trace.length
    const take = (name, n) => capture(id + '-' + name, n)
    const dark = await take('entry', 1),
      mid = await take('dark2', 39),
      late = await take('dark6', 80)
    await page.keyboard.press('1')
    // The source ramps up. Compare only within 0.1% of its steady output.
    const peak = await take('on025', 5),
      easing = await take('on08', 11),
      lit = await take('on4', 64)
    const steady = trace.slice(-20).map((s) => s.exposure)
    await page.keyboard.press('f')
    const off = await take('off025', 5),
      rising = await take('off2', 35),
      recovered = await take('off6', 80)
    const group = [dark, mid, late, peak, easing, lit, off, rising, recovered]
    const check = (ok, why) => expect(ok, id + ': ' + why)
    const frames = trace.slice(start)
    const fall = round(Math.log2(peak.exposure / lit.exposure))
    const largestStep = round(
      Math.max(...frames.slice(1).map((s, i) => stopDifference(s.exposure, frames[i].exposure))),
    )
    const drift = round(stopDifference(Math.max(...steady), Math.min(...steady)))
    checks[id] = {
      fallEV: fall,
      peakDropY: round(peak.plaster - lit.plaster),
      largestStepEV: largestStep,
      steadyRangeEV: drift,
    }
    check(
      group.every((s) => s.camera.every((v, i) => Math.abs(v - dark.camera[i]) < 0.002)),
      'camera moved',
    )
    check(
      frames.every((s) => s.enabled && !s.locked && !s.paused && !s.top && s.bloom > 0),
      'unexpected meter or menu state',
    )
    check(
      [dark, mid, late, off, rising, recovered].every((s) => s.mode === 'none' && s.torch < 0.01) &&
        [peak, easing, lit].every(
          (s) => s.mode === 'torch' && s.torch > 0 && Math.abs(s.torch / lit.torch - 1) < 0.001,
        ),
      'light source changed during comparison',
    )
    check(
      late.samples > dark.samples + 4 &&
        lit.samples > late.samples + 4 &&
        recovered.samples > lit.samples + 4,
      'missing fresh GPU samples',
    )
    check(
      dark.exposure < mid.exposure &&
        mid.exposure < late.exposure &&
        dark.plaster + 2 < mid.plaster &&
        mid.plaster + 1 < late.plaster,
      'dark adaptation stalled or jumped',
    )
    check(
      late.contrast > dark.contrast + 2 && late.scene < 48 && late.black < 13,
      'lost dark detail or lifted blacks',
    )
    check(
      peak.plaster > late.plaster + 65 &&
        peak.scene < 140 &&
        peak.clip < 6 &&
        peak.wallP95 < 253 &&
        lit.plaster > late.plaster + 40,
      'torch lost or clipped',
    )
    check(
      peak.exposure > easing.exposure &&
        easing.exposure > lit.exposure &&
        peak.plaster > easing.plaster + 3 &&
        easing.plaster > lit.plaster + 0.4 &&
        fall > 0.23 &&
        peak.plaster > lit.plaster + 8,
      'weak or abrupt bright adaptation ' + JSON.stringify(checks[id]),
    )
    check(
      off.exposure < rising.exposure &&
        rising.exposure < recovered.exposure &&
        off.plaster + 1 < rising.plaster &&
        rising.plaster + 0.7 < recovered.plaster &&
        recovered.contrast > off.contrast + 1,
      'dark detail failed to recover gradually',
    )
    check(recovered.black < 13 && Math.abs(recovered.plaster - late.plaster) < 5, 'dark level did not return')
    check(largestStep < 0.36 && drift < 0.08, 'exposure jumps or oscillation')
  }

  async function motion() {
    await pose('threshold')
    await read(() => {
      qa.o.pipeline.autoExposure.reset(1)
    })
    const before = await drive(10)
    await page.keyboard.press('p')
    const pause = await drive(30)
    await d.top('pause')
    await page.keyboard.press('Escape')
    const resume = await drive(1)
    await d.top(null)
    const dark = await capture('look-dark', 60)
    checks.pause = {
      before: before.exposure,
      paused: pause.exposure,
      resumed: resume.exposure,
      settled: dark.exposure,
    }
    expect(
      pause.paused &&
        same(pause.exposure, before.exposure) &&
        pause.samples === before.samples &&
        !resume.paused &&
        stopDifference(resume.exposure, before.exposure) < 0.12 &&
        dark.exposure > resume.exposure * 1.1,
      'pause changed exposure or failed to resume',
    )

    // Turn through the doorway with real keyboard input. No light switches,
    // pose changes or resets between the three viewpoints.
    const rate = await read(() => qa.input.rates.horizontal)
    const start = trace.length
    async function pan(key, name) {
      await page.keyboard.down(key)
      try {
        await drive(35, Math.PI / rate / 35)
      } finally {
        await page.keyboard.up(key)
      }
      return [await capture(name + '-early', 4), await capture(name + '-late', 46)]
    }
    const [facing, light] = await pan('ArrowLeft', 'look-light')
    const [away, back] = await pan('ArrowRight', 'look-back')
    expect(
      trace.slice(start).every((s) => s.mode === 'none' && !s.top && !s.torch),
      'turn changed source or opened menu',
    )
    expect(
      light.camera.slice(0, 3).every((v, i) => same(v, dark.camera[i])) &&
        Math.abs(light.camera[4] - dark.camera[4]) > 0.9 &&
        back.camera.every((v, i) => Math.abs(v - dark.camera[i]) < 0.003),
      'camera missed the doorway or did not return',
    )
    expect(
      light.luminance > dark.luminance * 2 &&
        light.scene > dark.scene * 1.5 &&
        light.exposure < dark.exposure * 0.8 &&
        facing.scene > light.scene + 1,
      'looking at lamp did not reduce exposure',
    )
    expect(
      back.exposure > light.exposure * 1.2 &&
        back.luminance < light.luminance * 0.6 &&
        back.scene > away.scene + 1,
      'looking away did not recover exposure',
    )

    // The beam now falls down the corridor instead of on a nearby wall.
    await page.keyboard.press('1')
    const far = await capture('long-beam', 40)
    expect(
      far.scene > back.scene + 3 && far.clip < 5 && far.exposure > light.exposure * 0.8,
      'distant beam disappeared or crushed the surroundings',
    )
    await page.keyboard.press('f')
    await drive(8)
  }

  async function controls() {
    await settings({ autoExposure: false })
    const manual = await capture('manual', 6)
    await settings({ brightness: 1.3 })
    const boost = await capture('manual-boost', 10)
    expect(
      !manual.enabled &&
        same(manual.exposure, 1.14) &&
        same(boost.exposure, manual.exposure * 1.3) &&
        boost.samples === manual.samples &&
        boost.scene > manual.scene + 1,
      'manual compensation lost',
    )
    await settings({ autoExposure: true, brightness: 1, reducedFlash: true })
    await pose('wall')
    const soft = await capture('reduced', 100)
    const ordinary = points['wall-dark6']
    expect(
      soft.enabled &&
        soft.reducedFlash &&
        soft.exposure > 1.14 &&
        soft.exposure < ordinary.exposure * 0.8 &&
        soft.bloom > 0 &&
        soft.bloom < ordinary.bloom * 0.85,
      'reduced flashes did not attenuate dark gain and bloom',
    )
    await page.keyboard.press('1')
    const pulse = await drive(2)
    await page.keyboard.press('f')
    const end = await drive(26)
    checks.pulse = { before: soft.exposure, peak: pulse.exposure, after: end.exposure }
    expect(
      pulse.torch > 0 && end.torch === 0 && stopDifference(soft.exposure, end.exposure) < 0.23,
      'brief pulse left an exposure bias',
    )
    await read(() => {
      qa.o.pipeline.autoExposure.lock()
    })
    await pose('ceiling')
    const locked = await drive(10)
    await read(() => {
      qa.o.pipeline.autoExposure.unlock()
    })
    const unlocked = await drive(20)
    checks.lock = { before: end.exposure, locked: locked.exposure, unlocked: unlocked.exposure }
    expect(
      locked.locked &&
        locked.samples === end.samples &&
        same(end.exposure, locked.exposure) &&
        !unlocked.locked &&
        unlocked.samples > locked.samples &&
        unlocked.exposure < locked.exposure * 0.92,
      'meter lock leaked or failed to resume',
    )
    await settings({ reducedFlash: false })
  }

  async function bloom() {
    // Repeat the exact same rendered frame, including grain and HUD. Measure
    // spill below the glowing tubes and compare with an unlit ceiling patch.
    await read(() => {
      qa.o.pipeline.autoExposure.lock(1)
    })
    const on = await capture('bloom-on', 5)
    const mask = await read(() => {
      const h = document.getElementById('hud')
      const pixels = h.getContext('2d').getImageData(0, 0, h.width, h.height).data
      const opaque = []
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i + 3] === 255 && pixels[i] > 140) opaque.push(i / 4)
      return opaque
    })
    await settings({ bloom: false })
    const off = await capture('bloom-off', 1, 0)
    await settings({ bloom: true })
    const restored = await capture('bloom-restored', 1, 0)
    const metrics = (checks.bloom = {
      haloGain: round(on.halo - off.halo),
      farGain: round(on.far - off.far),
      opaqueHUD: mask.length,
      changedHUD: 0,
    })
    const [a, b] = await Promise.all(['bloom-on', 'bloom-off'].map((name) => decode(images[name])))
    for (const px of mask) {
      if ([0, 1, 2].some((i) => Math.abs(a[px * 3 + i] - b[px * 3 + i]) > 1)) metrics.changedHUD++
    }
    expect(mask.length > 30 && !metrics.changedHUD, 'opaque HUD changed under bloom')
    expect(
      [on, off, restored].every(
        (s) =>
          s.locked && s.enabled && same(s.exposure, 1.14) && s.now === on.now && s.samples === on.samples,
      ),
      'bloom toggles advanced the clock or changed exposure',
    )
    expect(
      on.bloom > 0 &&
        !off.bloom &&
        same(on.bloom, restored.bloom) &&
        on.tubes > 180 &&
        off.tubes > 175 &&
        metrics.haloGain > 5 &&
        metrics.haloGain > Math.abs(metrics.farGain) * 3 &&
        Math.abs(on.halo - restored.halo) < 0.5,
      'missing or non-local bloom ' + JSON.stringify(metrics),
    )
    await read(() => {
      qa.o.pipeline.autoExposure.unlock()
    })
  }

  try {
    if (output) await mkdir(output, { recursive: true })
    const info = await d.start()
    if (!softwareOnly) {
      assert.equal(info.software, false, 'Hardware rendering required')
      assert.equal(info.backend, gl ? 'webgl2' : 'webgpu')
    }
    const defaults = await read(() => ({
      autoExposure: qa.settings.autoExposure,
      bloom: qa.settings.bloom,
      api: !!qa.o.pipeline.autoExposure?.snapshot,
    }))
    assert.ok(
      defaults.api && defaults.autoExposure === true && defaults.bloom === true,
      'Expected active auto-exposure API and default-on bloom controls',
    )
    await settings({ motion: 0 })
    await d.press('Enter', 8.39)
    await adaptation('wall')
    await adaptation('desk')
    await motion()
    await controls()
    await bloom()
    for (const id of ['wall', 'desk']) {
      await publish(
        id === 'wall' ? 'exposure-adaptation' : 'exposure-darkroom',
        [
          ['entry', '暗适应　0.05 秒'],
          ['dark6', '暗适应　6 秒'],
          ['on025', '打开手电　0.25 秒'],
          ['on4', '打开手电　4 秒'],
          ['off025', '关灯恢复　0.25 秒'],
          ['off6', '关灯恢复　6 秒'],
        ].map(([key, title]) => {
          const name = id + '-' + key
          return [name, title]
        }),
      )
    }
    await publish('exposure-bloom', [
      ['bloom-off', '关闭光晕　Bloom off'],
      ['bloom-on', '开启光晕　Bloom on'],
    ])
    checks.frames = { steps: trace.length, distinct: new Set(trace.map((s) => s.rafMs)).size }
    expect(
      trace.every((s, i) => Number.isFinite(s.rafMs) && (!i || s.rafMs > trace[i - 1].rafMs)),
      'Two exposure steps shared a browser frame',
    )
    const result = { info, poses, regions, points, checks, warnings: d.warnings }
    await save(
      'measurements.json',
      JSON.stringify({ ...result, issues, errors: d.errors, trace }, null, 2) + '\n',
    )
    assert.deepEqual(d.errors, [])
    assert.equal(issues.length, 0, issues.join('\n'))
    return result
  } finally {
    await d.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { info, checks } = await exposureRegression({
    gl: process.argv.includes('--gl'),
    screenshot: process.argv.includes('--shots'),
    output: process.argv.find((s) => s.startsWith('--output='))?.slice(9),
  })
  console.log('PASS', info.backend, checks)
}
