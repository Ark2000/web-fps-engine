/**
 * Pointer-independent mechanics for travellers on a rail, detented wheels
 * and spring-loaded levers. All motion uses caller time and CSS pixels.
 */
import { clamp, damp, wrapAngle } from '../core/rng'
import type { Vec3Like } from '../world/SpatialWorld'
import type { InteractionSystem, InteractionTarget } from './InteractionSystem'

export type GripSource = 'mouse' | 'touch' | 'pad'
export type GripRelease = 'cancel' | 'hold' | 'tap' | 'drag'
export interface TrackDirection {
  axisX: number
  axisY: number
}

function positive(n: number, name: string): number {
  if (!Number.isFinite(n) || n <= 0) throw new RangeError(name + ' must be finite and positive')
  return n
}
function unitAxis({ axisX, axisY }: TrackDirection): TrackDirection {
  const n = positive(Math.hypot(axisX, axisY), 'Track direction length')
  return { axisX: axisX / n, axisY: axisY / n }
}

/**
 * Unit direction of increasing travel in screen pixels (right/down).
 * Use current camera matrices, a world point on the control, and a world
 * direction. For a rail seen end-on, choose a natural push/pull fallback.
 * A perspective derivative at the contact includes off-centre foreshortening.
 * Assumes square pixels and a camera frustum matched to the viewport.
 */
export function projectTrack(
  camera: { matrixWorldInverse: { elements: ArrayLike<number> }; isOrthographicCamera?: boolean },
  contact: Vec3Like,
  axis: Vec3Like,
  fallback: TrackDirection = { axisX: 0, axisY: 1 },
): TrackDirection {
  const m = camera.matrixWorldInverse.elements
  const { x, y, z } = axis
  let dx = m[0] * x + m[4] * y + m[8] * z
  let dy = m[1] * x + m[5] * y + m[9] * z
  const dz = m[2] * x + m[6] * y + m[10] * z
  const size = Math.hypot(dx, dy, dz)
  if (!camera.isOrthographicCamera) {
    const { x: px, y: py, z: pz } = contact
    const depth = -(m[2] * px + m[6] * py + m[10] * pz + m[14])
    if (!(depth > 1e-6)) return unitAxis(fallback)
    dx += (dz * (m[0] * px + m[4] * py + m[8] * pz + m[12])) / depth
    dy += (dz * (m[1] * px + m[5] * py + m[9] * pz + m[13])) / depth
  }
  const norm = Math.hypot(dx, dy)
  return norm > size * 0.08 ? { axisX: dx / norm, axisY: -dy / norm } : unitAxis(fallback)
}

/**
 * Scale a camera-local target along its view ray to fit an arm's reach
 * sphere. This keeps a first-person hand aligned to an off-axis contact.
 * Returns zero if the forward segment misses the sphere.
 */
export function gripReach(target: Vec3Like, shoulder: Vec3Like, radius: number): number {
  const { x, y, z } = shoulder
  const dist2 = target.x ** 2 + target.y ** 2 + target.z ** 2
  if (!(dist2 > 0 && radius > 0)) return 0
  const dot = x * target.x + y * target.y + z * target.z
  const det = dot * dot + dist2 * (radius ** 2 - x * x - y * y - z * z)
  if (det < 0) return 0
  const root = Math.sqrt(det)
  return dot - root > dist2 ? 0 : clamp((dot + root) / dist2)
}

export interface GripPose {
  x: number
  z: number
  yaw: number
  pitch: number
}
export interface GripMemoryOptions {
  /** Seconds during which a sliding handle can be grabbed again. */
  duration?: number
  /** Maximum displacement of the player in metres. */
  distance?: number
  /** Maximum turn from the releasing pose, in radians per axis. */
  angle?: number
  /** Tolerance at the hit point in metres for a surface-mounted handle. */
  margin?: number
}

/** Short recovery window for a moving grip. Never steals a fresh hover. */
export class GripMemory {
  private readonly pose: GripPose
  private readonly until: number
  private readonly distance: number
  private readonly angle: number
  private readonly margin: number

  constructor(
    readonly id: string,
    pose: GripPose,
    now: number,
    options: GripMemoryOptions = {},
  ) {
    const { x, z, yaw, pitch } = pose
    this.pose = { x, z, yaw, pitch }
    this.until = now + (options.duration ?? 0.72)
    this.distance = options.distance ?? 0.14
    this.angle = options.angle ?? 0.105
    this.margin = options.margin ?? 0.04
  }

  resolve(
    interaction: InteractionSystem,
    pose: GripPose,
    eye: Vec3Like,
    now: number,
  ): InteractionTarget | null {
    const p = this.pose
    if (
      interaction.hovered ||
      now > this.until ||
      Math.abs(wrapAngle(pose.yaw - p.yaw)) > this.angle ||
      Math.abs(pose.pitch - p.pitch) > this.angle ||
      Math.hypot(pose.x - p.x, pose.z - p.z) > this.distance
    )
      return null
    const target = interaction.get(this.id)
    if (!target || !target.use.enabled) return null
    const t = target.use
    if (Math.hypot(eye.x - t.x, eye.y - t.y, eye.z - t.z) > t.range) return null
    if (interaction.losMask && !interaction.world.lineOfSight(eye, t, interaction.losMask, this.margin))
      return null
    return target
  }
}

export interface LinearTravelOptions {
  /** End-to-end length of the moving part in metres. */
  metres: number
  /** CSS pixels needed for a full stroke, before clamping. */
  pixels: number
  /** Response rate while held or coasting, in reciprocal seconds. */
  follow?: number
  /** Response rate for a one-tap command, in reciprocal seconds. */
  assist?: number
  /** Speed in metres per second at which sound and vibration saturate. */
  loudSpeed?: number
  /** Maximum normalized coast after releasing a flick. Zero turns it off. */
  coast?: number
}
export interface TravelFeedback {
  kind: 'blocked' | 'stop' | 'slide'
  level: number
}

/**
 * One normalized linear constraint with dynamic stops. Supply the collision
 * interval on every step. Read value to drive geometry and contact anchors;
 * velocity, level and sound describe actual motion, not desired motion.
 */
export class LinearTravel {
  readonly metres: number
  readonly pixels: number
  readonly follow: number
  readonly assist: number
  readonly loudSpeed: number
  readonly coast: number
  value: number
  target: number
  held = false
  coasting = false
  velocity = 0
  speed = 0
  level = 0
  sound: TravelFeedback | null = null
  blocked = false
  private distance = 0
  private blockCooldown = 0
  private peak = 0
  private cooldown = 0
  private lastLevel = 0

  constructor(options: LinearTravelOptions, position = 0) {
    this.metres = positive(options.metres, 'metres')
    this.pixels = positive(options.pixels, 'pixels')
    this.follow = positive(options.follow ?? 11.1, 'follow')
    this.assist = positive(options.assist ?? 3.73, 'assist')
    this.loudSpeed = positive(options.loudSpeed ?? 2.6, 'loudSpeed')
    this.coast = clamp(options.coast ?? 0.047)
    if (!Number.isFinite(position) || !Number.isFinite(this.coast))
      throw new RangeError('Invalid travel limits')
    this.value = this.target = clamp(position)
  }
  toggle(): void {
    const travelling = !this.coasting && Math.abs(this.target - this.value) > 0.002
    this.target = (travelling ? this.target : this.value) > 0.49 ? 0 : 1
    this.coasting = false
  }
  grab(): void {
    this.held = true
    this.coasting = false
    this.target = this.value
    this.distance = 0
  }
  move(pixels: number): void {
    if (!this.held || !Number.isFinite(pixels)) return
    this.distance += Math.abs(pixels)
    this.target = clamp(this.target + pixels / this.pixels)
  }
  /** Cancel freezes immediately. A manual drag can coast. Low-level callers
   * may omit both arguments for click assist or an exact displacement. */
  release(cancel = false, manual = false): void {
    if (!this.held) return
    this.held = false
    if (cancel) this.target = this.value
    else if (manual) {
      const tail = clamp((this.target - this.value) * 0.43, -this.coast, this.coast)
      this.target = clamp(this.target + tail)
      this.coasting = true
    } else if (this.distance < 5) this.toggle()
  }
  step(dt: number, lo = 0, hi = 1): number {
    this.sound = null
    if (!(dt > 0 && Number.isFinite(dt))) return this.value
    const from = this.value
    // A new obstacle can be closer than a stationary edge. Never push the
    // player or accumulate hidden displacement as a side effect of proximity.
    const allowed = clamp(this.target, Math.min(lo, from), Math.max(hi, from))
    const blocked = allowed !== this.target
    this.target = allowed
    this.value = damp(from, allowed, this.held || this.coasting ? this.follow : this.assist, dt)
    if (Math.abs(this.value - allowed) < 0.0018) this.value = allowed
    if (this.value === allowed) this.coasting = false
    this.velocity = ((this.value - from) * this.metres) / dt
    const speed = Math.abs(this.velocity)
    this.speed = damp(this.speed, speed, 19, dt)
    const level = (this.level = clamp(this.speed / this.loudSpeed))
    this.peak = Math.max(level, this.peak * Math.exp(-dt * 3.2))
    this.cooldown -= dt
    this.blockCooldown -= dt
    const end = (from < 0.963 && this.value >= 0.963) || (from > 0.037 && this.value <= 0.037)
    if (end || (blocked && !this.blocked && this.blockCooldown <= 0)) {
      this.sound = { kind: blocked ? 'blocked' : 'stop', level: this.peak }
      this.cooldown = 0.246
      if (blocked) this.blockCooldown = 0.427
    } else if (
      speed > 0.012 &&
      level > 0.034 &&
      (this.cooldown <= 0 ||
        (level >= 0.94 && this.lastLevel < 0.94) ||
        (level > 0.52 && this.lastLevel < 0.28 && this.cooldown < 0.25))
    ) {
      this.sound = { kind: 'slide', level }
      this.lastLevel = level
      this.cooldown = 0.34
    }
    this.blocked =
      blocked || (this.held && this.blocked && ((allowed === lo && lo > 0) || (allowed === hi && hi < 1)))
    return this.value
  }
}

export interface RailStrokeOptions {
  source?: GripSource
  /** Pointer event timeStamp at contact, in milliseconds. */
  stamp?: number
  /** Override pixels for a full stroke, e.g. a shorter touch gesture. */
  pixels?: number
  /** CSS pixel distance to disambiguate a tap from a drag. */
  slop?: number
  /** A still press longer than this many seconds never toggles the part. */
  tapSeconds?: number
  /** Default on for mouse and touch, off for pad. */
  tapAssist?: boolean
}

/**
 * One grip, one axis, from pointerdown to pointerup. Relative samples are
 * consumed before each step and once more on finish, even if the entire
 * gesture landed between frames. The opening direction is fixed at contact.
 */
export class RailStroke {
  readonly direction: TrackDirection
  readonly source: GripSource
  private readonly stamp?: number
  private readonly slop: number
  private readonly tapSeconds: number
  private readonly tapAssist: boolean
  private readonly scale: number
  private age = 0
  private x = 0
  private y = 0
  private sum = 0
  private result?: GripRelease
  moved = false

  constructor(
    readonly axis: LinearTravel,
    direction: TrackDirection,
    options: RailStrokeOptions = {},
  ) {
    if (axis.held) throw new Error('Track is already held')
    this.source = options.source ?? 'mouse'
    this.stamp = options.stamp
    this.direction = unitAxis(direction)
    this.slop = options.slop ?? (this.source === 'touch' ? 7 : this.source === 'pad' ? 1.5 : 4)
    this.tapSeconds = options.tapSeconds ?? 0.34
    this.tapAssist = options.tapAssist ?? this.source !== 'pad'
    this.scale = axis.pixels / positive(options.pixels ?? axis.pixels, 'pixels')
    axis.grab()
  }
  move(x: number, y: number): void {
    if (this.result || !Number.isFinite(x) || !Number.isFinite(y)) return
    const { axisX, axisY } = this.direction
    this.x += x
    this.y += y
    this.queue((axisX * x + axisY * y) * this.scale)
    this.moved ||= Math.hypot(this.x, this.y) >= this.slop
  }
  /** Add real player movement along the opening axis, in metres. */
  walk(metres: number): void {
    if (this.result || !metres || !Number.isFinite(metres)) return
    this.queue((metres / this.axis.metres) * this.axis.pixels)
    if (Math.abs(this.sum) >= 2) this.moved = true
  }
  // Resolve end stops per sample. Even an overshoot and reversal within
  // one display frame must respond immediately in the opposite direction.
  private queue(pixels: number): void {
    const start = this.axis.target * this.axis.pixels
    this.sum = clamp(this.sum + pixels, -start, this.axis.pixels - start)
  }
  /** Pass false to buffer cursor motion during a lock or grip transfer. */
  advance(dt: number, transfer = true): void {
    if (this.result) return
    if (dt > 0 && Number.isFinite(dt)) this.age += dt
    if (transfer && this.moved) {
      this.axis.move(this.sum)
      this.sum = 0
    }
  }
  finish(cancel = false, stamp?: number, suppressTap = false): GripRelease {
    if (this.result) return this.result
    if (!cancel) this.advance(0)
    const elapsed =
      this.stamp !== undefined && stamp !== undefined
        ? Math.max(this.age, (stamp - this.stamp) * 0.001)
        : this.age
    const tap = this.tapAssist && !suppressTap && elapsed < this.tapSeconds
    this.result = cancel ? 'cancel' : this.moved ? 'drag' : tap ? 'tap' : 'hold'
    this.axis.release(cancel || this.result === 'hold', this.result === 'drag')
    return this.result
  }
}

export interface LeverStrokeOptions {
  /** CSS pixels from the rest stop to the latch. */
  travel: number
  /** Direction toward the latch. Default upward. */
  direction?: TrackDirection
  slop?: number
  /** Fraction of travel required on release. */
  threshold?: number
  /** Spring return rate, in reciprocal seconds. */
  spring?: number
}

/** Lever motion in absolute screen coordinates. An incomplete or rejected
 * throw springs back. The host commits an accepted latch, once, on release. */
export class LeverStroke {
  private readonly direction: TrackDirection
  private readonly travel: number
  private readonly slop: number
  private readonly threshold: number
  private readonly spring: number
  private ended = false
  moved = false
  value = 0
  constructor(
    private readonly x: number,
    private readonly y: number,
    options: LeverStrokeOptions,
  ) {
    this.travel = positive(options.travel, 'travel')
    this.direction = unitAxis(options.direction ?? { axisX: 0, axisY: -1 })
    this.slop = options.slop ?? 4
    this.threshold = clamp(options.threshold ?? 0.68)
    this.spring = positive(options.spring ?? 22, 'spring')
  }
  move(x: number, y: number): number {
    if (this.ended || !Number.isFinite(x) || !Number.isFinite(y)) return this.value
    const dx = x - this.x,
      dy = y - this.y
    this.moved ||= Math.hypot(dx, dy) >= this.slop
    if (this.moved) this.value = clamp((this.direction.axisX * dx + this.direction.axisY * dy) / this.travel)
    return this.value
  }
  release(cancel = false): boolean {
    if (this.ended) return false
    this.ended = true
    return !cancel && this.moved && this.value >= this.threshold
  }
  /** Advance only when the host has released or rejected the latch. */
  step(dt: number): number {
    if (this.ended && dt > 0) this.value *= Math.exp(-dt * this.spring)
    if (this.ended && this.value < 0.001) this.value = 0
    return this.value
  }
}

export type DetentedDialOptions = { initial: number; slop?: number } & (
  | {
      /** Step mode. One detent per signed swipe on the given axis. */
      detentPixels: number
      direction?: TrackDirection
      /** Fraction past midpoint needed to change detents, default 0.09. */
      hysteresis?: number
    }
  | {
      /** Rim mode. Absolute CSS coordinates, clockwise positive. */
      cx: number
      cy: number
      radius: number
      /** Signed change in units per radian of twist. */
      unitsPerRadian: number
      /** Signed change in units per CSS pixel near the spindle. */
      finePerPixel?: number
      min: number
      max: number
    }
)

/**
 * Detented wheel or continuous rotary control. A step wheel resists jitter
 * about a boundary. A continuous dial unwraps angular increments and ignores
 * chords crossing the spindle. Start near its centre for fine adjustment.
 */
export class DetentedDial {
  readonly initial: number
  readonly rim: boolean
  private readonly direction: TrackDirection
  private readonly slop: number
  private u = 0
  private v = 0
  private detent = 0
  moved = false
  value: number
  constructor(
    private readonly x: number,
    private readonly y: number,
    private readonly options: DetentedDialOptions,
  ) {
    this.slop = options.slop ?? 4
    this.direction = unitAxis(('direction' in options && options.direction) || { axisX: 0, axisY: 1 })
    if ('detentPixels' in options) {
      positive(options.detentPixels, 'detentPixels')
      this.initial = options.initial
      this.rim = false
    } else {
      positive(options.radius, 'radius')
      positive(options.max - options.min, 'dial range')
      this.initial = clamp(options.initial, options.min, options.max)
      this.u = x - options.cx
      this.v = y - options.cy
      this.rim = Math.hypot(this.u, this.v) > options.radius * 0.32
    }
    this.value = this.initial
  }
  move(x: number, y: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return this.value
    const dx = x - this.x,
      dy = y - this.y
    this.moved ||= Math.hypot(dx, dy) >= this.slop
    if (!this.moved) return this.value
    const o = this.options
    if ('detentPixels' in o) {
      const d = (dx * this.direction.axisX + dy * this.direction.axisY) / o.detentPixels
      if (Math.abs(d - this.detent) >= 0.5 + clamp(o.hysteresis ?? 0.09, 0, 0.49)) {
        this.detent = Math.round(d)
        this.value = this.initial + this.detent
      }
      return this.value
    }
    const u = x - o.cx,
      v = y - o.cy
    const du = u - this.u,
      dv = v - this.v
    if (!du && !dv) return this.value
    let delta = (du - dv) * (o.finePerPixel ?? o.unitsPerRadian / o.radius)
    if (this.rim) {
      const t = clamp(-(this.u * du + this.v * dv) / (du * du + dv * dv))
      const near = Math.hypot(this.u + t * du, this.v + t * dv) < o.radius * 0.18
      delta = near ? 0 : Math.atan2(this.u * v - this.v * u, this.u * u + this.v * v) * o.unitsPerRadian
    }
    this.u = u
    this.v = v
    this.value = clamp(this.value + delta, o.min, o.max)
    return this.value
  }
}
