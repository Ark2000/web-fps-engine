import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openLab } from './driver.mjs'
import { width, height, round } from './light-pixels.mjs'
import { installLampProbe, lockLightExposure } from './light-view.mjs'

const names = ['none', 'torch', 'lantern', 'lighter']
const position = [2.7563143, -3.4854176, 0, -0.173]

// Runs in the QA page. The requested mode changes on key-down. Derive what
// is actually shown from visible meshes, independently of that request.
async function inspectFrame({ step, images }) {
  await new Promise(requestAnimationFrame)
  const start = qa.now
  if (step) advance(1 / 60)
  const {
    body,
    lab,
    o: { camera },
    s,
  } = qa
  qa.render(1 / 60, qa.now)
  if (Math.abs(qa.now - start - (step ? 1 / 60 : 0)) > 1e-7)
    throw Error('Light transfer simulation missed a frame')
  const spot = lab.flash.spot,
    flame = lab.flame
  const p = camera.position.clone()
  const visible = []
  if (body.root.visible && body.held.root.visible)
    for (const [mode, tool] of Object.entries(body.tools)) {
      if (!tool.visible) continue
      let n = 0,
        top = 1
      tool.updateWorldMatrix(true, true)
      tool.traverseVisible((mesh) => {
        if (!mesh.isMesh) return
        const a = mesh.geometry.attributes.position
        for (let j = 0; j < a.count; j++) {
          p.fromBufferAttribute(a, j).applyMatrix4(mesh.matrixWorld).project(camera)
          if (Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) > 1) continue
          n++
          top = Math.min(top, (1 - p.y) / 2)
        }
      })
      if (!n) continue
      // Derive the emitting point from the physical lamp, even if the
      // gameplay layer already requested a different light.
      const { onScreen, anchor, axis, forwardAngle, offset, aim } = window.lampProbe(mode)
      visible.push({
        mode,
        n,
        h: +(1 - top).toFixed(4),
        onScreen,
        offset: +offset.toFixed(6),
        anchor: +anchor.toFixed(6),
        axis: +axis.toFixed(6),
        forwardAngle: +forwardAngle.toFixed(6),
        aim: +aim.toFixed(6),
      })
    }
  // Synchronous canvas readback before WebGL discards its drawing buffer.
  // The central and upper wall samples exclude UI and all three housings.
  const screen = document.getElementById('scene')
  const canvas = document.createElement('canvas')
  canvas.width = 240
  canvas.height = 135
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(screen, 0, 0, 240, 135)
  const rgb = ctx.getImageData(0, 0, 240, 135).data
  function y(x0, y0, w, h) {
    let sum = 0
    for (let row = y0; row < y0 + h; row++)
      for (let i = 4 * (240 * row + x0), end = i + 4 * w; i < end; i += 4)
        sum += 54 * rgb[i] + 183 * rgb[i + 1] + 19 * rgb[i + 2]
    return +(sum / (w * h * 256)).toFixed(2)
  }
  const active = (l) => (l.visible ? +l.intensity.toFixed(4) : 0)
  return {
    time: +qa.now.toFixed(7),
    request: s.kit.mode,
    active: body.active,
    mounted: body.mounted,
    lower: +body.held.lower.value.toFixed(4),
    visible,
    spot: active(spot),
    flame: active(flame),
    wall: y(18, 9, 205, 64),
    centre: y(105, 54, 31, 20),
    matches: s.kit.matches,
    image: images ? canvas.toDataURL('image/png').split(',')[1] : undefined,
  }
}

const changes = (values) => values.slice(1).map((v, i) => Math.abs(v - values[i]))
function analyse(rows, from, to, expect) {
  const name = from + ' to ' + to
  const height = (mode) => rows.map((row) => row.visible.find((m) => m.mode === mode)?.h ?? 0)
  const old = height(from),
    fresh = height(to)
  function descent(values, mode) {
    const full = values[0]
    const partial = values.filter((h) => h > 0.04 * full && h < 0.95 * full)
    const maxStep = Math.max(...changes(values))
    const reversal = Math.max(...values.slice(1).map((h, i) => h - values[i]))
    expect(
      full > 0.06 &&
        values.at(-1) === 0 &&
        partial.length >= 3 &&
        maxStep < 0.45 * full &&
        reversal < 0.12 * full,
      name + ' abrupt ' + mode + ' travel ' + values.map(round),
    )
    return { height: full, intermediate: partial.length, maxStep: round(maxStep) }
  }
  const down = descent(old, from)
  const up = descent([...fresh].reverse(), to)
  const lastOld = old.findLastIndex((h) => h > 0),
    firstNew = fresh.findIndex((h) => h > 0)
  expect(
    firstNew > lastOld && firstNew - lastOld < 13,
    name + ' tool overlap or long gap ' + [lastOld, firstNew],
  )
  const y = rows.map((row) => row.wall),
    central = rows.map((row) => row.centre)
  const spot = rows.map((row) => row.spot),
    flame = rows.map((row) => row.flame)
  const jump = (a) => round(Math.max(...changes(a)))
  const summary = {
    down,
    up,
    offscreenFrames: firstNew - lastOld - 1,
    wallStep: jump(y),
    centreStep: jump(central),
    spotStep: jump(spot),
    flameStep: jump(flame),
    minWall: Math.min(...y),
    maxWall: Math.max(...y),
  }
  expect(summary.wallStep < 9 && summary.centreStep < 36, name + ' wall jumped ' + JSON.stringify(summary))
  expect(
    summary.spotStep < 3 && summary.flameStep < 2.4,
    name + ' light power jumped ' + JSON.stringify(summary),
  )
  expect(
    summary.minWall > Math.min(y[0], y.at(-1)) * 0.46 &&
      summary.maxWall < Math.max(y[0], y.at(-1)) * 1.35 + 1,
    name + ' blank or overbright wall ' + JSON.stringify(summary),
  )
  return summary
}

// Call immediately after the story blackout tests. They consume all four
// matches, so use the starting oil bottle through the normal inventory UI.
export async function lightSwitches(d, { save, expect }) {
  const { press, page, read, place, settleView, tick } = d
  await read(installLampProbe)
  const before = await d.state()
  assert.equal(before.kit.mode, 'none')
  if (before.kit.matches < 3) {
    await press('Tab')
    await d.item('oil')
    await d.act('use-item')
    await press('Tab')
    await settleView()
  }
  const supply = (await d.state()).kit.matches
  assert.ok(supply >= 3)
  const motion = await read(() => {
    const old = qa.settings.motion
    qa.settings.motion = 1
    qa.applySettings()
    return old
  })
  await place(...position)
  await settleView()
  await tick(0.52)
  assert.deepEqual(
    await read(() => [
      qa.demo,
      qa.s.blackout,
      +(qa.o.pipeline.effectiveExposure ?? qa.o.pipeline.uniforms.exposure.value).toFixed(5),
    ]),
    [null, true, 1.14],
  )
  const stats = { position, hz: 60, transfers: [], rapid: [] }
  const capture = async (label, i, step = true) => {
    const row = await read(inspectFrame, { step, images: !!save })
    if (row.image)
      await save(
        'switch-' + label + '-' + String(i).padStart(2, '0') + '.png',
        Buffer.from(row.image, 'base64'),
      )
    delete row.image
    expect(row.visible.length <= 1, label + ' overlapping tools at ' + i)
    for (const model of row.visible) {
      expect(model.h < 0.45, label + ' tool crossed wall sample at ' + i)
      const active = model.mode === 'torch' ? row.spot : row.flame
      if (model.onScreen && active > 0.12)
        expect(
          model.offset < 0.005 &&
            model.aim < 0.075 &&
            model.anchor < 0.005 &&
            model.axis < 0.01 &&
            model.forwardAngle < 0.8,
          label + ' emitter displaced at ' + i + ' ' + JSON.stringify(model),
        )
    }
    return row
  }
  const settled = (row, mode) => {
    const shown = row.visible[0]
    const light =
      mode === 'none'
        ? !row.spot && !row.flame
        : mode === 'torch'
          ? row.spot > 1 && !row.flame
          : !row.spot && row.flame > 0.2
    const model =
      mode === 'none'
        ? !shown
        : shown?.mode === mode &&
          shown.onScreen &&
          shown.offset < 0.005 &&
          shown.aim < 0.075 &&
          shown.forwardAngle < 0.8 &&
          shown.anchor < 0.005 &&
          shown.axis < 0.01 &&
          row.active === mode &&
          row.mounted === mode
    expect(row.request === mode && model && light, 'Settled ' + mode + ' ' + JSON.stringify(row))
  }
  await press('1', 0.8)
  let last = await capture('initial', 0, false)
  settled(last, 'torch')
  for (const [key, from] of [
    ['2', 'torch'],
    ['3', 'lantern'],
    ['1', 'lighter'],
  ]) {
    const to = names[+key],
      rows = [last]
    await page.keyboard.press(key)
    for (let i = 1; i <= 36; i++) rows.push(await capture(key, i))
    expect(
      rows.slice(1).every((r) => r.request === to),
      'Wrong requested light ' + to,
    )
    last = rows.at(-1)
    settled(last, to)
    stats.transfers.push({ from, to, ...analyse(rows, from, to, expect), frames: rows })
  }
  for (const [i, [key, steps, wanted]] of [
    ['3', 2, 'lighter'],
    ['1', 36, 'torch'],
    ['2', 3, 'lantern'],
    ['3', 3, 'lighter'],
    ['1', 36, 'torch'],
    ['2', 3, 'lantern'],
    ['2', 36, 'none'],
  ].entries()) {
    await page.keyboard.press(key)
    const rows = []
    for (let j = 0; j < steps; j++) rows.push(await capture('rapid' + i, j))
    expect(
      rows.every((r) => r.request === wanted),
      'Rapid reselect ' + key + ' lost ' + wanted,
    )
    if (steps === 36) settled(rows.at(-1), wanted)
    stats.rapid.push({ key, wanted, rows })
  }
  // Re-select the physical torch during its first two frames of descent.
  // It must reverse in place, never finish a swap to the cancelled lighter.
  const reverse = stats.rapid.slice(0, 2).flatMap((r) => r.rows)
  expect(
    reverse.every((r) => r.visible.length === 1 && r.visible[0].mode === 'torch'),
    'Re-selecting the outgoing torch dropped it',
  )
  const relight = stats.rapid.slice(0, 5).flatMap((r) => r.rows)
  const steps = changes([last, ...relight].map((r) => r.wall))
  expect(
    Math.max(...steps) < 9 && relight.every((r) => r.wall > last.wall * 0.46),
    'Rapid reselect wall jump ' + round(Math.max(...steps)),
  )
  await tick(0.42)
  settled(await capture('off', 0, false), 'none')
  assert.equal((await d.state()).kit.matches, supply - 3)
  await read((value) => {
    qa.settings.motion = value
    qa.applySettings()
  }, motion)
  return stats
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv.find((s) => s.startsWith('--output='))?.slice(9)
  if (output) await mkdir(output, { recursive: true })
  const save = output ? async (name, data) => writeFile(resolve(output, name), data) : null
  const d = await openLab({ gl: process.argv.includes('--gl'), width, height })
  const issues = []
  let restore
  try {
    const info = await d.start()
    restore = await lockLightExposure(d)
    await d.page.addStyleTag({ content: '#hud { visibility:hidden }' })
    await d.press('Enter', 8.39)
    await d.top(null)
    await d.place(2.246, -3.73, 0, -0.18)
    await d.use('lights', 1.88)
    const stats = await lightSwitches(d, {
      save,
      expect: (ok, msg) => {
        if (!ok) issues.push(msg)
      },
    })
    if (save) await save('switches.json', JSON.stringify({ info, stats, issues }, null, 2) + '\n')
    console.log(stats.transfers.map(({ frames, ...values }) => values))
    assert.deepEqual(d.errors, [])
    assert.ok(!issues.length, issues.join('\n'))
  } finally {
    try {
      await restore?.()
    } finally {
      await d.close()
    }
  }
}
