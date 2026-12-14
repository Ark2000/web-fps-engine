import type * as THREE from 'three/webgpu'
import { clamp, damp } from '../core/rng'
import { MASK_SOLID, type SpatialWorld } from './SpatialWorld'

export interface MoveInput {
  forward: number // -1..1
  right: number // -1..1
  lookDx: number // radians
  lookDy: number // radians
  sprint: boolean
  crouch: boolean
  zoom?: boolean
}

export interface ControllerTune {
  eye?: number
  crouchEye?: number
  radius?: number
  walkSpeed?: number
  sprintSpeed?: number
  crouchSpeed?: number
  zoomSpeed?: number
  accel?: number
  bobAmp?: number
  stepLength?: number
  crouchStepLength?: number
  fov?: number
  sprintFov?: number
  zoomFov?: number
  minPitch?: number
  maxPitch?: number
  mask?: number
}

export interface ControllerState {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  vx: number
  vz: number
  eyeHeight: number
  moving: boolean
  sprint: boolean
  crouch: boolean
  step: boolean
  pace: number
  bob: number
  fov: number
}

/**
 * DOM-free first-person movement & camera controller.
 * Reuses a single `state` object for zero per-frame allocations.
 */
export class FirstPersonController {
  readonly world: SpatialWorld
  readonly tune: Required<ControllerTune>
  readonly state: ControllerState
  private strideDist = 0
  private kick = 0

  constructor(world: SpatialWorld, tune: ControllerTune = {}) {
    this.world = world
    this.tune = {
      eye: tune.eye ?? 1.6,
      crouchEye: tune.crouchEye ?? 1.04,
      radius: tune.radius ?? 0.23,
      walkSpeed: tune.walkSpeed ?? 2.3,
      sprintSpeed: tune.sprintSpeed ?? 3.7,
      crouchSpeed: tune.crouchSpeed ?? 1.1,
      zoomSpeed: tune.zoomSpeed ?? 1.32,
      accel: tune.accel ?? 16,
      bobAmp: tune.bobAmp ?? 0.02,
      stepLength: tune.stepLength ?? 0.8,
      crouchStepLength: tune.crouchStepLength ?? 0.57,
      fov: tune.fov ?? 67,
      sprintFov: tune.sprintFov ?? 71,
      zoomFov: tune.zoomFov ?? 42,
      minPitch: tune.minPitch ?? -1.46,
      maxPitch: tune.maxPitch ?? 1.44,
      mask: tune.mask ?? MASK_SOLID,
    }
    this.state = {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      eyeHeight: this.tune.eye,
      moving: false,
      sprint: false,
      crouch: false,
      step: false,
      pace: 0,
      bob: 0,
      fov: this.tune.fov,
    }
  }

  update(dt: number, input: MoveInput): void {
    const s = this.state
    const t = this.tune
    s.yaw -= input.lookDx
    s.pitch = clamp(s.pitch - input.lookDy, t.minPitch, t.maxPitch)

    const fx = input.right
    const fz = -input.forward
    const mag = Math.hypot(fx, fz)
    const inv = mag > 1 ? 1 / mag : 1
    s.crouch = input.crouch
    s.sprint = !s.crouch && !input.zoom && input.sprint && mag > 0.05

    const speed = s.crouch
      ? t.crouchSpeed
      : input.zoom
        ? t.zoomSpeed
        : s.sprint
          ? t.sprintSpeed
          : t.walkSpeed

    const cos = Math.cos(s.yaw)
    const sin = Math.sin(s.yaw)
    const targetVx = (fx * cos + fz * sin) * inv * speed
    const targetVz = (fz * cos - fx * sin) * inv * speed

    s.vx = damp(s.vx, targetVx, t.accel, dt)
    s.vz = damp(s.vz, targetVz, t.accel, dt)

    const oldX = s.x
    const oldZ = s.z
    this.world.move(s, s.vx * dt, s.vz * dt, t.radius, s.eyeHeight + 0.14, t.mask)

    const moved = Math.hypot(s.x - oldX, s.z - oldZ)
    s.moving = moved > 0.0005
    s.eyeHeight = damp(s.eyeHeight, s.crouch ? t.crouchEye : t.eye, 13.5, dt)

    const targetBob = clamp(moved / Math.max(dt, 0.001) / t.walkSpeed, 0, 1.35)
    s.bob = damp(s.bob, targetBob, 9, dt)
    s.pace += moved * (s.crouch ? 5.4 : s.sprint ? 4.3 : 4.6)

    const stepLen = s.crouch ? t.crouchStepLength : t.stepLength
    this.strideDist += moved
    if (this.strideDist >= stepLen) {
      this.strideDist %= stepLen
      s.step = true
      this.kick = s.sprint ? 1.2 : s.crouch ? 0.3 : 0.9
    } else {
      s.step = false
    }
    this.kick *= Math.exp(-dt * 10)

    const targetFov = input.zoom ? t.zoomFov : s.sprint && s.moving ? t.sprintFov : t.fov
    s.fov = damp(s.fov, targetFov, 10, dt)
  }

  applyCamera(cam: THREE.PerspectiveCamera, motionScale = 1, shake = 0): void {
    const s = this.state
    const bob = s.bob * motionScale
    const sway = s.sprint ? 1.35 : s.crouch ? 0.45 : 1
    const q = shake * motionScale * 0.014

    cam.position.set(
      s.x + (q ? (Math.random() - 0.5) * q : 0),
      s.y + s.eyeHeight + Math.sin(s.pace * 2) * this.tune.bobAmp * bob * sway - this.kick * 0.006 * motionScale,
      s.z + (q ? (Math.random() - 0.5) * q : 0),
    )
    // Note: never add view-turn warp/roll! Only gentle pitch bob when walking.
    cam.rotation.set(s.pitch + Math.sin(s.pace * 2 + 0.7) * 0.003 * bob, s.yaw, 0, 'YXZ')
    if (Math.abs(cam.fov - s.fov) > 0.01) {
      cam.fov = s.fov
      cam.updateProjectionMatrix()
    }
    cam.updateMatrixWorld()
  }

  snapshot(): [number, number, number, number, number] {
    const s = this.state
    return [s.x, s.y, s.z, s.yaw, s.pitch]
  }

  restore(a: readonly number[]): void {
    const s = this.state
    s.x = a[0] ?? 0
    s.y = a[1] ?? 0
    s.z = a[2] ?? 0
    s.yaw = a[3] ?? 0
    s.pitch = a[4] ?? 0
    s.vx = 0
    s.vz = 0
    s.bob = 0
    s.step = false
    this.strideDist = 0
    this.kick = 0
  }
}
