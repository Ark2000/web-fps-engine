import { readFile, writeFile } from 'node:fs/promises'
import { PerspectiveCamera, Euler } from 'three/webgpu'
import { BodyCamera, CameraRig, FirstPersonController, SpatialWorld } from 'web-fps-engine'
import { ClassicCamera, configure } from '../src/camera.js'
import { PLAYER, CAMERA } from '../src/profile.js'
import { DEFAULT_SETTINGS } from '../src/state.js'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const reference = JSON.parse(await readFile(new URL('../test/observations.json', import.meta.url)))
export const rates = [24, 30, 60, 90, 120, 144, 240]
const empty = { forward: 0, right: 0, lookDx: 0, lookDy: 0, zoom: false, sprint: false, crouch: false }
const fmt = (n) => +n.toFixed(8)
function motor(mode, hz = 120) {
  const fp = new FirstPersonController(new SpatialWorld(), PLAYER)
  const camera = new PerspectiveCamera()
  const steps = []
  let clock = 0
  const rig = new CameraRig(camera, { ...CAMERA, onFootstep: () => steps.push(clock) })
  configure(fp, { ...fp.tune }, rig, mode, DEFAULT_SETTINGS, 1440, 810)
  const p = fp.state
  p.fov = fp.tune.fov
  const actual = mode === 'body' ? new BodyCamera(fp, rig) : new ClassicCamera(fp, rig)
  const euler = new Euler()
  const h = 1 / hz
  return {
    steps,
    run(seconds, keys = {}, impulse = {}) {
      const samples = []
      for (let i = 0; i < Math.round(seconds * hz); i++) {
        clock += h
        const input = { ...empty, ...keys, ...(i === 0 ? impulse : null) }
        const { x, z } = p
        actual.advance(h, input)
        if (mode === 'body') actual.pose(h, clock)
        else actual.pose(h, clock, input, (p.x - x) / h, (p.z - z) / h, 0, false)
        euler.setFromQuaternion(camera.quaternion, 'YXZ')
        samples.push({
          t: clock,
          speed: Math.hypot(p.vx, p.vz),
          yaw: p.yaw,
          pitch: p.pitch,
          z: p.z,
          sway: camera.position.x - p.x,
          heave: camera.position.y - p.y,
          push: camera.position.z - p.z,
          roll: euler.z,
          yawOffset: euler.y - p.yaw,
          pitchOffset: euler.x - p.pitch,
        })
      }
      return samples
    },
  }
}

const sets = {
  stand: [8, 0, {}],
  walk: [5, 1, { forward: 1 }],
  hurry: [3, 0.5, { forward: 1, sprint: true }],
  crouch: [5, 1, { forward: 1, crouch: true }],
  right: [1.9, 0.5, { right: 1 }],
}
function measure(mode) {
  const out = {}
  for (const [id, [time, settle, keys]] of Object.entries(sets)) {
    const player = motor(mode)
    const rows = player.run(time, keys).slice(Math.round(settle * 120))
    const mean = (k) => fmt(rows.reduce((total, s) => total + s[k], 0) / rows.length)
    const span = (k) => {
      const values = rows.map((s) => s[k])
      return fmt(Math.max(...values) - Math.min(...values))
    }
    out[id] = {
      speed: mean('speed'),
      steps: player.steps.length,
      sway: span('sway'),
      heave: span('heave'),
      bank: mean('roll'),
      rollRange: span('roll'),
      yawRange: span('yawOffset'),
      pitchRange: span('pitchOffset'),
      first: player.steps.length ? fmt(player.steps[0]) : null,
    }
  }
  const flick = motor(mode).run(0.2, {}, { lookDx: 0.215, lookDy: -0.1075 })
  const low = motor(mode).run(1, { crouch: true })
  out.turn = reference.turn.map(([t]) => {
    const s = flick[Math.round(t * 120) - 1]
    return [t, ...[s.yaw, s.pitch, s.roll].map(fmt)]
  })
  out.posture = reference.posture.map(([t]) => {
    const s = low[Math.round(t * 120) - 1]
    return [t, fmt(s.heave), fmt(s.push)]
  })
  out.start = rates.map((hz) => {
    const trial = motor(mode, hz)
    const walk = trial.run(1, { forward: 1 })
    const release = trial.run(1)
    return {
      hz,
      atSixth: fmt(walk[hz / 6 - 1].speed),
      metres: fmt(-walk.at(-1).z),
      brake: fmt(walk.at(-1).z - release.at(-1).z),
    }
  })
  return out
}
export function cameraMetrics() {
  const body = measure('body'),
    classic = measure('classic')
  return { reference, classic, body }
}

export async function verifyMetrics() {
  const data = cameraMetrics()
  const { body } = data
  await writeFile('reports/camera-metrics.json', JSON.stringify(data, null, 2) + '\n')
  for (const [id, actual] of Object.entries(sets)) {
    const ref = reference[id],
      test = body[id]
    assert.ok(Math.abs(test.speed - ref.speed) < 0.005, id + ' speed')
    assert.ok(Math.abs(test.steps - ref.steps) <= 1, id + ' footfalls')
    for (const key of ['sway', 'heave']) assert.ok(Math.abs(test[key] - ref[key]) < 0.008, id + ' ' + key)
    if (actual[1]) assert.ok(Math.abs(test.first - ref.first) < 0.13, id + ' contact')
  }
  assert.ok(Math.abs(body.right.bank - reference.right.bank) < 0.0035)
  for (let i = 0; i < body.turn.length; i++)
    for (const k of [1, 2]) assert.ok(Math.abs(body.turn[i][k] - reference.turn[i][k]) < 0.0001)
  for (let i = 0; i < body.posture.length; i++)
    assert.ok(Math.abs(body.posture[i][1] - reference.posture[i][1]) < 0.026)
  for (const [i, s] of body.start.entries()) {
    assert.ok(Math.abs(s.atSixth - reference.start[i].atSixth) < 0.0005)
    assert.ok(Math.abs(s.brake - reference.start[i].brake) < 0.007)
    assert.ok(Math.abs(s.metres - reference.start[i].metres) < 0.007)
  }
  return {
    hz: rates,
    steps: body.walk.steps,
    braking: body.start.map((s) => s.brake),
    heave: body.walk.heave,
    sway: body.walk.sway,
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await verifyMetrics())
