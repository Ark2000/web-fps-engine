import { clamp, damp } from '../core/rng'
import type { LookRates } from '../ui/Input'
import type { ControllerTune, FirstPersonController, MoveInput } from '../world/FirstPersonController'
import { CameraRig, Spring, noise1, type CameraGait } from './CameraRig'

/** A slow inspection walk. Copy these metre/second values into a controller
 * or use your game's own locomotion tuning with the same camera. */
export const BODY_CAMERA = Object.freeze({
  eye: 1.58,
  crouchEye: 1.01,
  radius: 0.255,
  walkSpeed: 1.48,
  sprintSpeed: 2.67,
  crouchSpeed: 0.78,
  fov: 74,
  sprintFov: 74,
  zoomFov: 49.5,
  zoomSpeed: 1.04,
  minPitch: -1.41,
  maxPitch: 1.41,
} satisfies ControllerTune)

/** Call on initialisation and viewport changes, then use Input.lookRadians.
 * The short axis, not pixel density or monitor DPI, controls finger travel. */
export function bodyCameraInput(
  width: number,
  height: number,
): LookRates & {
  radius: number
  deadzone: number
  fov: number
} {
  const side = Math.max(1, Math.min(width, height))
  return {
    mouse: 0.00215,
    drag: 0.0034,
    touch: 2.7 / Math.max(320, side),
    horizontal: 1.82,
    vertical: 1.34,
    stick: 2.02,
    radius: clamp(side * 0.14, 38, 78),
    deadzone: 0.085,
    fov: height > width ? 83 : BODY_CAMERA.fov,
  }
}

export interface BodyCameraOptions {
  /** Response rates in reciprocal seconds. */
  lookResponse?: number
  startResponse?: number
  brakeResponse?: number
  postureResponse?: number
  /** Optional deterministic variation between footsteps. */
  seed?: number
  /** Scale gait without changing walk speed or the total number of contacts. */
  sway?: number
}

export interface BodyCameraSignals {
  /** 0..1, deepens breathing while keeping aim input independent. */
  stress?: number
  holdBreath?: boolean
  /** Additional angular travel in radians over this frame from continuous
   * devices. Use the optional pan output of Input.lookRadians. */
  pan?: { dx: number; dy: number }
}

const PI = Math.PI
const finite = (n: number) => (Number.isFinite(n) ? n : 0)
const smooth = (t: number) => t * t * (3 - 2 * t)
const duration = (s: number) => clamp(finite(s), 0, 0.1)

/** First-person locomotion and a replaceable pose for CameraRig. Neither
 * input events nor a rendering context are required. Call update INSTEAD
 * of updating the controller and rig separately, or split advance / pose
 * around portals and scripted relocations. A hard teleport needs reset().
 *
 * The character and the eye have separate collision queries. A footstep
 * belongs to the distance the body covered, even with zero camera motion. */
export class BodyCamera {
  readonly tune: Required<BodyCameraOptions>
  readonly gait: CameraGait = {
    eyeHeight: 0,
    bobPhase: 0,
    bobWeight: 0,
    bobX: 0,
    bobY: 0,
    forward: 0,
    pitch: 0,
    yaw: 0,
    roll: 0,
  }
  /** Actual sight rotation for first-person arms, in radians this frame. */
  readonly look = { dx: 0, dy: 0 }
  /** Smoothed, not Boolean. Useful for mixing posture-specific audio. */
  posture = 0
  exertion = 0
  distance = 0
  speed = 0
  private clock = 0
  private stride = 0
  private phase = 0
  private floor = 0
  private grade = 0
  private lean = 0
  private headSpeed = 0
  private yawDebt = 0
  private pitchDebt = 0
  private respiration = 0
  private air = 1
  private pulse = 0
  private readonly heel = new Spring(0, 47, 0.41)
  private readonly tilt = new Spring(0, 17, 0.9)

  constructor(
    readonly controller: FirstPersonController,
    readonly rig: CameraRig,
    o: BodyCameraOptions = {},
  ) {
    this.tune = {
      lookResponse: o.lookResponse ?? 65,
      startResponse: o.startResponse ?? 10.4,
      // Closed-form travel includes the fractional braking interval that
      // disappears with an end-of-frame velocity sample.
      brakeResponse: o.brakeResponse ?? 13.55,
      postureResponse: o.postureResponse ?? 10,
      sway: o.sway ?? 1,
      seed: o.seed ?? 37,
    }
    this.reset()
  }

  /** Forget pending input on focus loss. The pose stays frozen while the
   * overlay is open. Resuming never plays buffered mouse travel. */
  stop(): void {
    const s = this.controller.state
    this.yawDebt = this.pitchDebt = this.look.dx = this.look.dy = 0
    s.vx = s.vz = 0
    s.moving = s.sprint = s.step = false
  }

  reset(): void {
    const { state: s, tune } = this.controller
    this.stop()
    this.rig.reset()
    this.clock = this.distance = this.stride = this.lean = this.grade = 0
    this.headSpeed = this.speed = this.exertion = this.respiration = this.pulse = 0
    this.floor = s.y
    this.phase = 0.45
    this.air = 1
    this.posture = s.crouch ? 1 : 0
    this.heel.reset(0)
    this.tilt.reset(0)
    s.eyeHeight = s.crouch ? tune.crouchEye : tune.eye
    s.bob = 0
    s.pace = this.phase * PI
    this.rig.state.footsteps = 0
    this.gait.eyeHeight = s.eyeHeight
    this.sample()
  }

  update(dt: number, input: MoveInput, signals?: BodyCameraSignals): void {
    if (!(dt > 0 && Number.isFinite(dt))) return
    this.advance(dt, input, signals)
    this.pose(dt)
  }

  advance(dt: number, input: MoveInput, signals?: BodyCameraSignals): void {
    const seconds = duration(dt)
    if (!seconds) return
    const { state: s, tune: t } = this.controller
    const a = this.tune
    // The world can move between calls. Settle overlap before measuring
    // this frame's walk so even a simultaneous strafe stays purely lateral.
    this.controller.world.resolveCircle(s, t.radius, s.y + 0.12, s.y + s.eyeHeight + 0.14, t.mask)
    const yaw = s.yaw,
      pitch = s.pitch
    this.yawDebt += finite(input.lookDx)
    const limit = clamp(s.pitch - this.pitchDebt - finite(input.lookDy), t.minPitch, t.maxPitch)
    this.pitchDebt = s.pitch - limit
    s.crouch = input.crouch
    const length = Math.hypot(input.forward, input.right)
    const scale = 1 / Math.max(1, length)
    s.sprint = !!input.sprint && !s.crouch && !input.zoom && length > 0.05
    const pace = input.zoom ? t.zoomSpeed : s.sprint ? t.sprintSpeed : t.walkSpeed
    const response = Math.max(0.001, length > 0.001 ? a.startResponse : a.brakeResponse)
    s.step = false
    // Bound the distance of each contact test. Continuous exponential
    // integration keeps the stopping distance stable even at 24 Hz.
    const count = Math.ceil(seconds * 180 - 1e-9) || 1
    const h = seconds / count
    const kh = Math.max(0.001, a.lookResponse) * h
    const catchUp = -Math.expm1(-kh)
    // A held stick / key is a continuous pan, not a sequence of flicks.
    // Integrate its velocity with one quarter direct and the rest through
    // the same filter as the mouse. The full travel is conserved on release.
    const panBlend = 1 - (0.75 * catchUp) / kh
    const panX = finite(signals?.pan?.dx ?? 0) / count
    const panY = finite(signals?.pan?.dy ?? 0) / count
    const blend = -Math.expm1(-response * h)
    const stress = clamp(signals?.stress ?? 0)
    for (let n = 0; n < count; n++) {
      const pitchTarget = s.pitch - this.pitchDebt
      const tilt = panY ? pitchTarget - clamp(pitchTarget - panY, t.minPitch, t.maxPitch) : 0
      const dx = this.yawDebt * catchUp + panX * panBlend
      const dy = this.pitchDebt * catchUp + tilt * panBlend
      s.yaw -= dx
      s.pitch -= dy
      this.yawDebt += panX - dx
      this.pitchDebt += tilt - dy
      this.posture = damp(this.posture, s.crouch ? 1 : 0, a.postureResponse, h)
      const lower = smooth(this.posture)
      s.eyeHeight = t.eye + lower * (t.crouchEye - t.eye)
      const drive = (pace + this.posture * (t.crouchSpeed - pace)) * scale
      const cos = Math.cos(s.yaw),
        sin = Math.sin(s.yaw)
      const wantX = drive * (input.right * cos - input.forward * sin)
      const wantZ = -drive * (input.forward * cos + input.right * sin)
      const x = s.x,
        z = s.z,
        y = s.y
      const dvx = (wantX - s.vx) * blend,
        dvz = (wantZ - s.vz) * blend
      const travelX = h * wantX - dvx / response
      const travelZ = h * wantZ - dvz / response
      this.controller.world.move(s, travelX, travelZ, t.radius, s.eyeHeight + 0.14, t.mask)
      const stepX = s.x - x,
        stepZ = s.z - z
      const hitX = Math.abs(stepX - travelX) > 1e-8
      const hitZ = Math.abs(stepZ - travelZ) > 1e-8
      // Project requested travel onto the resolved tangent. A moving door
      // may push an idle actor clear by much more than a single frame's
      // travel. That correction changes position only, never gait or speed.
      const length2 = stepX * stepX + stepZ * stepZ
      const fraction =
        hitX || hitZ ? (length2 > 1e-16 ? clamp((stepX * travelX + stepZ * travelZ) / length2) : 0) : 1
      const vx = (stepX * fraction) / h,
        vz = (stepZ * fraction) / h
      s.vx = hitX ? vx : s.vx + dvx
      s.vz = hitZ ? vz : s.vz + dvz
      this.integrate(
        h,
        -dx / h,
        -vx * sin - vz * cos,
        vx * cos - vz * sin,
        (s.y - y) / h,
        stress,
        !!signals?.holdBreath,
      )
    }
    this.look.dx = yaw - s.yaw
    this.look.dy = pitch - s.pitch
    s.moving = Math.hypot(s.vx, s.vz) > 0.03
    s.fov = damp(s.fov, input.zoom ? t.zoomFov : s.sprint && s.moving ? t.sprintFov : t.fov, 10, seconds)
    this.sample()
  }

  private integrate(
    h: number,
    turn: number,
    longitudinal: number,
    across: number,
    rise: number,
    stress: number,
    hold: boolean,
  ): void {
    const s = this.controller.state
    this.clock += h
    const v = Math.hypot(longitudinal, across)
    this.distance += v * h
    this.speed = damp(this.speed, v, 14, h)
    this.floor = damp(this.floor, s.y, 24, h)
    this.grade = damp(this.grade, clamp(rise, -0.58, 0.58), 6.5, h)
    this.headSpeed = damp(this.headSpeed, longitudinal, 8.4, h)
    this.tilt.target = clamp((this.headSpeed - longitudinal) * 0.015, -0.026, 0.026)
    this.tilt.update(h)
    // Saturate the total bank, so a fast flick while strafing cannot
    // rotate the horizon beyond the same limits as a regular turn.
    const bank = clamp(turn * 0.0059 - across * 0.00874, -0.028, 0.028)
    this.lean = damp(this.lean, bank, 9.5, h)
    const load = clamp(v * 0.264 + Math.max(0, this.grade) + stress * 0.57)
    this.exertion = damp(this.exertion, load, load > this.exertion ? 0.49 : 0.15, h)
    this.air = damp(this.air, hold ? 0.025 : 1, hold ? 9 : 4, h)
    this.pulse = damp(this.pulse, stress, 3, h)
    this.respiration += (1.36 + 1.12 * this.exertion + 1.58 * this.pulse) * h
    // Fit a footfall interval through the walk, hurry and crouch paces.
    // Vary *length* once per contact; jittering it per frame causes drift.
    const reach = 0.732 + clamp(v - 1.48, -1.48, 1.85) * 0.168
    const irregularity = 1 + 0.055 * noise1(this.tune.seed + this.stride * 2.73)
    const step = reach * (1 - this.posture * 0.14) * irregularity
    this.phase += (v * h) / step
    if (this.phase >= 1) {
      this.phase -= 1
      this.stride++
      s.step = true
      this.rig.state.footsteps++
      this.heel.kick(-0.00206 * (1 + 0.18 * noise1(this.stride * 4.21)))
      this.rig.onFootstep?.(this.stride % 2 ? 'left' : 'right', v)
    }
    this.heel.update(h)
  }

  private sample(): void {
    const g = this.gait,
      s = this.controller.state
    const phase = PI * (this.stride + this.phase)
    const v = this.speed
    const seconds = this.clock
    const texture = 1 + 0.078 * noise1(0.54 * phase + this.tune.seed)
    const strength = Math.min(1, v / 0.626) * (0.5 + 0.337 * Math.min(4, v))
    const weight = strength * (1 - 0.46 * this.posture) * texture * this.tune.sway
    const phaseAir = this.respiration + 0.143 * Math.sin(0.87 * seconds)
    const breath =
      this.air *
      (1 + 0.32 * this.exertion + this.pulse * 1.12) *
      (Math.sin(phaseAir) + 0.24 * Math.sin(2 * phaseAir - 0.32 * Math.sin(seconds * 0.53)))
    const swing = Math.sin(phase + 0.23)
    const load = Math.cos(phase * 2 - 0.48)
    const foot = this.heel.value
    g.eyeHeight = s.eyeHeight + this.floor - s.y
    g.bobPhase = s.pace = phase
    g.bobWeight = s.bob = weight
    g.bobX = weight * (0.02297 * swing + 0.00215 * Math.sin(3 * phase + 0.26))
    g.bobY = weight * (-0.021 * load + foot + 0.0022 * swing) + 0.00507 * breath
    g.forward = 0.046 * this.posture
    g.yaw =
      weight * (0.00571 * Math.sin(phase - 0.587) + 0.00169 * Math.sin(phase * 2)) +
      0.00256 * noise1(seconds * 1.074) * Math.min(1, seconds * 3)
    g.pitch =
      this.tilt.value +
      0.044 * this.grade +
      0.00158 * breath +
      0.00031 * Math.sin(seconds * 8.53) +
      weight * (0.00429 * Math.sin(2 * phase - 0.18) + foot + 0.0015 * swing)
    g.roll =
      this.lean +
      weight * (0.01177 * Math.sin(phase - 0.23) + 0.00231 * load) +
      0.00218 * noise1(seconds * 0.928) * Math.min(1, seconds * 3)
  }

  /** Apply gameplay impulses and focus after computing the gait. Apply any
   * scripted sequence after this method and use the final camera for picks. */
  pose(dt: number, elapsed = this.clock): void {
    const { state: s, world, tune } = this.controller
    const camera = this.rig.camera
    this.rig.update(duration(dt), s, elapsed, this.gait)
    if (world.resolveCircle(camera.position, tune.radius, s.y + 0.12, s.y + s.eyeHeight + 0.14, tune.mask)) {
      camera.updateMatrixWorld()
    }
  }
}
