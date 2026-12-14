/**
 * LightRig — WFE managed dynamic lights with rhythmic `LightStyle` modulation, linked emissive surfaces,
 * and a distance-sorted active-light budget. `FlashlightRig` provides a toggleable, inertially damped torch.
 *
 * Budget strategy: at most `maxActiveLights` lights are ever `visible`. A light entering the budget only becomes
 * visible once a leaving light has faded out and been hidden, so the visible light *count* stays constant in
 * steady state — the renderer keeps one compiled lighting program instead of recompiling when lights swap.
 */
import * as THREE from 'three/webgpu'
import { installReflector, type ReflectorOptions } from './Reflector'
import type { Vec3Like } from '../world/SpatialWorld'
import { LightStyle, type LightStylePreset } from './LightStyle'

type Dynamic = THREE.PointLight | THREE.SpotLight
interface EmissiveLike {
  emissiveIntensity: number
}
export type EmissiveTarget = THREE.Object3D | THREE.Material | EmissiveLike

export interface RigLightOptions {
  light: Dynamic
  id?: string
  style?: LightStyle | LightStylePreset | string
  /** Base intensity (default: the light's current intensity). */
  intensity?: number
  /** Meshes/materials whose `emissiveIntensity` follows the style and on/off state. */
  emissive?: EmissiveTarget | readonly EmissiveTarget[]
  /** Base emissive intensity (default: each material's current value). */
  emissiveIntensity?: number
  on?: boolean
  /** Always inside the budget (e.g. key story lights). */
  alwaysActive?: boolean
  /** Higher priority wins budget slots before distance (default 0). */
  priority?: number
  /** Distance multiplier for budget ranking (big lights rank closer; default 1). */
  rangeBias?: number
}

export interface RigLight {
  readonly id: string
  readonly light: Dynamic
  style: LightStyle
  baseIntensity: number
  on: boolean
  alwaysActive: boolean
  priority: number
  rangeBias: number
  /** 0..1 smooth on/off. */
  power: number
  /** 0..1 smooth budget fade. */
  fade: number
  /** Inside the distance budget this frame. */
  desired: boolean
  /** Last sampled style brightness. */
  level: number
  distSq: number
  emissive: { mat: EmissiveLike; base: number }[]
}

export interface LightRigOptions {
  maxActiveLights?: number
  /** Budget fade rate (1/s, default 5). */
  fadeSpeed?: number
  /** On/off fade rate (1/s, default 18 — snappy, like a switch). */
  powerSpeed?: number
  /** Hysteresis: lights already in the budget rank this much closer (default 0.8 = 20% bias). */
  hysteresis?: number
  /** Lights farther than this never enter the budget (default Infinity). */
  cullDistance?: number
}

let rigSeq = 0

function collectEmissive(t: EmissiveTarget, out: EmissiveLike[]): void {
  const anyT = t as { isObject3D?: boolean; isMaterial?: boolean }
  if (anyT.isObject3D) {
    ;(t as THREE.Object3D).traverse((o) => {
      const m = (o as THREE.Mesh).material
      if (!m) return
      const list = Array.isArray(m) ? m : [m]
      for (const mm of list) if ('emissiveIntensity' in mm) out.push(mm as unknown as EmissiveLike)
    })
  } else if ('emissiveIntensity' in (t as object)) out.push(t as EmissiveLike)
}

function rankCompare(a: RigLight, b: RigLight): number {
  if (a.alwaysActive !== b.alwaysActive) return a.alwaysActive ? -1 : 1
  if (a.priority !== b.priority) return b.priority - a.priority
  return a.distSq - b.distSq
}

export class LightRig {
  readonly lights: RigLight[] = []
  maxActiveLights: number
  fadeSpeed: number
  powerSpeed: number
  hysteresis: number
  cullDistance: number
  /** Visible light count after the last update. */
  visibleCount = 0
  private readonly ranked: RigLight[] = []
  private readonly byId = new Map<string, RigLight>()

  constructor(o: LightRigOptions = {}) {
    this.maxActiveLights = o.maxActiveLights ?? 8
    this.fadeSpeed = o.fadeSpeed ?? 5
    this.powerSpeed = o.powerSpeed ?? 18
    this.hysteresis = o.hysteresis ?? 0.8
    this.cullDistance = o.cullDistance ?? Infinity
  }

  add(o: RigLightOptions): RigLight {
    const style =
      o.style instanceof LightStyle ? o.style : new LightStyle(o.style ?? 'normal')
    const mats: EmissiveLike[] = []
    if (o.emissive) {
      const list = Array.isArray(o.emissive) ? o.emissive : [o.emissive]
      for (const t of list as EmissiveTarget[]) collectEmissive(t, mats)
    }
    const on = o.on ?? true
    const rl: RigLight = {
      id: o.id ?? `light_${++rigSeq}`,
      light: o.light,
      style,
      baseIntensity: o.intensity ?? o.light.intensity,
      on,
      alwaysActive: !!o.alwaysActive,
      priority: o.priority ?? 0,
      rangeBias: o.rangeBias ?? 1,
      power: on ? 1 : 0,
      fade: 0,
      desired: false,
      level: 1,
      distSq: 0,
      emissive: mats.map((mat) => ({ mat, base: o.emissiveIntensity ?? mat.emissiveIntensity })),
    }
    o.light.visible = false
    o.light.intensity = 0
    this.lights.push(rl)
    this.ranked.push(rl)
    this.byId.set(rl.id, rl)
    return rl
  }

  get(id: string): RigLight | undefined {
    return this.byId.get(id)
  }

  remove(rl: RigLight | string): void {
    const l = typeof rl === 'string' ? this.byId.get(rl) : rl
    if (!l) return
    this.byId.delete(l.id)
    const i = this.lights.indexOf(l)
    if (i >= 0) this.lights.splice(i, 1)
    const j = this.ranked.indexOf(l)
    if (j >= 0) this.ranked.splice(j, 1)
  }

  setOn(rl: RigLight | string, on: boolean): void {
    const l = typeof rl === 'string' ? this.byId.get(rl) : rl
    if (l) l.on = on
  }

  toggle(rl: RigLight | string): void {
    const l = typeof rl === 'string' ? this.byId.get(rl) : rl
    if (l) l.on = !l.on
  }

  setStyle(rl: RigLight | string, style: LightStylePreset | string): void {
    const l = typeof rl === 'string' ? this.byId.get(rl) : rl
    if (l) l.style.set(style)
  }

  /** Per frame: rank by distance from `viewer`, fade budget, sample styles, drive lights & emissives. */
  update(dt: number, elapsed: number, viewer: Vec3Like): void {
    const list = this.lights
    const n = list.length
    const hyst = this.hysteresis
    const cull2 = this.cullDistance * this.cullDistance
    for (let i = 0; i < n; i++) {
      const l = list[i]
      const p = l.light.position
      // World position: lights are usually parented to static fixtures; use matrixWorld when available.
      const e = l.light.matrixWorld.elements
      const hasWorld = l.light.parent !== null
      const x = hasWorld ? e[12] : p.x
      const y = hasWorld ? e[13] : p.y
      const z = hasWorld ? e[14] : p.z
      const dx = x - viewer.x
      const dy = y - viewer.y
      const dz = z - viewer.z
      let d2 = (dx * dx + dy * dy + dz * dz) / (l.rangeBias * l.rangeBias)
      if (l.desired) d2 *= hyst
      l.distSq = l.on && d2 <= cull2 ? d2 : Infinity
    }
    this.ranked.sort(rankCompare)

    let visible = 0
    for (let i = 0; i < n; i++) {
      const l = this.ranked[i]
      l.desired = i < this.maxActiveLights && l.distSq !== Infinity
      if (l.light.visible) visible++
    }

    const kf = Math.min(1, this.fadeSpeed * dt)
    const kp = Math.min(1, this.powerSpeed * dt)
    for (let i = 0; i < n; i++) {
      const l = this.ranked[i]
      l.power += ((l.on ? 1 : 0) - l.power) * kp
      if (Math.abs(l.power - (l.on ? 1 : 0)) < 1e-3) l.power = l.on ? 1 : 0
      l.level = l.style.sample(elapsed)

      if (l.desired && !l.light.visible && visible < this.maxActiveLights) {
        l.light.visible = true
        l.fade = 0
        visible++
      }
      if (l.light.visible) {
        l.fade += ((l.desired ? 1 : 0) - l.fade) * kf
        if (l.desired && l.fade > 0.999) l.fade = 1
        if (!l.desired && l.fade < 0.01) {
          l.fade = 0
          l.light.visible = false
          visible--
        }
      }
      l.light.intensity = l.light.visible ? l.baseIntensity * l.level * l.power * l.fade : 0
      // Emissive surfaces follow style & power but NOT the distance budget (far fixtures still glow).
      const glow = l.level * l.power
      for (let k = 0; k < l.emissive.length; k++) {
        const em = l.emissive[k]
        em.mat.emissiveIntensity = em.base * glow
      }
    }
    this.visibleCount = visible
  }

  dispose(): void {
    for (const l of this.lights) l.light.dispose()
    this.lights.length = 0
    this.ranked.length = 0
    this.byId.clear()
  }
}

// ================================================================================================ Flashlight

export interface FlashlightOptions {
  camera: THREE.Camera
  color?: THREE.ColorRepresentation
  intensity?: number
  distance?: number
  /** Cone half-angle in degrees (default 26). */
  angle?: number
  penumbra?: number
  decay?: number
  castShadow?: boolean
  /** Near plane shared by the cookie and shadow projection, in world units.
   * Must be finite, positive and below the projected range. Defaults to 0.1
   * with shadows, otherwise keeps Three's native cookie-only projection. */
  shadowNear?: number
  /** Signed, finite depth bias. Default -0.0005 with shadows, otherwise 0. */
  shadowBias?: number
  /** Finite non-negative offset along the surface normal, in world units. Default 0. */
  shadowNormalBias?: number
  /** Generate and assign a soft procedural cookie (`SpotLight.map`; shadows required on WebGL2). */
  cookie?: boolean
  /** Optional finite-throw reflector. Replaces the legacy cookie, defaults decay to 0. */
  reflector?: ReflectorOptions
  /** Optional angular lag limit in radians, in [0, pi]. Applied before sway. */
  maxLagAngle?: number
  /** Aim lag stiffness (1/s, default 14; lower = lazier). */
  lag?: number
  /** Hand sway amount (default 1). */
  sway?: number
  /** Offset from the eye in camera space (default right/down of the eye). */
  offset?: Vec3Like
  on?: boolean
  /** Battery 0..1 (default 1). Below `lowBatteryAt`, the beam dims and flickers. */
  battery?: number
  lowBatteryAt?: number
  /** Battery drain per second while on (default 0 = infinite). */
  drain?: number
  onToggle?: (on: boolean) => void
}

const _q = new THREE.Quaternion()
const _qTarget = new THREE.Quaternion()
const _off = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _camPos = new THREE.Vector3()

/** Radial falloff + hot core + faint reflector ring (RGBA8). Pure, deterministic. */
export function createFlashlightCookie(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5
      const v = (y + 0.5) / size - 0.5
      const r = Math.hypot(u, v) * 2
      const falloff = Math.max(0, 1 - r * r) ** 1.2
      const core = Math.exp(-r * r * 18) * 0.45
      const ring = Math.exp(-((r - 0.62) ** 2) * 220) * 0.18
      const rim = Math.exp(-((r - 0.86) ** 2) * 500) * 0.08
      const val = Math.min(1, falloff * 0.7 + core + ring + rim) * (r < 1 ? 1 : 0)
      const i = (y * size + x) * 4
      const c = Math.round(val * 255)
      data[i] = c
      data[i + 1] = c
      data[i + 2] = Math.round(c * 0.96)
      data[i + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

export class FlashlightRig {
  readonly spot: THREE.SpotLight
  readonly object = new THREE.Group()
  readonly camera: THREE.Camera
  readonly cookie: THREE.DataTexture | null
  intensity: number
  lag: number
  sway: number
  battery: number
  lowBatteryAt: number
  drain: number
  /** Force the low-battery flicker regardless of charge (horror beats). */
  forceFlicker = false
  onToggle: FlashlightOptions['onToggle']
  private _on: boolean
  private power: number
  private readonly offset: THREE.Vector3
  private readonly maxLagAngle?: number
  private readonly aim = new THREE.Quaternion()
  private readonly flicker = new LightStyle('fluorescent_dying', { hz: 14 })
  private initialized = false

  constructor(o: FlashlightOptions) {
    this.camera = o.camera
    this.intensity = o.intensity ?? 28
    this.spot = new THREE.SpotLight(o.color ?? 0xfff1dc, 0, o.distance ?? 20, ((o.angle ?? 26) * Math.PI) / 180, o.penumbra ?? 0.55, o.decay ?? (o.reflector ? 0 : 2))
    this.spot.castShadow = !!o.castShadow
    const { shadow } = this.spot
    const projection = shadow.camera
    const far = this.spot.distance || projection.far
    if (o.shadowNear !== undefined && !(Number.isFinite(o.shadowNear) && o.shadowNear > 0 && o.shadowNear < far))
      throw new RangeError('wfe: shadowNear must be finite and between zero and the projection range')
    if (o.shadowBias !== undefined && !Number.isFinite(o.shadowBias))
      throw new RangeError('wfe: shadowBias must be finite')
    if (o.shadowNormalBias !== undefined && !(Number.isFinite(o.shadowNormalBias) && o.shadowNormalBias >= 0))
      throw new RangeError('wfe: shadowNormalBias must be finite and non-negative')
    if (o.castShadow) shadow.mapSize.set(512, 512)
    shadow.bias = o.shadowBias ?? (o.castShadow ? -0.0005 : shadow.bias)
    shadow.normalBias = o.shadowNormalBias ?? shadow.normalBias
    if (o.castShadow || o.shadowNear !== undefined) {
      projection.near = o.shadowNear ?? 0.1
      // A cookie uses the same camera even when shadow casting is disabled.
      // Three refreshes on FOV or range changes, but not near-only changes.
      projection.updateProjectionMatrix()
    }
    if (o.maxLagAngle !== undefined && !(o.maxLagAngle >= 0 && o.maxLagAngle <= Math.PI))
      throw new RangeError('wfe: maxLagAngle must be between zero and pi')
    this.maxLagAngle = o.maxLagAngle
    this.cookie = o.reflector ? installReflector(this.spot, o.reflector) : o.cookie ? createFlashlightCookie() : null
    if (this.cookie) this.spot.map = this.cookie
    this.object.name = 'flashlight'
    this.object.add(this.spot)
    this.object.add(this.spot.target)
    this.spot.position.set(0, 0, 0)
    this.spot.target.position.set(0, 0, -1)
    this.lag = o.lag ?? 14
    this.sway = o.sway ?? 1
    this.offset = new THREE.Vector3(o.offset?.x ?? 0.16, o.offset?.y ?? -0.14, o.offset?.z ?? 0.05)
    this.battery = o.battery ?? 1
    this.lowBatteryAt = o.lowBatteryAt ?? 0.15
    this.drain = o.drain ?? 0
    this._on = o.on ?? false
    this.power = this._on ? 1 : 0
    this.onToggle = o.onToggle
    this.spot.visible = this._on
  }

  get on(): boolean {
    return this._on
  }

  setOn(on: boolean): void {
    if (on === this._on) return
    if (on && this.battery <= 0) return
    this._on = on
    if (on) this.spot.visible = true
    this.onToggle?.(on)
  }

  toggle(): boolean {
    this.setOn(!this._on)
    return this._on
  }

  /** Cut any aim lag across a camera cut, teleport or replay boundary. */
  resetAim(): void {
    this.initialized = false
  }

  /** Add the flashlight's world-space group to a scene. */
  addTo(scene: THREE.Object3D): this {
    scene.add(this.object)
    return this
  }

  /**
   * @param moving 0..1 locomotion amount (scales hand sway).
   * @param emitter Optional world-space origin on the animated light model.
   * @param convergence Aim at the centre ray this many metres from the eye,
   *   before adding reactive aim lag and sway. Zero keeps a parallel beam.
   */
  update(dt: number, elapsed: number, moving = 0, emitter?: Vec3Like, convergence = 0): void {
    const cam = this.camera
    cam.updateMatrixWorld()
    cam.getWorldQuaternion(_qTarget)
    cam.getWorldPosition(_camPos)
    if (!this.initialized) {
      this.aim.copy(_qTarget)
      this.initialized = true
    } else {
      this.aim.slerp(_qTarget, 1 - Math.exp(-this.lag * dt))
      if (this.maxLagAngle !== undefined) {
        const error = this.aim.angleTo(_qTarget)
        if (error > this.maxLagAngle) this.aim.slerp(_qTarget, 1 - this.maxLagAngle / error)
      }
    }
    // Hand sway: small figure-8 drift in aim, stronger while walking.
    const s = this.sway * (0.25 + moving * 0.75)
    _q.setFromAxisAngle(_fwd.set(0, 1, 0), Math.sin(elapsed * 1.3) * 0.006 * s)
    this.object.quaternion.copy(this.aim).multiply(_q)
    _q.setFromAxisAngle(_fwd.set(1, 0, 0), Math.sin(elapsed * 2.6 + 0.4) * 0.004 * s)
    this.object.quaternion.multiply(_q)
    _off.copy(this.offset).applyQuaternion(_qTarget)
    if (emitter) {
      this.object.position.set(emitter.x, emitter.y, emitter.z)
      if (convergence > 0) {
        // Rotate in camera-local space so a near target still lines up
        // under pitch and roll. Keep the previously filtered aim quaternion.
        _off.copy(_camPos).sub(this.object.position).applyQuaternion(_qTarget.invert())
        _off.z -= convergence
        if (_off.z < -1e-5) {
          _q.setFromUnitVectors(_fwd.set(0, 0, -1), _off.normalize())
          this.object.quaternion.multiply(_q)
        }
      }
    } else {
      this.object.position.copy(_camPos).add(_off)
    }

    if (this._on && this.drain > 0) {
      this.battery = Math.max(0, this.battery - this.drain * dt)
      if (this.battery <= 0) this.setOn(false)
    }
    this.power += ((this._on ? 1 : 0) - this.power) * Math.min(1, dt * 30)
    let level = 1
    const low = this.forceFlicker || this.battery < this.lowBatteryAt
    if (low) {
      const charge = this.forceFlicker ? 0.5 : this.battery / Math.max(1e-3, this.lowBatteryAt)
      level = (0.45 + 0.55 * charge) * Math.min(1, this.flicker.sample(elapsed) + charge * 0.5)
    }
    this.spot.intensity = this.intensity * this.power * level
    if (!this._on && this.power < 0.01) this.spot.visible = false
    this.object.updateMatrixWorld()
  }

  dispose(): void {
    this.object.removeFromParent()
    this.spot.dispose()
    this.cookie?.dispose()
  }
}
