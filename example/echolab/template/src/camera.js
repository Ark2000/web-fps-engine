import { BODY_CAMERA, Spring, clamp, bodyCameraInput } from 'web-fps-engine'
import { PLAYER } from './profile.js'

export const PRESET = { classic: 'A  原版', body: 'B  随身记录' }

export function opticsFor(mode, settings, w, h) {
  const body = mode === 'body'
  const fov = body
    ? clamp(settings.bodyFov + bodyCameraInput(w, h).fov - BODY_CAMERA.fov, 52, 99)
    : settings.fov
  const motionScale = body ? settings.motion : 0.8 * settings.motion
  return {
    fov,
    motionScale,
    sprintFov: body ? fov : fov + motionScale * 4.36,
    zoomFov: body ? (fov * BODY_CAMERA.zoomFov) / BODY_CAMERA.fov : fov * 0.672,
  }
}

// Both lenses keep the same clearance envelope, including old save poses.
export function configure(controller, original, rig, mode, settings, w, h) {
  const { motionScale, ...field } = opticsFor(mode, settings, w, h)
  rig.tune.motionScale = motionScale
  Object.assign(controller.tune, original, mode === 'body' ? BODY_CAMERA : null, field, {
    radius: PLAYER.radius,
  })
}

// The original camera remains available for free movement as well as the
// controlled comparison. In the latter only the pose runs, over shared feet.
export class ClassicCamera {
  constructor(fp, rig) {
    this.fp = fp
    this.rig = rig
    this.inertia = new Spring(0, 10, 1.045)
    this.roll = new Spring(0, 13.75, 0.89)
    this.reset()
  }
  reset() {
    this.inertia.reset(0)
    this.roll.reset(0)
    this.lastSpeed = 0
    const s = this.rig.state
    this.rig.reset()
    s.eyeHeight = this.fp.state.crouch ? PLAYER.crouchEye : PLAYER.eye
    s.bobPhase = s.roll = s.footsteps = 0
  }
  advance(dt, m) {
    this.fp.tune.accel = m.crouch
      ? 10.76
      : m.sprint
        ? 6.76
        : Math.hypot(m.right, m.forward) > 0.1
          ? 9.24
          : 12.65
    this.fp.update(dt, m)
  }
  pose(dt, elapsed, m, vx, vz, stress, hold, fov = this.fp.state.fov) {
    const p = this.fp.state
    const speedAlong = -vx * Math.sin(p.yaw) - vz * Math.cos(p.yaw)
    this.inertia.target = clamp((speedAlong - this.lastSpeed) / dt, -14, 14) * 0.00136
    this.lastSpeed = speedAlong
    this.roll.target = clamp(m.lookDx / dt, -4, 4) * -0.00261
    const breathing = Math.sin(elapsed * (1.43 + stress * 2.474)) * (hold ? 0.08 : 1)
    const strength = this.rig.tune.motionScale
    const pitch = p.pitch + strength * (this.inertia.update(dt) + breathing * (0.00141 + stress * 0.00423))
    this.rig.update(dt, { ...p, pitch, vx, vz, fov }, elapsed)
    const cam = this.rig.camera
    cam.rotateZ(
      strength *
        (this.roll.update(dt) + 0.0038 * this.rig.state.bobWeight * Math.sin(this.rig.state.bobPhase)),
    )
    cam.position.y += strength * breathing * (0.003 + stress * 0.0065)
    cam.updateMatrixWorld()
  }
}

export function pipeShock(rig) {
  const amount = rig.tune.motionScale
  if (amount <= 0) return
  rig.addTrauma(0.825)
  rig.punch(-6.31, 1.14, 2.26, -4.8)
  rig.jolt(0.166)
}
