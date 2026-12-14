/**
 * SequencePlayer — choreographed camera timeline (Source `point_viewcontrol` + `logic_choreographed_scene`).
 *
 * Keys carry position + (lookAt | euler) + fov + roll, interpolated with Catmull-Rom (or linear) splines and
 * per-segment easing. Timed events fire Entity I/O, SFX, captions, camera punches or callbacks.
 *
 * Blending: call `update(dt)` AFTER your normal player-camera update. The player pose currently on the camera
 * is read every frame and the sequence pose is blended over it with weight `blendIn × blendOut`, so entering and
 * leaving a sequence is seamless and player control resumes without a snap.
 */
import * as THREE from 'three/webgpu'
import type { EntityBus } from '../scene/EntityBus'
import type { Vec3Like } from '../world/SpatialWorld'

const DEG = Math.PI / 180

export type EaseName = 'linear' | 'in' | 'out' | 'inOut' | 'smooth' | 'hold'
type V3 = Vec3Like | readonly [number, number, number]

export interface SequenceKey {
  time: number
  pos: V3
  /** Look-at point (interpolated as a spline too). */
  lookAt?: V3
  /** Alternative to lookAt: [pitch, yaw, roll] in degrees. */
  euler?: readonly [number, number, number]
  /** Degrees. */
  fov?: number
  /** Extra roll in degrees (with lookAt). */
  roll?: number
  /** Easing for the segment starting at this key (default 'linear'). */
  ease?: EaseName
}

export type SequenceEvent =
  | { time: number; type: 'fire'; target: string; action: string; arg?: unknown }
  | { time: number; type: 'output'; source: string; output: string; arg?: unknown }
  | { time: number; type: 'sfx'; sound: string; at?: V3; gain?: number }
  | { time: number; type: 'caption'; text: string; duration?: number }
  | { time: number; type: 'punch'; pitch?: number; yaw?: number; roll?: number; fov?: number; trauma?: number }
  | { time: number; type: 'call'; fn: () => void }

export interface SequenceDef {
  id?: string
  keys: readonly SequenceKey[]
  events?: readonly SequenceEvent[]
  /** Seconds to blend from the player camera (default 0.6). */
  blendIn?: number
  /** Seconds to blend back to the player camera (default 0.6). */
  blendOut?: number
  interpolation?: 'catmull' | 'linear'
  /** Restart at the end instead of blending out. */
  loop?: boolean
  /** Playback rate (default 1). */
  speed?: number
}

export interface PunchTarget {
  punch(pitch: number, yaw?: number, roll?: number, fov?: number): void
  addTrauma?(amount: number): void
}

export interface SequencePlayerOptions {
  bus?: EntityBus
  rig?: PunchTarget
  onSfx?: (sound: string, at: Vec3Like | undefined, gain: number) => void
  onCaption?: (text: string, duration: number) => void
  onEvent?: (e: SequenceEvent) => void
}

type Phase = 'idle' | 'playing' | 'blendout'

interface Prepared {
  def: SequenceDef
  times: Float64Array
  pos: THREE.Vector3[]
  look: (THREE.Vector3 | null)[]
  euler: (THREE.Vector3 | null)[]
  fov: Float64Array
  roll: Float64Array
  ease: EaseName[]
  events: SequenceEvent[]
  duration: number
}

const _p = new THREE.Vector3()
const _l = new THREE.Vector3()
const _e = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _qr = new THREE.Quaternion()
const _qPlayer = new THREE.Quaternion()
const _pPlayer = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _z = new THREE.Vector3(0, 0, 1)
const _euler = new THREE.Euler(0, 0, 0, 'YXZ')

function toV(v: V3): THREE.Vector3 {
  return Array.isArray(v) ? new THREE.Vector3(v[0], v[1], v[2]) : new THREE.Vector3((v as Vec3Like).x, (v as Vec3Like).y, (v as Vec3Like).z)
}

export function applyEase(name: EaseName, t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t
  switch (name) {
    case 'in':
      return x * x * x
    case 'out':
      return 1 - (1 - x) ** 3
    case 'inOut':
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2
    case 'smooth':
      return x * x * (3 - 2 * x)
    case 'hold':
      return 0
    default:
      return x
  }
}

/** Uniform Catmull-Rom between p1 and p2. */
export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
}

function splineV(arr: (THREE.Vector3 | null)[], i: number, u: number, catmull: boolean, out: THREE.Vector3): boolean {
  const n = arr.length
  const a = arr[i]
  const b = arr[Math.min(n - 1, i + 1)] ?? a
  if (!a || !b) return false
  if (!catmull) {
    out.lerpVectors(a, b, u)
    return true
  }
  const p0 = arr[Math.max(0, i - 1)] ?? a
  const p3 = arr[Math.min(n - 1, i + 2)] ?? b
  out.set(
    catmullRom(p0.x, a.x, b.x, p3.x, u),
    catmullRom(p0.y, a.y, b.y, p3.y, u),
    catmullRom(p0.z, a.z, b.z, p3.z, u),
  )
  return true
}

export class SequencePlayer {
  readonly camera: THREE.PerspectiveCamera
  bus: EntityBus | null
  rig: PunchTarget | null
  onSfx: SequencePlayerOptions['onSfx']
  onCaption: SequencePlayerOptions['onCaption']
  onEvent: SequencePlayerOptions['onEvent']
  onComplete: ((id: string | undefined) => void) | null = null

  /** Playhead (seconds into the track). */
  time = 0
  /** Current blend weight of the sequence over the player camera (0..1). */
  weight = 0
  private phase: Phase = 'idle'
  private paused = false
  private seq: Prepared | null = null
  private blendT = 0
  private outT = 0
  private nextEvent = 0
  private playerFov = 70
  private writtenFov = NaN

  constructor(camera: THREE.PerspectiveCamera, o: SequencePlayerOptions = {}) {
    this.camera = camera
    this.bus = o.bus ?? null
    this.rig = o.rig ?? null
    this.onSfx = o.onSfx
    this.onCaption = o.onCaption
    this.onEvent = o.onEvent
  }

  get isPlaying(): boolean {
    return this.phase !== 'idle'
  }

  get isPaused(): boolean {
    return this.paused
  }

  get duration(): number {
    return this.seq?.duration ?? 0
  }

  get id(): string | undefined {
    return this.seq?.def.id
  }

  play(def: SequenceDef): void {
    if (def.keys.length === 0) throw new Error('wfe: sequence needs at least one key')
    const keys = [...def.keys].sort((a, b) => a.time - b.time)
    const n = keys.length
    const p: Prepared = {
      def,
      times: Float64Array.from(keys.map((k) => k.time)),
      pos: keys.map((k) => toV(k.pos)),
      look: keys.map((k) => (k.lookAt ? toV(k.lookAt) : null)),
      euler: keys.map((k) => (k.euler ? new THREE.Vector3(k.euler[0], k.euler[1], k.euler[2]) : null)),
      fov: new Float64Array(n),
      roll: Float64Array.from(keys.map((k) => k.roll ?? 0)),
      ease: keys.map((k) => k.ease ?? 'linear'),
      events: [...(def.events ?? [])].sort((a, b) => a.time - b.time),
      duration: keys[n - 1].time,
    }
    // Fill missing look/euler by carrying neighbours, and FOV by holding the last defined value.
    let lastFov = keys.find((k) => k.fov !== undefined)?.fov ?? this.camera.fov
    for (let i = 0; i < n; i++) {
      if (keys[i].fov !== undefined) lastFov = keys[i].fov as number
      p.fov[i] = lastFov
    }
    fillGaps(p.look)
    fillGaps(p.euler)
    this.seq = p
    this.time = 0
    this.weight = 0
    this.blendT = 0
    this.outT = 0
    this.nextEvent = 0
    this.paused = false
    this.phase = 'playing'
    this.playerFov = this.camera.fov
    this.writtenFov = NaN
    this.fireEvents(0)
  }

  pause(): void {
    if (this.phase !== 'idle') this.paused = true
  }

  resume(): void {
    this.paused = false
  }

  /** Immediate halt; camera control returns to the player on the next frame. Does not call onComplete. */
  stop(): void {
    this.phase = 'idle'
    this.seq = null
    this.weight = 0
    this.paused = false
  }

  /**
   * Skip to the end: remaining game-state events (`fire`, `output`, `call`) still run so logic stays consistent;
   * SFX/captions/punches are dropped. Keep the playhead on the visible frame
   * so the camera and all time-synchronised props blend out from that frame.
   */
  skip(): void {
    const s = this.seq
    if (!s || this.phase !== 'playing') return
    for (let i = this.nextEvent; i < s.events.length; i++) {
      const e = s.events[i]
      if (e.type === 'fire' || e.type === 'output' || e.type === 'call') this.dispatch(e)
      if (this.seq !== s) return
    }
    this.nextEvent = s.events.length
    this.paused = false
    this.phase = 'blendout'
    this.outT = 0
  }

  /** Sample the track pose at `t` into `pos`/`quat`; returns FOV. Zero allocations. */
  sample(t: number, pos: THREE.Vector3, quat: THREE.Quaternion): number {
    const s = this.seq
    if (!s) return this.camera.fov
    const n = s.times.length
    let i = 0
    while (i < n - 2 && t >= s.times[i + 1]) i++
    const t0 = s.times[i]
    const t1 = s.times[Math.min(n - 1, i + 1)]
    const span = t1 - t0
    const u = n === 1 || span <= 1e-6 ? (t >= t1 ? 1 : 0) : applyEase(s.ease[i], (t - t0) / span)
    const catmull = (s.def.interpolation ?? 'catmull') === 'catmull'
    splineV(s.pos, i, u, catmull, pos)
    if (splineV(s.look, i, u, catmull, _l)) {
      _m.lookAt(pos, _l, _up)
      quat.setFromRotationMatrix(_m)
      const roll = s.roll[i] + (s.roll[Math.min(n - 1, i + 1)] - s.roll[i]) * u
      if (roll) quat.multiply(_qr.setFromAxisAngle(_z, roll * DEG))
    } else if (splineV(s.euler, i, u, false, _e)) {
      // Shortest-arc yaw already handled by authoring; interpolate degrees linearly with easing.
      _euler.set(_e.x * DEG, _e.y * DEG, _e.z * DEG, 'YXZ')
      quat.setFromEuler(_euler)
    } else {
      quat.copy(this.camera.quaternion)
    }
    return s.fov[i] + (s.fov[Math.min(n - 1, i + 1)] - s.fov[i]) * u
  }

  /** Returns true while the sequence controls (or partially controls) the camera. */
  update(dt: number): boolean {
    const s = this.seq
    if (!s || this.phase === 'idle') return false
    const step = this.paused ? 0 : Math.max(0, dt) * (s.def.speed ?? 1)
    const blendIn = s.def.blendIn ?? 0.6
    const blendOut = s.def.blendOut ?? 0.6

    if (this.phase === 'playing') {
      this.time += step
      this.blendT += step
      if (this.time >= s.duration) {
        this.fireEvents(s.duration)
        if (s.def.loop && s.duration > 0) {
          this.time %= s.duration
          this.nextEvent = 0
          this.fireEvents(this.time)
        } else {
          this.time = s.duration
          this.phase = 'blendout'
          this.outT = 0
        }
      } else this.fireEvents(this.time)
    } else {
      this.outT += step
    }

    const wIn = blendIn > 0 ? smooth(this.blendT / blendIn) : 1
    const wOut = this.phase === 'blendout' ? (blendOut > 0 ? 1 - smooth(this.outT / blendOut) : 0) : 1
    this.weight = wIn * wOut

    // Player pose = whatever the game wrote to the camera this frame.
    const cam = this.camera
    _pPlayer.copy(cam.position)
    _qPlayer.copy(cam.quaternion)
    // Adopt the player's FOV whenever the game rewrote it since our last write.
    if (!(Math.abs(cam.fov - this.writtenFov) <= 1e-3)) this.playerFov = cam.fov
    const fov = this.sample(this.time, _p, _q)
    cam.position.lerpVectors(_pPlayer, _p, this.weight)
    cam.quaternion.slerpQuaternions(_qPlayer, _q, this.weight)
    const f = this.playerFov + (fov - this.playerFov) * this.weight
    if (Math.abs(cam.fov - f) > 1e-3) {
      cam.fov = f
      cam.updateProjectionMatrix()
    }
    this.writtenFov = cam.fov
    cam.updateMatrixWorld()

    if (this.phase === 'blendout' && this.outT >= blendOut) {
      const id = s.def.id
      this.phase = 'idle'
      this.seq = null
      this.weight = 0
      if (Math.abs(cam.fov - this.playerFov) > 1e-3) {
        cam.fov = this.playerFov
        cam.updateProjectionMatrix()
      }
      this.onComplete?.(id)
      return false
    }
    return true
  }

  /** Dispatch every not-yet-fired event with time <= t, in order. */
  private fireEvents(t: number): void {
    const s = this.seq
    if (!s) return
    const ev = s.events
    while (this.nextEvent < ev.length && ev[this.nextEvent].time <= t) {
      const e = ev[this.nextEvent++]
      this.dispatch(e)
      if (this.seq !== s) return // event stopped/replaced the sequence
    }
  }

  private dispatch(e: SequenceEvent): void {
    this.onEvent?.(e)
    switch (e.type) {
      case 'fire':
        this.bus?.input(e.target, e.action, e.arg, this.seq?.def.id ?? 'sequence')
        break
      case 'output':
        this.bus?.fire(e.source, e.output, e.arg)
        break
      case 'sfx':
        this.onSfx?.(e.sound, e.at ? toV(e.at) : undefined, e.gain ?? 1)
        break
      case 'caption':
        this.onCaption?.(e.text, e.duration ?? 3)
        break
      case 'punch':
        this.rig?.punch(e.pitch ?? 0, e.yaw ?? 0, e.roll ?? 0, e.fov ?? 0)
        if (e.trauma) this.rig?.addTrauma?.(e.trauma)
        break
      case 'call':
        e.fn()
        break
    }
  }
}

function fillGaps(arr: (THREE.Vector3 | null)[]): void {
  let last: THREE.Vector3 | null = null
  for (let i = 0; i < arr.length; i++) {
    if (arr[i]) last = arr[i]
    else if (last) arr[i] = last
  }
  let next: THREE.Vector3 | null = null
  for (let i = arr.length - 1; i >= 0; i--) {
    if (arr[i]) next = arr[i]
    else if (next) arr[i] = next
  }
}

function smooth(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t
  return x * x * (3 - 2 * x)
}
