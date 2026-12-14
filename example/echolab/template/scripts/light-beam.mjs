import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { openLab } from './driver.mjs'
import { width, height, round } from './light-pixels.mjs'
import { lockLightExposure, installLightView, perturbLamp, pressureFrame } from './light-view.mjs'
import { pattern, avg, w, h } from './light-pattern.mjs'

// A fifth coordinate means a real W input to the collision stop. Other
// poses are walkable camera placements, including both sides of the trim.
// The door lettering and its indicator have independent material contrast.
const poses = {
  wall: [-5.4, -2.86, Math.PI / 2, 0, 1.12],
  near: [-5.5, -2.86, Math.PI / 2, 0],
  mid: [-4.3, -2.86, Math.PI / 2, 0],
  angle: [-6.15, -2.86, 0.63, 0],
  locker: [4.43, 1.05, -Math.PI / 2, -0.06, 1.07],
  switch: [2.246, -4.81, 0, -0.93],
  stop: [2.314, -3.73, 0, -0.77, 1.4],
  corner: [2.37, -4.94, -1.19, -0.23],
  panel: [3.44, -3.24, 0, -0.72, 1.26],
  side: [-1.025, -4.93, 0.94, -0.23],
  jamb: [-1.044, -4.69, 0.84, -0.19],
  wheel: [-0.43, -4.05, 0, -1.21, 1.17],
  door: [0.76, -3.89, 0, -0.13, 1.29],
  floor: [-4.3, -2.86, Math.PI / 2, -1.16],
}
const names = ['none', 'torch', 'lantern', 'lighter']
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const peak = (arr) => Math.max(...arr.slice(1).map((v, i) => Math.abs(v - arr[i])))
const pixels = async (frame) => {
  const { data, info } = await sharp(Buffer.from(frame.rgb, 'base64'))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height, info.channels], [w, h, 3])
  delete frame.rgb
  return data
}

async function independent(d, mode, expect, id) {
  const [a, b] = await d.read(perturbLamp, mode)
  const before = await pixels(a),
    after = await pixels(b)
  let delta = 0
  for (let i = 0; i < before.length; i++) delta += Math.abs(before[i] - after[i])
  const result = {
    shift: dist(a.model, b.model),
    source: dist(a.pos, b.pos),
    axis: a.axis ? dist(a.axis, b.axis) : 0,
    power: Math.abs(a.watts - b.watts),
    room: round(delta / before.length),
  }
  expect(
    result.shift > 0.01 &&
      result.source < 0.001 &&
      result.axis < 0.002 &&
      result.power < 0.02 &&
      result.room < 1.6,
    id + ' source still follows model ' + JSON.stringify(result),
  )
  return result
}

function checkView(name, index, stats, expect) {
  const id = name + ' ' + names[index]
  const { gain, fill, area, redClip, highlight, detail, curve, abrupt, radius50 } = stats
  const solid = ['near', 'wall', 'locker'].includes(name)
  if (!['floor', 'mid'].includes(name)) {
    const minimum = solid ? [85, 55, 30] : [18, 14, 8]
    expect(
      gain > minimum[index - 1] && area > (solid ? 65 : 14) && fill > (solid ? 70 : 12),
      id + ' unreadable centre: gain ' + gain + ', coverage ' + fill + '%, field ' + area + '%',
    )
  }
  if (solid) {
    expect(highlight < 12 && redClip < 28, id + ' clipped centre ' + [highlight, redClip])
    if (name !== 'locker') expect(detail > 4, id + ' wall texture lost ' + detail)
  }
  // 4-pixel annular medians of lit-minus-unlit luminance. Test the core,
  // shoulder, outer spill and soft fade on the same textured wall.
  if (index === 1 && ['near', 'wall'].includes(name)) {
    const centre = avg(curve.slice(0, 3)),
      shoulder = avg(curve.slice(5, 8))
    const spill = avg(curve.slice(12, 15)),
      edge = avg(curve.slice(16, 19))
    expect(
      centre > 125 &&
        shoulder > centre * 0.38 &&
        shoulder < centre * 0.99 &&
        spill > 12 &&
        spill < shoulder * 0.85 &&
        edge > 4 &&
        edge < spill,
      id + ' missing beam layers ' + [centre, shoulder, spill, edge].map(round),
    )
    expect(
      abrupt < 36 && radius50 >= 0.12 && radius50 <= (name === 'wall' ? 0.44 : 0.28),
      id + ' hard or uneven beam ' + [abrupt, radius50],
    )
  }
}

// Clock and keyboard are shared by all four runs. Render the actual scene
// after every second simulation step, before the next input is delivered.
async function walk(d, mode, base, expect) {
  const { place, tick, page, read } = d
  await place(-5.21, -2.86, Math.PI / 2, 0)
  await tick(0.6)
  const samples = []
  for (const [key, count] of [
    ['w', 24],
    ['ArrowLeft', 6],
    ['ArrowRight', 6],
    ['s', 24],
  ]) {
    await page.keyboard.down(key)
    try {
      for (let j = 0; j < count; j++) {
        const sample = await read(async (mode) => {
          // Present each sample on its own browser frame. Scene textures
          // can remain cached across repeated renders in one JS task.
          await new Promise(requestAnimationFrame)
          advance(2 / 60)
          const { eye, dir, y, watts, scale, pos } = window.beamFrame(mode, 'motion')
          return { eye, dir, y, watts, scale, pos }
        }, mode)
        samples.push(sample)
      }
    } finally {
      await page.keyboard.up(key)
    }
  }
  const travel = samples.map((row) => row.eye[0])
  assert.ok(Math.min(...travel) < -6.15 && travel.at(-1) > -5.35, 'Did not reach and back away from wall')
  assert.ok(Math.abs(samples[29].dir[2]) > 0.15, 'Did not turn against wall')
  if (!base) return { samples }
  const gains = samples.map((s, i) => {
    assert.ok(
      dist(s.eye, base[i].eye) < 0.002 && dist(s.dir, base[i].dir) < 0.002,
      'Camera changed during ' + mode + ' walk',
    )
    return round(s.y - base[i].y)
  })
  const minimum = Math.min(...gains),
    jump = round(peak(gains))
  const start = avg(gains.slice(0, 4)),
    contact = avg(gains.slice(21, 24))
  const power = samples.map((row) => row.watts)
  const ratio = Math.min(...power) / Math.max(...power)
  expect(
    minimum > { torch: 80, lantern: 44, lighter: 20 }[mode] && jump < 39,
    mode + ' walk blind or jump ' + [minimum, jump],
  )
  expect(
    contact > start * 0.66 && Math.min(...power) > 0,
    mode + ' room dimmed before contact ' + [start, contact, ratio].map(round),
  )
  return { minimum, jump, ratio: round(ratio), contact: round(contact), gains, samples }
}

export async function lightBeam(d, { expect, save }) {
  const { read, place, hold, press, tick, settleView } = d
  await read(installLightView)
  const report = {
    poses,
    views: {},
    motion: {},
    independence: {},
    forced: { walkable: false, distance: 0.11, views: {} },
  }
  const cameras = {},
    base = {}
  const resetDark = async (force = false) => {
    if (force || (await read(() => qa.s.vitals.darkness > 5.1))) {
      // Long unlit takes trigger the story's flash and pursuit. Give the
      // player a real interval of light between dark reference groups.
      await press('1', 4.22)
      await press('f', 0.64)
    }
  }
  assert.equal((await d.state()).kit.mode, 'none')
  for (const [index, mode] of names.entries()) {
    if (index) await press(String(index), 0.8)
    for (const [name, [x, z, yaw, pitch, step]] of Object.entries(poses)) {
      if (!index) await resetDark()
      await place(x, z, yaw, pitch)
      if (step) await hold('w', step, 0.45)
      else await tick(0.55)
      await settleView()
      const id = name + '-' + mode
      const legal = await read(() => qa.lab.canOccupy({ pose: qa.fp.state, progress: qa.s.progress }))
      assert.ok(legal, 'Beam pose obstructed ' + name)
      if (save) {
        await read(() => qa.render(1 / 60, qa.now))
        await save('beam-' + id + '.png', await d.page.screenshot({ timeout: 25000 }))
      }
      const frame = await read(async (mode) => {
        await new Promise(requestAnimationFrame)
        return window.beamFrame(mode)
      }, mode)
      const rgb = await pixels(frame)
      const row = (report.views[name] ??= {})
      const reference = (base[name] ??= rgb)
      const pose = (cameras[name] ??= frame)
      assert.ok(
        dist(frame.eye, pose.eye) < 0.002 && dist(frame.dir, pose.dir) < 0.002,
        'Changed beam pose ' + id,
      )
      row[mode] = { ...frame, ...pattern(rgb, reference) }
      if (index) {
        expect(!frame.blocked, id + ' source behind obstruction')
        expect(
          frame.origin && dist(frame.pos, frame.origin) < 0.005,
          id + ' scene light missed the view mount',
        )
        if (mode === 'torch' && frame.origin) {
          const target = frame.dir.map((v, i) => frame.eye[i] + v * frame.depth - frame.pos[i])
          const distance = Math.hypot(...target)
          expect(
            distance > 0 &&
              dist(
                frame.axis,
                target.map((v) => v / distance),
              ) < 0.075,
            id + ' light missed the visual target',
          )
        }
        checkView(name, index, row[mode], expect)
        if (['near', 'wall'].includes(name)) report.independence[id] = await independent(d, mode, expect, id)
      }
      if (name === 'wall') {
        const forced = await read(pressureFrame, mode)
        if (save) await save('diagnostic-11cm-' + mode + '.png', Buffer.from(forced.rgb, 'base64'))
        const data = await pixels(forced)
        const test = (report.forced.views[mode] = { ...forced, ...pattern(data, (base.forced ??= data)) })
        if (index)
          expect(
            test.gain > [0, 60, 35, 18][index] && test.area > 50 && !test.blocked,
            mode + ' 11 cm diagnostic ' + [test.gain, test.area],
          )
      }
    }
    if (!index) await resetDark(true)
    report.motion[mode] = await walk(d, mode, report.motion.none?.samples, expect)
  }
  await press('f', 0.66)
  return report
}

// A material seen with the lamp off can keep that original intensity on a
// later visit. Read the very first draw in matrix(), repeat it at the same
// instant and on the next tick, then approach the same wall using W.
export async function wallSweep(d, mode, first, reference, expect) {
  const sample = async (step = 0) =>
    d.read(async (step) => {
      await new Promise(requestAnimationFrame)
      if (step) advance(step / 60)
      const { o, s, lab } = qa
      qa.render(1 / 60, qa.now)
      const scene = document.getElementById('scene')
      const canvas = document.createElement('canvas')
      canvas.width = 88
      canvas.height = 56
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const rx = scene.width / 960,
        ry = scene.height / 540
      ctx.drawImage(scene, 439 * rx, 228 * ry, 88 * rx, 56 * ry, 0, 0, 88, 56)
      const data = ctx.getImageData(0, 0, 88, 56).data
      let sum = 0
      for (let i = 0; i < data.length; i += 4) sum += 54 * data[i] + 183 * data[i + 1] + 19 * data[i + 2]
      return {
        y: +(sum / (256 * 88 * 56)).toFixed(2),
        eye: o.camera.position.toArray(),
        mode: s.kit.mode,
        blackout: s.blackout,
        power: (s.kit.mode === 'torch' ? lab.flash.spot : lab.flame).intensity,
      }
    }, step)
  const repeat = await sample()
  const next = await sample(1)
  expect(
    Math.abs(repeat.y - first) < 4 && Math.abs(next.y - first) < 8,
    mode + ' 08 first draw changed ' + [first, repeat.y, next.y],
  )
  await d.place(1.53, -8.29, -Math.PI / 2, 0)
  await d.tick(0.45)
  const samples = [await sample()]
  await d.page.keyboard.down('w')
  try {
    for (let i = 0; i < 16; i++) samples.push(await sample(2))
  } finally {
    await d.page.keyboard.up('w')
  }
  for (let i = 0; i < 4; i++) samples.push(await sample(2))
  assert.ok(
    samples.at(-1).eye[0] > 2.15 && samples.every((r) => r.mode === mode && r.blackout),
    '08 approach interrupted',
  )
  const result = { first, repeat, next, samples }
  if (reference) {
    const gains = samples.map((row, i) => {
      assert.ok(dist(row.eye, reference.samples[i].eye) < 0.002, '08 approach moved between exposures')
      return round(row.y - reference.samples[i].y)
    })
    const minimum = Math.min(...gains),
      jump = round(peak(gains))
    expect(
      minimum > { torch: 80, lantern: 44, lighter: 20 }[mode] && jump < 30,
      mode + ' 08 wall dark or intermittent ' + [minimum, jump],
    )
    Object.assign(result, { minimum, jump, gains })
  }
  return result
}

// The primary tests hold exposure fixed. Repeat the contact pose with
// normal metering and check the final user-visible range only.
export async function autoLightSmoke(d, expect) {
  await d.read(installLightView)
  await d.place(...poses.wall.slice(0, 4))
  await d.hold('w', poses.wall[4], 0.45)
  const result = {}
  for (const [i, mode] of names.entries()) {
    if (i) await d.press(String(i), 0.65)
    for (let j = 0; j < 12; j++)
      await d.read(async () => {
        await new Promise(requestAnimationFrame)
        advance(1 / 30, true)
      })
    const sample = await d.read(async (mode) => {
      await new Promise(requestAnimationFrame)
      const { y, eye, exposure } = window.beamFrame(mode, 'auto')
      const { enabled, locked, error, samples } = qa.o.pipeline.autoExposure.snapshot()
      return { y, eye, exposure, enabled, locked, error, samples }
    }, mode)
    result[mode] = sample
    expect(
      sample.enabled && !sample.locked && !sample.error && sample.exposure > 0,
      mode + ' auto exposure unavailable',
    )
    expect(
      sample.eye[0] < -6.15 && dist(sample.eye, result.none.eye) < 0.002,
      'Moved from auto exposure contact pose',
    )
    if (i)
      expect(
        sample.y > result.none.y + [0, 55, 35, 18][i] && sample.y < 245,
        mode + ' auto exposure contact ' + sample.y,
      )
  }
  await d.press('f', 0.66)
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv.find((s) => s.startsWith('--output='))?.slice(9)
  if (output) await mkdir(output, { recursive: true })
  const save = output ? async (name, buf) => writeFile(resolve(output, name), buf) : undefined
  const d = await openLab({ width, height, gl: process.argv.includes('--gl') })
  const issues = []
  let restore
  try {
    const info = await d.start()
    restore = await lockLightExposure(d)
    await d.page.addStyleTag({ content: '#hud{visibility:hidden}' })
    await d.read(() => {
      qa.settings.motion = 0
      qa.applySettings()
    })
    await d.press('Enter', 8.39)
    await d.top(null)
    await d.place(2.246, -3.73, 0, -0.18)
    await d.use('lights', 1.88)
    const report = await lightBeam(d, {
      expect: (ok, message) => {
        if (!ok) issues.push(message)
      },
      save,
    })
    await restore()
    restore = undefined
    if (await d.read(() => qa.o.pipeline.autoExposure?.snapshot().enabled))
      report.auto = await autoLightSmoke(d, (ok, detail) => {
        if (!ok) issues.push(detail)
      })
    if (save) await save('beam.json', JSON.stringify({ info, ...report, issues }, null, 2) + '\n')
    console.log(info.backend, issues)
    assert.deepEqual(d.errors, [])
    assert.deepEqual(issues, [])
  } finally {
    try {
      await restore?.()
    } finally {
      await d.close()
    }
  }
}
