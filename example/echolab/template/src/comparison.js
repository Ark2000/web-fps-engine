import { PerspectiveCamera } from 'three/webgpu'
import { BodyCamera, CameraRig, FirstPersonController, damp } from 'web-fps-engine'
import { PLAYER, CAMERA } from './profile.js'
import { ClassicCamera, configure, opticsFor, pipeShock } from './camera.js'

// One deterministic collision path, two live views. Quantise only the
// rehearsal clock. The player's own mouse input is never recorded.
export const HZ = 120
const H = 1 / HZ
export const route = [
  [0.45, '静止 · 呼吸'],
  [2.05, '起步 · 步行', { forward: 1 }],
  [2.65, '急停 · 惯性'],
  [3.25, '向右侧移', { right: 1 }],
  [3.75, '左转 · 看向记录台', { yaw: 1.28, pitch: -0.2 }],
  [4.15, '定视'],
  [4.6, '回正', { yaw: -1.3, pitch: 0.2 }],
  [5.2, '向左侧移', { right: -1 }],
  [5.65, '下蹲', { crouch: true }],
  [6.45, '低姿行走', { forward: 1, crouch: true }],
  [6.95, '起身'],
  [9.15, '冲刺 · 接近隔音门', { forward: 1, sprint: true }],
  [9.6, '抵住门板 · 检查停步', { forward: 1, sprint: true }],
  [10.55, '退开', { forward: -1 }],
  [11.0, '向右转头', { yaw: -1.13, pitch: 0.08 }],
  [12.4, '顶管重击 · 回稳', { impact: true }],
]
export const RUN_FRAMES = Math.round(route.at(-1)[0] * HZ)
const ramps = route.map(([until, name, cmd = {}], index) => ({
  start: index ? Math.round(route[index - 1][0] * HZ) : 0,
  end: Math.round(until * HZ),
  name,
  cmd,
}))
const ease = (t) => t * t * (3 - 2 * t)
export function sampleRoute(frame, m) {
  const part = ramps.find((r) => r.end > frame) || ramps.at(-1)
  const l = part.end - part.start
  const w = ease((frame - part.start + 1) / l) - ease((frame - part.start) / l)
  const { forward = 0, right = 0, yaw = 0, pitch = 0, crouch = false, sprint = false } = part.cmd
  m.forward = forward
  m.right = right
  m.lookDx = -w * yaw
  m.lookDy = -w * pitch
  m.crouch = crouch
  m.sprint = sprint
  m.zoom = false
  return part
}

export class CameraComparison {
  constructor(world, start, settings, width, height, hooks = {}) {
    this.hooks = hooks
    this.player = new FirstPersonController(world, PLAYER)
    this.original = { ...this.player.tune }
    const rig = (id) =>
      new CameraRig(new PerspectiveCamera(), {
        ...CAMERA,
        onFootstep: (side, v) => {
          if (this.mode === id) hooks.step?.(side, v)
        },
      })
    this.body = new BodyCamera(this.player, rig('body'))
    this.classic = new ClassicCamera(this.player, rig('classic'))
    this.start = start
    this.motion = {}
    this.round = 0
    this.phase = 0
    this.resize(settings, width, height)
    this.restart()
  }
  get view() {
    return this[this.mode].rig
  }
  get elapsed() {
    return this.frame * H
  }
  get progress() {
    return this.frame / RUN_FRAMES
  }
  swap() {
    this.mode = this.mode === 'classic' ? 'body' : 'classic'
  }
  resize(settings, w, h) {
    configure(this.player, this.original, this.body.rig, 'body', settings, w, h)
    this.old = opticsFor('classic', settings, w, h)
    this.classic.rig.tune.motionScale = this.old.motionScale
    for (const view of [this.body, this.classic]) {
      view.rig.camera.aspect = w / h
      view.rig.camera.updateProjectionMatrix()
    }
  }
  restart() {
    const { x, z, yaw, pitch } = this.start
    this.player.restore([x, 0, z, yaw, pitch])
    const p = this.player.state
    p.crouch = false
    p.fov = this.player.tune.fov
    this.oldFov = this.old.fov
    this.classic.reset()
    this.body.reset()
    this.mode = this.round ? 'body' : 'classic'
    this.frame = 0
    this.label = route[0][1]
    this.classic.pose(H, 0, { lookDx: 0 }, 0, 0, 0, false, this.oldFov)
    this.body.pose(0, 0)
    this.hooks.reset?.()
  }
  // Updating both rigs allows a mid-stride A/B switch without resetting
  // a spring, re-running a collision, or doubling the footstep sound.
  step() {
    if (this.frame >= RUN_FRAMES) {
      if (this.round) return false
      this.round = 1
      this.restart()
    }
    const m = this.motion
    const r = sampleRoute(this.frame, m)
    this.label = r.name
    if (this.frame === r.start && r.cmd.impact) {
      pipeShock(this.body.rig)
      pipeShock(this.classic.rig)
      this.hooks.impact?.()
    }
    this.frame++
    const p = this.player.state
    const { x, z } = p
    this.body.advance(H, m)
    this.body.pose(H, this.elapsed)
    this.oldFov = damp(this.oldFov, p.sprint ? this.old.sprintFov : this.old.fov, 10, H)
    this.classic.pose(H, this.elapsed, m, (p.x - x) / H, (p.z - z) / H, 0, false, this.oldFov)
    this.hooks.pose?.(H, this)
    return true
  }
  tick(dt) {
    this.phase += Math.min(0.1, dt) * HZ
    while (this.phase >= 1 - 1e-9) {
      this.phase -= 1
      if (!this.step()) return false
    }
    return true
  }
  present(cam, fp, rig) {
    const lens = this.view.camera
    cam.position.copy(lens.position)
    cam.quaternion.copy(lens.quaternion)
    if (Math.abs(cam.fov - lens.fov) > 0.00001) {
      cam.fov = lens.fov
      cam.updateProjectionMatrix()
    }
    cam.updateMatrixWorld()
    Object.assign(fp.state, this.player.state, { fov: cam.fov })
    Object.assign(rig.state, this.view.state)
  }
}
