import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { openLab, screenshots } from './driver.mjs'
import { pauseTool, doorShadow } from './light-occlusion.mjs'
import { lightSwitches } from './light-switch.mjs'
import { installLampProbe, lockLightExposure } from './light-view.mjs'
import { lightBeam, autoLightSmoke, wallSweep } from './light-beam.mjs'
import { decode, sample, splitEdge, round, width, height } from './light-pixels.mjs'

const poses = {
  switch: [2.246, -3.73, 0, -0.18],
  overhead: [2.34, 3.13, 0, 0.61],
  desk: [-2.49, 1.94, 0.16, -0.155],
  near: [-5.5, -2.86, Math.PI / 2, 0],
  mid: [-4.3, -2.86, Math.PI / 2, 0],
  far: [-1.5, -2.86, Math.PI / 2, 0],
  across: [1.5, -2.86, Math.PI / 2, 0],
  locker: [5.3, 1.05, -Math.PI / 2, -0.06],
  floor: [-4.3, -2.86, Math.PI / 2, -1.16],
  hide: [4.26, 2.01, -1.57, -0.16],
  panel: [3.42, -3.24, 0, -0.145],
  chamber: [0.2, -6.67, 0.42, -0.12],
  wall08: [2.15, -8.29, -Math.PI / 2, 0],
  floor08: [0.2, -6.67, 0.42, -1.16],
}
const modes = ['none', 'torch', 'lantern', 'lighter']
// Fixed 960x540 output, irrespective of internal resolution. Neither the
// centre patch nor the upper spill patch intersects a tool or the game UI.
const centre = [439, 228, 88, 56],
  spill = [576, 100, 88, 88],
  foreground = [153, 374, 206, 146]
const plateOrder = {
  fixtures: { rows: ['ceiling', 'desk'], columns: ['on', 'off', 'restored'] },
  handheld: { mainLights: 'off', rows: [modes.slice(0, 2), modes.slice(2)] },
}
async function plate(images, cols, labels) {
  const s = cols === 3 ? 640 : width,
    t = (s * height) / width
  const inputs = []
  for (const [i, image] of images.entries()) {
    const left = (i % cols) * s,
      top = Math.floor(i / cols) * t
    inputs.push({ input: await sharp(image).resize(s, t).png().toBuffer(), left, top })
    const badge =
      '<svg width="159" height="34" xmlns="http://www.w3.org/2000/svg"><rect width="159" height="34" rx="3" fill="#101817" fill-opacity=".9"/><text x="12" y="23" fill="#f0ebd5" font-family="sans-serif" font-size="16" font-weight="bold">' +
      labels[i % labels.length] +
      '</text></svg>'
    inputs.push({ input: Buffer.from(badge), left: left + 12, top: top + 12 })
  }
  return sharp({ create: { width: cols * s, height: 2 * t, channels: 3, background: '#000' } })
    .composite(inputs)
    .png()
    .toBuffer()
}

export async function lightRegression({ gl = false, screenshot = false, output } = {}) {
  const d = await openLab({ gl, width, height })
  const { read, press, tick, hold, place, use, page } = d
  const metrics = {},
    issues = [],
    images = {},
    camera = {},
    circuit = []
  const expect = (condition, detail) => {
    if (!condition) issues.push(detail)
  }
  const save = async (name, data) => {
    if (output) await writeFile(resolve(output, name), data)
  }
  const stable = async () => {
    if (d.settleView) return d.settleView()
    for (let i = 0; i < 40; i++) {
      if (!(await read(() => Boolean(qa.view?.active)))) return
      await tick(0.05)
    }
    assert.fail('Camera did not settle after 2 s')
  }
  const stand = async (name) => {
    await stable()
    await place(...poses[name])
    await stable()
    await tick(0.45)
    const vector = await read(() => {
      const c = qa.o.camera
      if (!qa.lab.canOccupy({ pose: qa.fp.state, progress: qa.s.progress }))
        throw Error('Obstructed test pose')
      return [...c.position.toArray(), ...c.quaternion.toArray(), c.fov]
    })
    const previous = (camera[name] ??= vector)
    assert.ok(
      vector.every(
        (v, i) => Math.abs(v - previous[i]) < (name === 'panel' || name === 'hide' ? 0.009 : 0.002),
      ),
      name + ' camera moved between exposures',
    )
  }
  const frame = async (id, mode, dark = true) => {
    const snapshot = await read(() => {
      qa.render(1 / 60, qa.now)
      const pipeline = qa.o.pipeline
      return [
        qa.s.kit.mode,
        qa.s.blackout,
        +(pipeline.effectiveExposure ?? pipeline.uniforms.exposure.value).toFixed(5),
      ]
    })
    assert.deepEqual(snapshot, [mode, dark, 1.14], id + ' changed light, circuit or exposure')
    const png = await page.screenshot({ timeout: 25000 })
    await save(id + '.png', png)
    if ((screenshot || output) && /^(near|locker|floor|wall08|overhead|desk)-/.test(id)) images[id] = png
    return decode(png)
  }
  // Inspect rendered triangles in world and clip space. A tool should enter
  // from the bottom edge and its closest obstruction must remain behind it.
  async function toolPose(id, mode) {
    const bounds = await read((mode) => {
      const {
        body,
        lab,
        o: { camera },
      } = qa
      const tool = body.tools[mode]
      const point = camera.position.clone(),
        ray = point.clone()
      const optics = window.lampProbe(mode)
      let through = 0,
        bottom = 0,
        shown = 0
      tool.updateWorldMatrix(true, true)
      tool.traverseVisible((model) => {
        if (!model.isMesh) return
        const positions = model.geometry.attributes.position
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i).applyMatrix4(model.matrixWorld)
          ray.subVectors(point, camera.position)
          const d = ray.length()
          // MASK_SOLID = 1. Test the full eye-to-vertex segment, including
          // vertices that could already have emerged behind a thin wall.
          if (point.y < 0 || lab.world.raycast(camera.position, ray.normalize(), d - 0.001, 1)) through++
          point.project(camera)
          if (Math.abs(point.x) > 1 || Math.abs(point.z) > 1 || point.y > 1) continue
          if (point.y < -1) bottom++
          else shown++
        }
      })
      return { through, bottom, shown, ...optics }
    }, mode)
    expect(bounds.through === 0, id + ' crosses scenery ' + bounds.through)
    expect(bounds.bottom > 0 && bounds.shown > 50, id + ' tool detached from lower edge')
    expect(
      bounds.onScreen && bounds.anchor < 0.005 && bounds.axis < 0.01 && bounds.forwardAngle < 0.8,
      id + ' misplaced physical lamp ' + JSON.stringify(bounds),
    )
    expect(bounds.offset < 0.005 && bounds.aim < 0.075, id + ' missed view target ' + JSON.stringify(bounds))
    return bounds
  }
  // Same render time, camera and illumination with only the tool hidden.
  // Measure its actual visible footprint, regardless of pose or screen side.
  async function modelControl(rgb, id, mode) {
    const landmarks = await read((mode) => {
      const { body, o } = qa,
        tool = body.tools[mode]
      if (!tool.visible || !body.root.visible) throw Error('Missing tool ' + mode)
      const project = (p) => {
        const point = p.project(o.camera)
        return [Math.round(((1 + point.x) * innerWidth) / 2), Math.round(((1 - point.y) * innerHeight) / 2)]
      }
      const flame = project(body.emitter.clone())
      const rails =
        mode === 'lantern'
          ? [-1, 1].map((s) => project(tool.localToWorld(body.emitter.clone().set(0.072 * s, 0, 0))))
          : []
      tool.visible = false
      try {
        qa.render(1 / 60, qa.now)
      } finally {
        tool.visible = true
      }
      return { flame, rails }
    }, mode)
    const png = await page.screenshot({ timeout: 25000 })
    await save(id + '-without-tool.png', png)
    const bg = await decode(png)
    expect(
      Math.abs(sample(rgb, centre).y - sample(bg, centre).y) < 5,
      id + ' environment measurement includes the tool',
    )
    const all = sample(rgb, [0, 0, width, height], bg)
    const result = {
      pixels: all.n,
      p95: all.p95,
      lifted: all.lifted,
      edge: all.edge,
      emitter: landmarks.flame,
    }
    expect(all.edge > 10, id + ' tool visibly floats ' + all.edge)
    if (mode !== 'torch') {
      const around = ([px, py], w, h) => [
        Math.max(0, Math.min(width - w, px - w / 2)),
        Math.max(0, Math.min(height - h, py - h / 2)),
        w,
        h,
      ]
      const hot = sample(rgb, around(landmarks.flame, 34, 46), bg)
      result.flame = hot.p95
      expect(hot.p95 > 135 && hot.lifted > 35, id + ' flame missing')
      if (mode === 'lantern') {
        // The flame itself is intentionally bright. Measure its metal guards.
        const rails = landmarks.rails.map((p) => sample(rgb, around(p, 24, 68), bg))
        result.rails = rails.map((s) => ({ n: s.n, clipped: s.clip, p95: s.p95 }))
        expect(
          rails.every((s) => s.n > 20 && s.clip < 8 && s.p95 < 220),
          id + ' missing or overexposed lantern guards ' + JSON.stringify(result.rails),
        )
      }
    }
    return result
  }
  const cut = async (dark) => {
    await stand('switch')
    await use('lights', 1.88)
    await stable()
    const state = await read(() => ({ demo: qa.demo, blackout: qa.s.blackout, power: qa.s.progress.power }))
    assert.equal(state.blackout, dark)
    circuit.push(state)
  }

  async function fixtures() {
    const panel = {}
    for (const state of ['on', 'off', 'restored']) {
      if (state !== 'on') await cut(state === 'off')
      await stand('overhead')
      const top = await frame('overhead-' + state, 'none', state === 'off')
      await stand('desk')
      const desk = await frame('desk-' + state, 'none', state === 'off')
      panel[state] = {
        tubes: sample(top, [376, 254, 205, 25]).y,
        ceiling: sample(top, [415, 141, 105, 74]).y,
        beacon: sample(top, [364, 436, 23, 9]).y,
        bulb: sample(desk, [456, 231, 20, 11]).y,
        page: sample(desk, [440, 355, 96, 24]).y,
      }
    }
    metrics.circuit = panel
    for (const k of ['tubes', 'ceiling', 'bulb', 'page']) {
      const { on, off, restored } = panel
      expect(
        on[k] > 100 && off[k] < on[k] * 0.56 && Math.abs(restored[k] - on[k]) < 22,
        k + ' failed on/off/on ' + [on[k], off[k], restored[k]],
      )
    }
    expect(
      panel.off.beacon > 100 && Math.abs(panel.on.beacon - panel.off.beacon) < 36,
      'Door beacon lost independent supply',
    )
    await cut(true)
  }

  async function matrix(names, prefix = '') {
    const readings = {}
    for (const [i, mode] of modes.entries()) {
      if (i) await press(String(i), 0.65)
      for (const name of names) {
        await stand(name)
        const id = prefix + name + '-' + mode
        const rgb = await frame(id, mode)
        const c = sample(rgb, centre)
        const row = (readings[name] ??= {})
        row[mode] = { y: c.y, red: c.r, blue: c.b, side: sample(rgb, spill).y, clipped: c.clip }
        if (name === 'locker' && mode === 'torch') {
          const seam = (metrics.lockerEdge = splitEdge(rgb))
          expect(seam.columns < 25, 'Hard cut across the beam on ' + seam.columns + ' locker columns')
        }
        if (i && !prefix && ['near', 'locker', 'wall08', 'floor'].includes(name))
          row[mode].bounds = await toolPose(id, mode)
        if ((name === 'near' || name === 'wall08') && i) {
          const tool = (row[mode].tool = await modelControl(rgb, id, mode))
          expect(
            tool.pixels > 320 && tool.lifted > 100 && tool.p95 > 25,
            id + ' tool invisible ' + JSON.stringify(tool),
          )
        }
        if (!prefix && name === 'wall08') {
          const sweep = (metrics.sweep08 ??= {})
          sweep[mode] = await wallSweep(d, mode, c.y, sweep.none, expect)
        }
        if (name === 'chamber' && !i) metrics.redOff = sample(rgb, [161, 120, 42, 34]).r
      }
    }
    await press('f', 0.66)
    for (const name of names) {
      const row = readings[name],
        k = prefix + name
      metrics[k] = row
      const { none: a, torch: b, lantern: c, lighter: e } = row
      const t = round(b.y - a.y),
        l = round(c.y - a.y),
        f = round(e.y - a.y)
      row.gain = [t, l, f]
      expect(b.clipped < 8 && t > 23, k + ' beam lost or clipped ' + [t, b.clipped])
      if (['near', 'wall08', 'locker'].includes(name)) {
        expect(l > 55 && f > 34 && l > f * 1.25, k + ' weak or indistinct flames ' + row.gain)
        expect(c.red - c.blue > 28 && e.red - e.blue > 14, k + ' missing warmth')
        if (name !== 'locker') {
          expect(
            c.side - a.side > 15 && b.y - b.side > 42 && c.side > b.side + 5,
            k + ' diffuse lantern or focused torch lost',
          )
        }
      }
      if (name === 'mid')
        expect(l > 26 && f < l * 0.7 && f < readings.near.gain[2] * 0.8, k + ' medium reach ' + row.gain)
      if (name === 'far')
        expect(
          Math.abs(f) < 4 && l < readings.near.gain[1] * 0.45 && t > l + 20,
          k + ' 5 m falloff ' + row.gain,
        )
      if (name === 'across')
        expect(Math.abs(f) < 4 && Math.abs(l) < 15 && t > l + 20, k + ' 8 m falloff ' + row.gain)
      if (name.startsWith('floor'))
        expect(l > 14 && l > f + 5 && f > 3, k + ' weak light on the floor ' + row.gain)
    }
  }

  async function switching() {
    await stand('near')
    const out = []
    metrics.pause = {}
    // Deliberately keep the same camera during every mode change.
    for (const [key, mode] of [
      ['', 'none'],
      ['1', 'torch'],
      ['2', 'lantern'],
      ['3', 'lighter'],
      ['f', 'none'],
      ['f', 'lighter'],
      ['1', 'torch'],
      ['f', 'none'],
    ]) {
      if (key) await press(key, 0.66)
      const rgb = await frame('cycle-' + out.length + '-' + mode, mode)
      const s = sample(rgb, centre)
      const ref = metrics.near[mode]
      out.push({ mode, y: s.y, foreground: sample(rgb, foreground).y })
      expect(
        Math.abs(s.y - ref.y) < Math.max(mode === 'none' ? 3 : 12, ref.y * 0.24),
        'Switch residue on ' + mode + ' ' + s.y + ' vs ' + ref.y,
      )
      if (mode === 'none') expect(out.at(-1).foreground < 13, 'Tool remained after F')
      else metrics.pause[mode] ??= await pauseTool(d, mode, expect)
    }
    metrics.switching = out
  }

  async function rotate() {
    await stand('near')
    const rate = await read(() => qa.input.rates.horizontal)
    const turn = () => hold('ArrowLeft', 0.27 / rate, 0.42)
    await turn()
    const off = await frame('turn-off', 'none')
    await stand('near')
    await press('1', 0.64)
    await turn()
    const on = await frame('turn-on', 'torch')
    const yaw = (await d.state()).pos[2]
    const gain = round(sample(on, centre).y - sample(off, centre).y)
    metrics.turn = { yaw, gain }
    expect(Math.abs(yaw - poses.near[2]) > 0.17 && gain > 45, 'Torch did not track keyboard turn ' + gain)
    await press('f', 0.58)
  }

  async function transitions() {
    // Raw key presses keep the approach and return visible to the test.
    // Sample images before, during and after transferring to a fixed view.
    await read(() => {
      qa.settings.motion = 1
      qa.applySettings()
    })
    const panel = (metrics.panel = {}),
      door = (metrics.stow = {}),
      origins = (metrics.origins = {})
    const moving = await read(() => !!qa.view)
    for (const [i, mode] of modes.entries()) {
      if (i) await press(String(i), 0.6)
      await stand('panel')
      const samples = []
      // Track the actual point/spot origin every simulation frame. Paired
      // image samples can miss a one-frame jump into the stowed position.
      const trace = (origins[mode] = {})
      async function follow(leg, progress, legacyFrames) {
        const result = await read(
          ([mode, leg, progress, legacyFrames]) => {
            const light = mode === 'torch' ? qa.lab.flash.spot : qa.lab.flame
            const camera = qa.o.camera
            let previous,
              local,
              worldStep = 0,
              localStep = 0,
              minPower = Infinity
            for (let frame = 0; frame <= 120; frame++) {
              if (frame) advance(1 / 60)
              const p = light.getWorldPosition(camera.position.clone())
              const v = camera.worldToLocal(p.clone())
              if (frame) {
                worldStep = Math.max(worldStep, p.distanceTo(previous))
                localStep = Math.max(localStep, v.distanceTo(local))
              }
              previous = p
              local = v
              minPower = Math.min(minPower, light.visible ? light.intensity : 0)
              const reached = !qa.view
                ? frame >= legacyFrames
                : progress === 1
                  ? !qa.view.active
                  : qa.view.kind === leg + ':panel' && qa.view.progress >= progress
              if (reached) return { worldStep, localStep, minPower }
            }
            throw Error('Timeout during panel ' + leg + ' at ' + progress)
          },
          [mode, leg, progress, legacyFrames],
        )
        if (!i) return
        const prev = trace[leg] ?? result
        trace[leg] = {
          worldStep: Math.max(prev.worldStep, result.worldStep),
          localStep: Math.max(prev.localStep, result.localStep),
          minPower: Math.min(prev.minPower, result.minPower),
        }
      }
      async function record() {
        const rgb = await frame('panel-' + mode + '-' + samples.length, mode)
        const view = await read(() => ({
          at: qa.o.camera.position.toArray(),
          kind: qa.view?.kind ?? null,
          progress: qa.view?.progress ?? null,
        }))
        samples.push({
          at: view.at.map(round),
          kind: view.kind,
          progress: view.progress,
          y: sample(rgb, [397, 176, 166, 155]).y,
        })
      }
      await record()
      assert.equal((await d.state()).hover, 'panel')
      await page.keyboard.press('e')
      await follow('focus', 0.12, 19)
      await record()
      await follow('focus', 0.6, 15)
      await record()
      await follow('focus', 1, 25)
      await stable()
      await tick(0.55)
      await d.top('panel')
      await record()
      await page.keyboard.press('Escape')
      await follow('return', 0.2, 5)
      await record()
      await follow('return', 0.44, 6)
      await record()
      await follow('return', 1, 30)
      await stable()
      await tick(0.52)
      await d.top(null)
      await record()
      panel[mode] = samples
      if (moving)
        expect(
          samples[1].kind === 'focus:panel' &&
            samples[2].kind === 'focus:panel' &&
            samples[4].kind === 'return:panel' &&
            samples[5].kind === 'return:panel',
          'Missed panel transition',
        )
      if (!i) {
        expect(
          samples.every((s) => s.y < 54),
          'Panel lit up with no tool equipped',
        )
        continue
      }
      for (const [leg, stats] of Object.entries(trace))
        expect(
          stats.worldStep < 0.21 && stats.localStep < 0.21 && stats.minPower > 0.05,
          mode + ' panel ' + leg + ' light jump ' + JSON.stringify(stats),
        )
      const gain = samples.map((s, k) => round(s.y - panel.none[k].y))
      panel[mode + 'Gain'] = gain
      expect(
        gain.every((v) => v > Math.max(7, gain[0] * 0.52) && v < 204),
        'Light lost during panel focus ' + mode + ' ' + gain,
      )
      expect(
        gain[0] > 15 && Math.abs(gain[0] - gain.at(-1)) < 15,
        'Panel return changed illumination ' + mode + ' ' + gain,
      )
      // Switch-off starts at contact. The door must stay illuminated
      // through contact and fade while the player steps into the locker.
      await stand('hide')
      assert.equal((await d.state()).hover, 'locker')
      const curve = (door[mode] = [])
      async function point(expected = 'none') {
        const rgb = await frame('hide-' + mode + '-' + curve.length, expected)
        curve.push(sample(rgb, [417, 150, 123, 89]).y)
      }
      async function inside(depth, legacyFrames) {
        await read(
          ([depth, legacyFrames]) => {
            for (let i = 1; i <= 120; i++) {
              advance(1 / 60)
              if (depth === 0 && qa.hidden) return
              if (depth > 0 && (qa.view ? qa.view.inside >= depth : i >= legacyFrames)) return
              if (depth < 0 && (qa.view ? !qa.hidden && qa.view.inside <= -depth : i >= legacyFrames)) return
            }
            throw Error('Missed locker depth ' + depth)
          },
          [depth, legacyFrames],
        )
      }
      await point(mode)
      await page.keyboard.press('e')
      await inside(0)
      await point()
      await inside(0.1, 6)
      await point()
      await inside(0.43, 20)
      await point()
      await stable()
      assert.equal((await d.state()).hidden, true)
      await tick(0.23)
      await point()
      await page.keyboard.press('e')
      await inside(-0.71, 13)
      await point()
      await stable()
      await tick(0.47)
      await point()
      assert.equal((await d.state()).hidden, false)
      expect(
        curve[0] > 16 &&
          Math.abs(curve[1] - curve[0]) < curve[0] * 0.35 &&
          curve[2] > curve[0] * 0.35 &&
          curve[2] < curve[0] * 1.35,
        mode + ' abrupt locker stow ' + curve,
      )
      expect(
        curve[3] < 10 && curve.slice(4).every((y) => y < 45),
        mode + ' residual light during concealment ' + curve,
      )
    }
    await read(() => {
      qa.settings.motion = 0
      qa.applySettings()
    })
  }

  async function plates() {
    if (!output && !screenshot) return
    async function put(name, keys, count, labels) {
      const png = await plate(
        keys.map((k) => images[k]),
        count,
        labels,
      )
      await save(name + '.png', png)
      if (screenshot) {
        await writeFile('reports/' + name + '.png', png)
        screenshots.add(name)
      }
    }
    await put(
      'blackout-fixtures',
      ['overhead', 'desk'].flatMap((n) => plateOrder.fixtures.columns.map((c) => n + '-' + c)),
      3,
      ['ON', 'OFF', 'RESTORED'],
    )
    for (const [id, pos] of Object.entries({
      near: 'near',
      floor: 'floor',
      locker: 'locker',
      '08': 'wall08',
    }))
      await put(
        'blackout-' + id,
        modes.map((m) => pos + '-' + m),
        2,
        ['OFF', '1   TORCH', '2   LANTERN', '3   LIGHTER'],
      )
  }

  let restore
  try {
    if (output) await mkdir(output, { recursive: true })
    const info = await d.start()
    restore = await lockLightExposure(d)
    await read(installLampProbe)
    await page.addStyleTag({ content: '#hud { visibility:hidden }' })
    await read(() => {
      qa.settings.motion = 0
      qa.applySettings()
    })
    await press('Enter', 8.39)
    await stable()
    await d.top(null)
    // The view model contains the three physical tools only. Traverse
    // invisible meshes too, so unused gloves and sleeves cannot survive.
    metrics.extraMeshes = await read(() => {
      const { root, tools } = qa.body,
        allowed = new Set()
      for (const model of Object.values(tools)) model.traverse((o) => allowed.add(o))
      let count = 0
      root.traverse((o) => {
        if (o.isMesh && !allowed.has(o)) count++
      })
      return count
    })
    expect(!metrics.extraMeshes, 'Unexpected avatar meshes: ' + metrics.extraMeshes)
    await fixtures()
    await matrix(['near', 'mid', 'far', 'across', 'locker', 'floor'])
    await switching()
    await rotate()
    await transitions()
    const diagnostic = { doorShadow: await doorShadow(d, modes, save, expect) }
    metrics.transfers = await lightSwitches(d, { save: output ? save : undefined, expect })
    metrics.beam = await lightBeam(d, { save: output ? save : undefined, expect })
    await d.demo('light')
    await stable()
    await stand('chamber')
    const powered = await frame('chamber-on', 'none', false)
    metrics.redOn = sample(powered, [161, 120, 42, 34]).r
    await cut(true)
    await matrix(['chamber', 'wall08', 'floor08'])
    expect(
      metrics.redOff > 90 && Math.abs(metrics.redOn - metrics.redOff) < 25,
      'Independent red safety light failed',
    )
    for (const tier of ['low', 'medium', 'high']) {
      await read((q) => {
        qa.settings.quality = q
        qa.applySettings()
      }, tier)
      await matrix(['wall08', 'floor08'], tier + '-')
    }
    await plates()
    await restore()
    restore = undefined
    if (await read(() => qa.o.pipeline.autoExposure?.snapshot().enabled)) {
      await d.demo('light')
      await stable()
      await cut(true)
      metrics.auto = await autoLightSmoke(d, expect)
    }
    const report = {
      info,
      poses,
      exposure: 1.14,
      plateOrder,
      circuit,
      metrics,
      diagnostic,
      warnings: d.warnings,
    }
    await save('measurements.json', JSON.stringify({ ...report, issues }, null, 2) + '\n')
    assert.deepEqual(d.errors, [])
    assert.ok(issues.length === 0, 'Blackout regression\n' + issues.join('\n'))
    return report
  } finally {
    try {
      await restore?.()
    } finally {
      await d.close()
    }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv.find((s) => s.startsWith('--output='))?.slice(9)
  const result = await lightRegression({
    gl: process.argv.includes('--gl'),
    screenshot: process.argv.includes('--shots'),
    output,
  })
  console.log('PASS', result.info.backend, result.metrics.near.gain, result.metrics.lockerEdge)
}
