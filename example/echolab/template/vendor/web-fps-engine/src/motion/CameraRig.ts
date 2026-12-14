/**
 * CameraRig — WFE first-person grounded physical camera feel as layered additive channels over a base player pose:
 *
 *  - Locomotion: figure-8 stride cadence, lateral lean (`rollAngle`), damped crouch eye height,
 *    landing compression with spring recovery, idle breathing, and cadence-accurate `onFootstep` at every trough.
 *  - Impulse / trauma: critically damped angular + positional springs (`punch` / `jolt`) and trauma² noise shake.
 *  - Optical focus: spring zoom (`setZoom`) and soft attention pull (`lookAt`) that never fights player input.
 *
 * Angles passed to `punch`, `rollAngle` and FOV are in degrees; base yaw/pitch input is in radians (matching
 * `FirstPersonController.state`).
 */
import * as THREE from 'three/webgpu'
import type { Vec3Like } from '../world/SpatialWorld'

const DEG = Math.PI / 180
const TAU = Math.PI * 2

/** Damped harmonic spring on one scalar (semi-implicit Euler, sub-stepped for stability). */
export class Spring {
  value: number
  velocity = 0
  target: number
  /** Angular frequency ω (rad/s). */
  frequency: number
  /** Damping ratio ζ (1 = critical). */
  damping: number

  constructor(value = 0, frequency = 14, damping = 1) {
    this.value = value
    this.target = value
    this.frequency = frequency
    this.damping = damping
  }

  update(dt: number): number {
    const w = this.frequency
    const z = this.damping
    let rem = Math.min(dt, 0.1)
    while (rem > 1e-6) {
      const h = Math.min(rem, 1 / 240)
      const a = -w * w * (this.value - this.target) - 2 * z * w * this.velocity
      this.velocity += a * h
      this.value += this.velocity * h
      rem -= h
    }
    return this.value
  }

  /** Velocity impulse that yields a peak displacement ≈ `amount` for a critically damped spring. */
  kick(amount: number): void {
    this.velocity += amount * this.frequency * Math.E
  }

  reset(v = this.target): void {
    this.value = v
    this.target = v
    this.velocity = 0
  }

  get settled(): boolean {
    return Math.abs(this.value - this.target) < 1e-4 && Math.abs(this.velocity) < 1e-3
  }
}

/** Minimal pose input; `FirstPersonController.state` satisfies it directly. */
export interface CameraRigInput {
  /** Feet position. */
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  /** Horizontal velocity (m/s). */
  vx: number
  vz: number
  /** Vertical velocity (m/s); derived from y deltas when omitted. */
  vy?: number
  grounded?: boolean
  crouch?: boolean
  sprint?: boolean
  /** Base FOV in degrees (default rig `fov`). */
  fov?: number
}

export type FootSide = 'left' | 'right'

/** Optional external locomotion layer. All distances are metres and angles
 * are radians. Values are unscaled; only the rig applies motionScale. */
export interface CameraGait {
  eyeHeight: number
  bobPhase: number
  bobWeight: number
  bobX: number
  bobY: number
  forward: number
  yaw: number
  pitch: number
  roll: number
}

export interface CameraRigOptions {
  eyeHeight?: number
  crouchEyeHeight?: number
  /** Crouch transition rate (1/s, default 12). */
  crouchSpeed?: number
  fov?: number
  /** Distance per footstep (m) when walking (default 0.78; sprint ×1.25, crouch ×0.75). */
  stepLength?: number
  /** Vertical bob amplitude at walk speed (m, default 0.032). */
  bobVertical?: number
  /** Lateral bob amplitude at walk speed (m, default 0.022). */
  bobLateral?: number
  /** Reference walk speed for bob scaling (m/s, default 2.3). */
  walkSpeed?: number
  /** Max strafe roll in degrees (`cl_rollangle`, default 1.2). */
  rollAngle?: number
  /** Strafe speed reaching full roll (`cl_rollspeed`, m/s, default 3.8). */
  rollSpeed?: number
  /** Landing dip per m/s of fall speed (m, default 0.022), capped at `maxLandDip`. */
  landDip?: number
  maxLandDip?: number
  /** Minimum fall speed that triggers a landing (m/s, default 2.2). */
  landThreshold?: number
  /** Max shake angles in degrees at trauma 1 (pitch, yaw, roll). */
  shakeAngles?: [number, number, number]
  /** Max shake translation at trauma 1 (m). */
  shakeOffset?: number
  /** Trauma decay per second (default 0.9). */
  traumaDecay?: number
  /** Global motion scale (accessibility "reduce motion"; 0 disables bob/roll/shake). */
  motionScale?: number
  onFootstep?: (side: FootSide, speed: number) => void
  onLand?: (fallSpeed: number) => void
  seed?: number
}

export interface CameraRigState {
  eyeHeight: number
  bobPhase: number
  bobWeight: number
  bobX: number
  bobY: number
  roll: number
  trauma: number
  landOffset: number
  speed: number
  footsteps: number
  grounded: boolean
  fov: number
}

const _right = new THREE.Vector3()
const _euler = new THREE.Euler(0, 0, 0, 'YXZ')

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera
  readonly state: CameraRigState
  readonly tune: Required<Omit<CameraRigOptions, 'onFootstep' | 'onLand' | 'seed'>>
  onFootstep: CameraRigOptions['onFootstep']
  onLand: CameraRigOptions['onLand']

  // Angular springs (degrees) + positional springs (m) + fov spring (deg).
  readonly punchPitch = new Spring(0, 11, 0.75)
  readonly punchYaw = new Spring(0, 11, 0.75)
  readonly punchRoll = new Spring(0, 11, 0.75)
  readonly punchPos = new Spring(0, 16, 0.85)
  readonly fovKick = new Spring(0, 9, 0.9)
  readonly zoom = new Spring(0, 10, 1)
  readonly land = new Spring(0, 9, 0.62)

  private lookTarget: THREE.Vector3 | null = null
  private lookWeight = 0
  private lookSpeed = 3
  private lookBlend = 0
  private lookYaw = 0
  private lookPitch = 0
  private prevY = NaN
  private airVy = 0
  private wasGrounded = true
  private stepIndex = -1
  private readonly seeds: number[]
  private lastFov = -1

  constructor(camera: THREE.PerspectiveCamera, o: CameraRigOptions = {}) {
    this.camera = camera
    this.tune = {
      eyeHeight: o.eyeHeight ?? 1.6,
      crouchEyeHeight: o.crouchEyeHeight ?? 1.04,
      crouchSpeed: o.crouchSpeed ?? 12,
      fov: o.fov ?? camera.fov,
      stepLength: o.stepLength ?? 0.78,
      bobVertical: o.bobVertical ?? 0.032,
      bobLateral: o.bobLateral ?? 0.022,
      walkSpeed: o.walkSpeed ?? 2.3,
      rollAngle: o.rollAngle ?? 1.2,
      rollSpeed: o.rollSpeed ?? 3.8,
      landDip: o.landDip ?? 0.022,
      maxLandDip: o.maxLandDip ?? 0.16,
      landThreshold: o.landThreshold ?? 2.2,
      shakeAngles: o.shakeAngles ?? [2.6, 2.6, 3.5],
      shakeOffset: o.shakeOffset ?? 0.045,
      traumaDecay: o.traumaDecay ?? 0.9,
      motionScale: o.motionScale ?? 1,
    }
    this.onFootstep = o.onFootstep
    this.onLand = o.onLand
    const s = (o.seed ?? 7) * 0.618034
    this.seeds = [s * 13.1, s * 7.7, s * 3.3, s * 17.9, s * 5.1, s * 11.3]
    this.state = {
      eyeHeight: this.tune.eyeHeight,
      bobPhase: 0,
      bobWeight: 0,
      bobX: 0,
      bobY: 0,
      roll: 0,
      trauma: 0,
      landOffset: 0,
      speed: 0,
      footsteps: 0,
      grounded: true,
      fov: this.tune.fov,
    }
  }

  /** Additive view punch in degrees (Source `ViewPunch`); optional FOV kick in degrees. */
  punch(pitch: number, yaw = 0, roll = 0, fovKick = 0): void {
    this.punchPitch.kick(pitch)
    this.punchYaw.kick(yaw)
    this.punchRoll.kick(roll)
    if (fovKick) this.fovKick.kick(fovKick)
  }

  /** Positional kick along camera-down (m) — e.g. heavy door slam rattling the view. */
  jolt(amount: number): void {
    this.punchPos.kick(amount)
  }

  /** Add shake trauma (0..1, accumulates & clamps). Shake strength is trauma². */
  addTrauma(amount: number): void {
    this.state.trauma = Math.min(1, Math.max(0, this.state.trauma + amount))
  }

  /** Spring zoom by `fovDelta` degrees (negative = zoom in). 0 releases. */
  setZoom(fovDelta: number, frequency?: number): void {
    this.zoom.target = fovDelta
    if (frequency) this.zoom.frequency = frequency
  }

  /** Soft attention pull toward a world point (weight 0..1 of the full angle). `null` releases. */
  lookAt(target: Vec3Like | null, weight = 0.35, speed = 3): void {
    if (!target) {
      this.lookWeight = 0
      this.lookSpeed = speed
      return
    }
    if (!this.lookTarget) this.lookTarget = new THREE.Vector3()
    this.lookTarget.set(target.x, target.y, target.z)
    this.lookWeight = weight
    this.lookSpeed = speed
  }

  /** Trigger a landing explicitly (when the game knows the fall speed). */
  landed(fallSpeed: number): void {
    const t = this.tune
    const dip = Math.min(t.maxLandDip, fallSpeed * t.landDip)
    this.land.kick(-dip)
    if (fallSpeed > 5) this.punch(Math.min(4, fallSpeed * 0.35), 0, 0)
    this.onLand?.(fallSpeed)
  }

  /** Reset transient motion (teleports, cutscene exit). */
  reset(): void {
    this.punchPitch.reset(0)
    this.punchYaw.reset(0)
    this.punchRoll.reset(0)
    this.punchPos.reset(0)
    this.fovKick.reset(0)
    this.land.reset(0)
    this.state.trauma = 0
    this.state.bobWeight = 0
    this.stepIndex = Math.floor((this.state.bobPhase - Math.PI / 2) / Math.PI)
    this.lastFov = -1
    this.prevY = NaN
  }

  update(dt: number, input: CameraRigInput, elapsed = 0, gait?: CameraGait): void {
    const t = this.tune
    const s = this.state
    const ms = t.motionScale
    const step = Math.max(0, Math.min(dt, 0.1))

    // --- grounded / landing ------------------------------------------------------------------------------
    let vy = input.vy
    if (vy === undefined) vy = Number.isNaN(this.prevY) || step <= 0 ? 0 : (input.y - this.prevY) / step
    this.prevY = input.y
    const grounded = input.grounded ?? vy > -1.2
    if (!grounded) this.airVy = Math.min(this.airVy, vy)
    if (grounded && !this.wasGrounded) {
      const fall = -this.airVy
      if (fall >= t.landThreshold) this.landed(fall)
      this.airVy = 0
    }
    this.wasGrounded = grounded
    s.grounded = grounded

    // A supplied gait owns step timing and the eye transform. Landing,
    // focus, zoom and impulses remain common to both locomotion paths.
    const cy = Math.cos(input.yaw)
    const sy = Math.sin(input.yaw)
    _right.set(cy, 0, -sy)
    if (gait) {
      s.eyeHeight = gait.eyeHeight
      s.speed = Math.hypot(input.vx, input.vz)
      s.bobPhase = gait.bobPhase
      s.bobWeight = gait.bobWeight
      s.bobX = gait.bobX * ms
      s.bobY = gait.bobY * ms
      s.roll = gait.roll * ms
      this.stepIndex = Math.floor((s.bobPhase - Math.PI / 2) / Math.PI)
    } else {
      // --- crouch eye height -------------------------------------------------------------------------------
      const eyeTarget = input.crouch ? t.crouchEyeHeight : t.eyeHeight
      s.eyeHeight += (eyeTarget - s.eyeHeight) * (1 - Math.exp(-t.crouchSpeed * step))

      // --- figure-8 bob + footsteps ------------------------------------------------------------------------
      const speed = Math.hypot(input.vx, input.vz)
      s.speed = speed
      const moving = grounded && speed > 0.15
      const weightTarget = moving ? Math.min(1.4, speed / t.walkSpeed) : 0
      s.bobWeight += (weightTarget - s.bobWeight) * (1 - Math.exp(-8 * step))
      if (moving) {
        const stride = t.stepLength * (input.sprint ? 1.25 : input.crouch ? 0.75 : 1)
        // One footstep per π of phase: troughs of the vertical (2×) bob land on every step.
        s.bobPhase += ((speed * step) / stride) * Math.PI
        const idx = Math.floor((s.bobPhase - Math.PI / 2) / Math.PI)
        if (idx > this.stepIndex) {
          this.stepIndex = idx
          s.footsteps++
          this.onFootstep?.((idx & 1) === 0 ? 'right' : 'left', speed)
        }
      } else {
        // Ease phase toward the nearest rest point so resuming doesn't double-step.
        this.stepIndex = Math.floor((s.bobPhase - Math.PI / 2) / Math.PI)
      }
      s.bobX = Math.sin(s.bobPhase) * t.bobLateral * s.bobWeight * ms
      s.bobY = (Math.cos(2 * s.bobPhase) - 1) * 0.5 * t.bobVertical * s.bobWeight * ms

      // --- strafe roll ------------------------------------------------------------------------------------
      const side = input.vx * _right.x + input.vz * _right.z
      const rollTarget = -Math.sign(side) * Math.min(1, Math.abs(side) / t.rollSpeed) * t.rollAngle * DEG * ms
      s.roll += (rollTarget - s.roll) * (1 - Math.exp(-10 * step))
    }

    // --- springs ------------------------------------------------------------------------------------------
    this.punchPitch.update(step)
    this.punchYaw.update(step)
    this.punchRoll.update(step)
    this.punchPos.update(step)
    this.fovKick.update(step)
    this.zoom.update(step)
    s.landOffset = this.land.update(step)

    // --- trauma shake --------------------------------------------------------------------------------------
    s.trauma = Math.max(0, s.trauma - t.traumaDecay * step)
    const shake = s.trauma * s.trauma * ms
    let shP = 0
    let shY = 0
    let shR = 0
    let shX = 0
    let shZ = 0
    if (shake > 0) {
      const k = this.seeds
      const tt = elapsed * 23
      shP = noise1(tt + k[0]) * t.shakeAngles[0] * DEG * shake
      shY = noise1(tt + k[1]) * t.shakeAngles[1] * DEG * shake
      shR = noise1(tt + k[2]) * t.shakeAngles[2] * DEG * shake
      shX = noise1(tt + k[3]) * t.shakeOffset * shake
      shZ = noise1(tt + k[4]) * t.shakeOffset * shake
    }

    // --- attention pull --------------------------------------------------------------------------------------
    const eyeY = input.y + s.eyeHeight
    if (this.lookTarget && this.lookWeight > 0) {
      const dx = this.lookTarget.x - input.x
      const dy = this.lookTarget.y - eyeY
      const dz = this.lookTarget.z - input.z
      const yawTo = Math.atan2(-dx, -dz)
      const pitchTo = Math.atan2(dy, Math.hypot(dx, dz))
      this.lookYaw = wrap(yawTo - input.yaw)
      this.lookPitch = pitchTo - input.pitch
    }
    const lw = this.lookTarget ? this.lookWeight : 0
    this.lookBlend += (lw - this.lookBlend) * (1 - Math.exp(-this.lookSpeed * step))
    if (this.lookBlend < 1e-4 && lw === 0) this.lookTarget = null

    // --- compose ---------------------------------------------------------------------------------------------
    const cam = this.camera
    const lateral = s.bobX + shX
    const impulse = gait ? ms : 1
    const down = this.punchPos.value * impulse
    const depth = shZ - (gait?.forward ?? 0) * ms
    cam.position.set(
      input.x + _right.x * lateral + depth * sy,
      eyeY + s.bobY + s.landOffset * impulse - down,
      input.z + _right.z * lateral + depth * cy,
    )
    const pitchBob = gait ? gait.pitch * ms : Math.sin(2 * s.bobPhase + 0.6) * 0.0025 * s.bobWeight * ms
    _euler.set(
      input.pitch + this.lookPitch * this.lookBlend + this.punchPitch.value * DEG * impulse + shP + pitchBob,
      input.yaw + this.lookYaw * this.lookBlend + this.punchYaw.value * DEG * impulse + shY + (gait?.yaw ?? 0) * ms,
      s.roll + this.punchRoll.value * DEG * impulse + shR,
      'YXZ',
    )
    cam.quaternion.setFromEuler(_euler)
    const fov = (input.fov ?? t.fov) + this.zoom.value + this.fovKick.value * impulse
    s.fov = fov
    if (Math.abs(fov - this.lastFov) > 1e-3 || Math.abs(cam.fov - fov) > 1e-3) {
      cam.fov = fov
      cam.updateProjectionMatrix()
      this.lastFov = fov
    }
    cam.updateMatrixWorld()
  }
}

/** Smooth 1D pseudo-noise in [-1, 1] (sum of incommensurate sines; cheap, allocation-free). */
export function noise1(t: number): number {
  return (Math.sin(t * 1.0) * 0.5 + Math.sin(t * 2.31 + 1.7) * 0.3 + Math.sin(t * 4.79 + 4.1) * 0.2) / 1.0
}

function wrap(a: number): number {
  a = (a + Math.PI) % TAU
  if (a < 0) a += TAU
  return a - Math.PI
}
