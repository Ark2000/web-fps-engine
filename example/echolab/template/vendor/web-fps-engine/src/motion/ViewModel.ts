/**
 * ViewModel — first-person held object rig (flashlight, keycard, radio, tool) parented to the camera.
 * Inertial mouse-look sway, locomotion bob phase-offset from the head bob, and spring-animated
 * `equip()` / `holster()` / `useImpulse()`.
 */
import * as THREE from 'three/webgpu'
import type { Vec3Like } from '../world/SpatialWorld'
import { Spring } from './CameraRig'

export type ViewModelState = 'holstered' | 'equipping' | 'ready' | 'holstering'

export interface ViewModelOptions {
  /** Rest offset in camera space (m). */
  offset?: Vec3Like
  /** Look sway strength (default 1). */
  sway?: number
  /** Max sway angle in radians (default 0.09). */
  maxSway?: number
  /** Bob amount (default 1). */
  bob?: number
  /** Phase offset vs the head bob (radians, default 0.65). */
  bobPhaseOffset?: number
  /** Equip/holster spring frequency (default 9). */
  equipFrequency?: number
  /** Global motion scale (accessibility). */
  motionScale?: number
}

export interface ViewModelInput {
  /** Look delta this frame (radians), as fed to the controller. */
  lookDx?: number
  lookDy?: number
  /** Horizontal speed (m/s). */
  speed?: number
  /** Head bob phase from `CameraRig.state.bobPhase` (keeps hands in sync with steps). */
  bobPhase?: number
  /** Bob weight 0..1.4 from `CameraRig.state.bobWeight`. */
  bobWeight?: number
  sprint?: boolean
  crouch?: boolean
}

export class ViewModel {
  /** Attach to the camera: `camera.add(viewModel.root)`. */
  readonly root = new THREE.Group()
  /** Inner pivot that receives sway/bob/equip transforms; held models are parented here. */
  readonly pivot = new THREE.Group()
  readonly offset: THREE.Vector3
  sway: number
  maxSway: number
  bob: number
  bobPhaseOffset: number
  motionScale: number
  state: ViewModelState = 'holstered'
  model: THREE.Object3D | null = null

  readonly swayYaw = new Spring(0, 10, 0.7)
  readonly swayPitch = new Spring(0, 10, 0.7)
  readonly swayRoll = new Spring(0, 8, 0.6)
  /** 1 = fully lowered (holstered), 0 = raised. */
  readonly lower = new Spring(1, 9, 1)
  readonly kickBack = new Spring(0, 18, 0.55)
  readonly kickPitch = new Spring(0, 15, 0.5)

  private ownPhase = 0
  private sprintBlend = 0
  private onHolstered: (() => void) | null = null
  private pendingModel: THREE.Object3D | null | undefined = undefined

  constructor(o: ViewModelOptions = {}) {
    this.offset = new THREE.Vector3(o.offset?.x ?? 0.24, o.offset?.y ?? -0.22, o.offset?.z ?? -0.42)
    this.sway = o.sway ?? 1
    this.maxSway = o.maxSway ?? 0.09
    this.bob = o.bob ?? 1
    this.bobPhaseOffset = o.bobPhaseOffset ?? 0.65
    this.motionScale = o.motionScale ?? 1
    this.lower.frequency = o.equipFrequency ?? 9
    this.lower.reset(1)
    this.root.name = 'viewmodel'
    this.pivot.name = 'viewmodel:pivot'
    this.root.add(this.pivot)
    this.root.visible = false
  }

  /** Reset secondary motion on a teleport or a replay boundary. Keep the
   * mounted model, discard any pending swap and deferred holster callback. */
  reset(raised = false): void {
    this.ownPhase = this.sprintBlend = 0
    this.onHolstered = null
    this.pendingModel = undefined
    this.swayYaw.reset(0)
    this.swayPitch.reset(0)
    this.swayRoll.reset(0)
    this.kickBack.reset(0)
    this.kickPitch.reset(0)
    this.lower.reset(raised ? 0 : 1)
    this.state = raised ? 'ready' : 'holstered'
    this.root.visible = raised
    this.update(0)
  }

  /** Set the held model without animation. */
  setModel(obj: THREE.Object3D | null): void {
    if (this.model) this.pivot.remove(this.model)
    this.model = obj
    if (obj) this.pivot.add(obj)
  }

  /** Raise (optionally swapping to a new model; holsters the current one first if needed). */
  equip(obj?: THREE.Object3D | null): void {
    if (obj !== undefined && obj !== this.model && this.state !== 'holstered') {
      this.pendingModel = obj
      this.holster(() => {
        const m = this.pendingModel
        this.pendingModel = undefined
        if (m !== undefined) this.equip(m)
      })
      return
    }
    if (obj !== undefined) this.setModel(obj)
    this.root.visible = true
    this.state = 'equipping'
    this.lower.target = 0
    this.onHolstered = null
  }

  holster(onDone?: () => void): void {
    if (this.state === 'holstered') {
      onDone?.()
      return
    }
    this.state = 'holstering'
    this.lower.target = 1
    this.onHolstered = onDone ?? null
  }

  /** Short recoil/press animation (pressing a button, swiping a card, clicking the flashlight). */
  useImpulse(strength = 1): void {
    this.kickBack.kick(0.035 * strength)
    this.kickPitch.kick(0.12 * strength)
  }

  get isReady(): boolean {
    return this.state === 'ready'
  }

  update(dt: number, i: ViewModelInput = {}): void {
    const ms = this.motionScale
    const step = Math.max(0, Math.min(dt, 0.1))
    // Inertial sway: the model lags behind the look direction, spring returns it.
    const lim = this.maxSway
    const sx = clampAbs((i.lookDx ?? 0) * 2.2 * this.sway, lim)
    const sy = clampAbs((i.lookDy ?? 0) * 2.2 * this.sway, lim)
    this.swayYaw.target = sx * ms
    this.swayPitch.target = sy * ms
    this.swayRoll.target = sx * 0.8 * ms
    this.swayYaw.update(step)
    this.swayPitch.update(step)
    this.swayRoll.update(step)
    this.lower.update(step)
    this.kickBack.update(step)
    this.kickPitch.update(step)

    // Bob: follow the head bob phase when given, else integrate our own.
    const speed = i.speed ?? 0
    let phase: number
    if (i.bobPhase !== undefined) phase = i.bobPhase
    else {
      this.ownPhase += ((speed * step) / 0.78) * Math.PI
      phase = this.ownPhase
    }
    const w = (i.bobWeight ?? Math.min(1.4, speed / 2.3)) * this.bob * ms
    const p = phase + this.bobPhaseOffset
    const bx = Math.sin(p) * 0.012 * w
    const by = (Math.cos(2 * p) - 1) * 0.5 * 0.014 * w
    this.sprintBlend += ((i.sprint ? 1 : 0) - this.sprintBlend) * (1 - Math.exp(-8 * step))

    const low = this.lower.value
    const pv = this.pivot
    pv.position.set(
      this.offset.x + bx + this.swayYaw.value * 0.18 - this.sprintBlend * 0.05,
      this.offset.y + by - this.swayPitch.value * 0.12 - low * 0.38 - (i.crouch ? 0.01 : 0) - this.sprintBlend * 0.04,
      this.offset.z + this.kickBack.value + low * 0.08,
    )
    pv.rotation.set(
      this.swayPitch.value + this.kickPitch.value - low * 0.7 - this.sprintBlend * 0.25,
      this.swayYaw.value + this.sprintBlend * 0.35,
      this.swayRoll.value + bx * 1.5,
      'YXZ',
    )

    if (this.state === 'equipping' && low < 0.02) this.state = 'ready'
    if (this.state === 'holstering' && low > 0.96) {
      this.state = 'holstered'
      this.root.visible = false
      const cb = this.onHolstered
      this.onHolstered = null
      cb?.()
    }
  }
}

function clampAbs(v: number, m: number): number {
  return v > m ? m : v < -m ? -m : v
}
