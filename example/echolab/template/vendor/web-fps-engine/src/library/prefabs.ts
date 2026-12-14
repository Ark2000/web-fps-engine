/**
 * WFE interactive prefabs — doors, light fixtures, switches and props assembled from the material library.
 *
 *  - Geometry uses meter-scale UVs (1 UV = 1 m, like `SceneBuilder` brushes), so every prefab shares the
 *    library's texel density and its world-space grain / floor-damp signature lines up with the room.
 *  - Solid parts auto-register `SpatialWorld` colliders tagged with the material's acoustic surface.
 *  - Interactive parts register with `InteractionSystem` and expose Entity I/O on the `EntityBus`:
 *
 *      door      inputs  Open Close Toggle Lock Unlock          outputs OnOpen OnClose OnFullyOpen OnFullyClosed OnLockedUse
 *      light     inputs  TurnOn TurnOff Toggle SetStyle         outputs OnTurnOn OnTurnOff
 *      switch    inputs  Press TurnOn TurnOff Toggle Lock Unlock outputs OnPressed OnOn OnOff
 *      fusebox   inputs  Open Close Toggle                      outputs OnOpen OnClose (+ InteractionSystem outputs)
 *      pickups   inputs  Hide Show                              outputs OnPickup
 *
 * Motion is weighted: door leaves ride an under-damped spring (latch settle, heavy slam with camera-ready
 * `onSlam` strength), switches snap with a short overshoot. `update(dt)` is allocation-free.
 */
import * as THREE from 'three/webgpu'
import { applyWorldUVs } from '../scene/SceneBuilder'
import type { EntityBus } from '../scene/EntityBus'
import type { LightRig, RigLight } from '../lighting/LightRig'
import type { LightStylePreset } from '../lighting/LightStyle'
import type { InteractionSystem } from '../items/InteractionSystem'
import type { Inventory } from '../items/Inventory'
import { MASK_DOOR, MASK_PHYSICS, MASK_SIGHT, MASK_SOLID, type SpatialWorld, type Vec3Like } from '../world/SpatialWorld'
import type { MaterialLibrary, MaterialName } from './materials'
import type { SfxSink } from './sfx'

export interface PrefabContext {
  materials: MaterialLibrary
  /** Where prefab groups are added (usually the scene or a zone group). */
  parent: THREE.Object3D
  world?: SpatialWorld
  bus?: EntityBus
  interactions?: InteractionSystem
  inventory?: Inventory
  lights?: LightRig
  sounds?: SfxSink
  /** Cast/receive shadows on prefab meshes (default false). */
  shadows?: boolean
}

export interface PrefabHandle {
  readonly id: string
  readonly group: THREE.Group
  /** SpatialWorld collider ids owned by the prefab. */
  readonly colliders: number[]
  update(dt: number, elapsed?: number): void
  dispose(): void
}

let autoId = 0
const nextId = (p: string): string => `${p}_${++autoId}`
const DEG = Math.PI / 180
const SOLID = MASK_SOLID | MASK_SIGHT | MASK_PHYSICS

// ============================================================================================ builders

/** Rewrite a geometry's UVs so 1 UV unit = 1 m (box-style planar projection in local space). */
export function meterUVs(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  return applyWorldUVs(geo, 1)
}

/** Cylinder with meter UVs (side: arc length × height; caps: planar). */
export function cylinderGeometry(rTop: number, rBottom: number, h: number, seg = 16, open = false): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open)
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const nor = geo.getAttribute('normal') as THREE.BufferAttribute
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  const circ = Math.PI * (rTop + rBottom)
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(nor.getY(i)) > 0.7) uv.setXY(i, pos.getX(i), -pos.getZ(i))
    else uv.setXY(i, uv.getX(i) * circ, pos.getY(i) + h / 2)
  }
  uv.needsUpdate = true
  return geo
}

class Assembly {
  readonly group = new THREE.Group()
  readonly geometries: THREE.BufferGeometry[] = []
  readonly colliders: number[] = []
  readonly ownedMaterials: THREE.Material[] = []

  constructor(
    readonly ctx: PrefabContext,
    readonly id: string,
    x: number,
    y: number,
    z: number,
    readonly yaw: number,
  ) {
    this.group.name = id
    this.group.position.set(x, y, z)
    this.group.rotation.y = yaw
    this.group.userData.prefab = id
    ctx.parent.add(this.group)
  }

  mat(name: MaterialName): THREE.Material {
    return this.ctx.materials.get(name)
  }

  own<M extends THREE.Material>(m: M): M {
    this.ownedMaterials.push(m)
    return m
  }

  mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.group): THREE.Mesh {
    this.geometries.push(geo)
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = !!this.ctx.shadows
    m.receiveShadow = !!this.ctx.shadows
    m.userData.surface = (mat.userData?.surface as string | undefined) ?? 'concrete'
    parent.add(m)
    return m
  }

  /** Box centered at local (x, y, z). */
  box(w: number, h: number, d: number, mat: THREE.Material | MaterialName, x: number, y: number, z: number, parent?: THREE.Object3D): THREE.Mesh {
    const m = typeof mat === 'string' ? this.mat(mat) : mat
    return this.mesh(meterUVs(new THREE.BoxGeometry(w, h, d)), m, x, y, z, parent)
  }

  cyl(r: number, h: number, mat: THREE.Material | MaterialName, x: number, y: number, z: number, seg = 16, parent?: THREE.Object3D): THREE.Mesh {
    const m = typeof mat === 'string' ? this.mat(mat) : mat
    return this.mesh(cylinderGeometry(r, r, h, seg), m, x, y, z, parent)
  }

  /** World position of a local point (yaw rotation about the group origin). */
  world(lx: number, ly: number, lz: number, out: Vec3Like = { x: 0, y: 0, z: 0 }): Vec3Like {
    const c = Math.cos(this.yaw)
    const s = Math.sin(this.yaw)
    const p = this.group.position
    out.x = p.x + lx * c + lz * s
    out.y = p.y + ly
    out.z = p.z - lx * s + lz * c
    return out
  }

  /** Register a collider for a local box (center lx, ly, lz). */
  collider(w: number, h: number, d: number, lx: number, ly: number, lz: number, tag: string, mask = SOLID): number {
    const world = this.ctx.world
    if (!world) return -1
    const p = this.world(lx, ly, lz)
    const id = world.addBox({ x: p.x, y: p.y, z: p.z, w, h, d, yaw: this.yaw, mask, tag })
    this.colliders.push(id)
    return id
  }

  dispose(): void {
    this.group.removeFromParent()
    for (const g of this.geometries) g.dispose()
    for (const m of this.ownedMaterials) m.dispose()
    this.geometries.length = 0
    const world = this.ctx.world
    if (world) for (const c of this.colliders) world.setEnabled(c, false)
    this.ctx.interactions?.remove(this.id)
    this.ctx.bus?.unregister(this.id)
  }
}

// ============================================================================================ doors

export type DoorKind = 'metal' | 'wood'

export interface DoorSpec {
  id?: string
  /** Bottom center of the doorway. */
  x: number
  y?: number
  z: number
  /** Rotation of the doorway about Y (radians). The door closes along local X; opens toward local -Z. */
  yaw?: number
  width?: number
  height?: number
  thickness?: number
  kind?: DoorKind
  /** 'swing' (hinged on local -X) or 'slide' (slides along local -X). */
  motion?: 'swing' | 'slide'
  /** Swing angle in degrees (default 100). */
  openAngle?: number
  locked?: boolean
  requiresItem?: string
  consumeItem?: boolean
  prompt?: string
  lockedPrompt?: string
  /** Seconds before swinging shut on its own (0 = never, default). */
  autoClose?: number
  startOpen?: boolean
  /** Frame (jambs + header) around the leaf (default true). */
  frame?: boolean
  /** Heavy close: strength 0..1 (feed `CameraRig.jolt`/`addTrauma`). */
  onSlam?: (strength: number) => void
}

export interface DoorHandle extends PrefabHandle {
  readonly kind: DoorKind
  readonly leaf: THREE.Mesh
  readonly pivot: THREE.Group
  /** Leaf collider (disabled while open), -1 without a world. */
  readonly leafCollider: number
  /** 0 closed … 1 open (spring value). */
  readonly openness: number
  readonly isOpen: boolean
  locked: boolean
  open(): boolean
  close(): void
  toggle(): boolean
  lock(): void
  unlock(): void
}

export function createDoor(ctx: PrefabContext, spec: DoorSpec): DoorHandle {
  const id = spec.id ?? nextId('door')
  const kind: DoorKind = spec.kind ?? 'metal'
  const W = spec.width ?? 1
  const H = spec.height ?? 2.1
  const T = spec.thickness ?? (kind === 'metal' ? 0.06 : 0.045)
  const yaw = spec.yaw ?? 0
  const slide = spec.motion === 'slide'
  const openAngle = (spec.openAngle ?? 100) * DEG
  const a = new Assembly(ctx, id, spec.x, spec.y ?? 0, spec.z, yaw)
  const leafMat = kind === 'metal' ? 'brushed_metal' : 'aged_wood'
  const frameMat = kind === 'metal' ? 'rusted_steel' : 'aged_wood'
  const surface = ctx.materials.surfaceOf(leafMat)

  if (spec.frame !== false) {
    const fw = 0.08
    const fd = Math.max(0.14, T * 2.4)
    a.box(fw, H + fw, fd, frameMat, -W / 2 - fw / 2, (H + fw) / 2, 0)
    a.box(fw, H + fw, fd, frameMat, W / 2 + fw / 2, (H + fw) / 2, 0)
    a.box(W, fw, fd, frameMat, 0, H + fw / 2, 0)
    a.collider(fw, H + fw, fd, -W / 2 - fw / 2, (H + fw) / 2, 0, ctx.materials.surfaceOf(frameMat))
    a.collider(fw, H + fw, fd, W / 2 + fw / 2, (H + fw) / 2, 0, ctx.materials.surfaceOf(frameMat))
  }

  // Leaf hangs from a pivot on the hinge edge (local -X).
  const pivot = new THREE.Group()
  pivot.position.set(-W / 2, 0, 0)
  a.group.add(pivot)
  const gap = 0.006
  const leaf = a.box(W - gap * 2, H - gap, T, leafMat, W / 2, (H - gap) / 2, 0, pivot)
  // Handle: lever + rose on both faces.
  const hx = W - 0.09
  a.box(0.13, 0.02, 0.02, 'brushed_metal', hx - 0.04, 1.0, T / 2 + 0.03, pivot)
  a.box(0.13, 0.02, 0.02, 'brushed_metal', hx - 0.04, 1.0, -T / 2 - 0.03, pivot)
  a.cyl(0.028, T + 0.03, 'brushed_metal', hx, 1.0, 0, 12, pivot).rotation.x = Math.PI / 2
  if (kind === 'metal') {
    // Kick plate and a wired vision panel — the industrial door read.
    a.box(W - 0.08, 0.22, T + 0.004, 'hazard_stripe', W / 2, 0.13, 0, pivot)
    a.box(0.3, 0.42, T + 0.006, 'industrial_glass', W / 2, 1.55, 0, pivot)
  }
  const leafCollider = a.collider(W, H, Math.max(T, 0.08), 0, H / 2, 0, surface, SOLID | MASK_DOOR)

  const spring = { value: spec.startOpen ? 1 : 0, vel: 0, target: spec.startOpen ? 1 : 0 }
  let locked = !!spec.locked || !!spec.requiresItem
  let wasFullyOpen = !!spec.startOpen
  let wasFullyClosed = !spec.startOpen
  let openTimer = 0
  const bus = ctx.bus ?? null
  const at = a.world(0, 1.1, 0)

  const sound = (name: Parameters<SfxSink['play']>[0], gain = 1): void => {
    ctx.sounds?.play(name, { at, gain })
  }

  const setCollider = (on: boolean): void => {
    if (ctx.world && leafCollider >= 0) ctx.world.setEnabled(leafCollider, on)
  }
  if (spec.startOpen) setCollider(false)

  const handle: DoorHandle = {
    id,
    kind,
    group: a.group,
    colliders: a.colliders,
    leaf,
    pivot,
    leafCollider,
    get openness() {
      return spring.value
    },
    get isOpen() {
      return spring.target > 0.5
    },
    get locked() {
      return locked
    },
    set locked(v: boolean) {
      locked = v
      ctx.interactions?.setLocked(id, v)
    },
    open() {
      if (locked) {
        // The latch catches: leaf shudders against the frame.
        spring.vel += 0.25
        sound('ui_locked')
        bus?.fire(id, 'OnLockedUse', undefined, 'player')
        return false
      }
      if (spring.target === 1) return true
      spring.target = 1
      spring.vel += 0.4
      openTimer = 0
      wasFullyClosed = false
      sound(kind === 'metal' ? 'door_metal_open' : 'door_wood_creak')
      bus?.fire(id, 'OnOpen')
      return true
    },
    close() {
      if (spring.target === 0) return
      spring.target = 0
      wasFullyOpen = false
      if (kind === 'wood') sound('door_wood_creak', 0.6)
      bus?.fire(id, 'OnClose')
    },
    toggle() {
      if (spring.target > 0.5) {
        handle.close()
        return false
      }
      return handle.open()
    },
    lock() {
      handle.locked = true
    },
    unlock() {
      handle.locked = false
    },
    update(dt: number) {
      const h = Math.min(Math.max(dt, 0), 0.1)
      if (h <= 0) return
      // Weighted leaf: ω = 5.5 rad/s, ζ = 0.62 (heavy, slightly rebounding).
      const w = kind === 'metal' ? 5 : 6
      const z = kind === 'metal' ? 0.62 : 0.7
      let rem = h
      while (rem > 1e-6) {
        const s = Math.min(rem, 1 / 120)
        const acc = -w * w * (spring.value - spring.target) - 2 * z * w * spring.vel
        spring.vel += acc * s
        spring.value += spring.vel * s
        rem -= s
      }
      // The frame stops a closing leaf: convert the impact into a slam.
      if (spring.value < 0) {
        const impact = -spring.vel
        spring.value = 0
        spring.vel = impact > 0.05 ? impact * 0.18 : 0
        if (impact > 0.35 && spring.target === 0) {
          const strength = Math.min(1, impact / 3)
          sound(kind === 'metal' ? 'door_metal_slam' : 'ui_locked', 0.4 + strength * 0.6)
          spec.onSlam?.(strength)
        }
      }
      if (spring.value > 1.04) {
        spring.value = 1.04
        spring.vel = -Math.abs(spring.vel) * 0.3
      }
      const v = spring.value
      if (slide) pivot.position.x = -W / 2 - v * (W - 0.05)
      else pivot.rotation.y = v * openAngle
      setCollider(v < 0.12)
      if (!wasFullyOpen && spring.target === 1 && v > 0.97) {
        wasFullyOpen = true
        bus?.fire(id, 'OnFullyOpen')
      }
      if (!wasFullyClosed && spring.target === 0 && v < 0.01 && Math.abs(spring.vel) < 0.05) {
        wasFullyClosed = true
        bus?.fire(id, 'OnFullyClosed')
      }
      if (spec.autoClose && spring.target === 1) {
        openTimer += h
        if (openTimer >= spec.autoClose) handle.close()
      }
    },
    dispose() {
      a.dispose()
    },
  }

  ctx.interactions?.add({
    id,
    x: at.x,
    y: at.y,
    z: at.z,
    r: W * 0.45,
    range: 2.2,
    prompt: spec.prompt ?? 'Open',
    lockedPrompt: spec.lockedPrompt ?? (spec.requiresItem ? 'Requires an item' : 'Locked'),
    locked,
    requiresItem: spec.requiresItem,
    consumeItem: spec.consumeItem,
    onUse: () => {
      locked = false
      handle.toggle()
      const t = ctx.interactions?.get(id)
      if (t) t.prompt = spring.target > 0.5 ? 'Close' : (spec.prompt ?? 'Open')
    },
  })
  if (bus) {
    bus.register({
      id,
      tags: ['door', `door_${kind}`],
      actions: {
        Open: () => handle.open(),
        Close: () => handle.close(),
        Toggle: () => handle.toggle(),
        Lock: () => handle.lock(),
        Unlock: () => handle.unlock(),
      },
    })
    bus.on(id, 'OnUseLocked', () => {
      spring.vel += 0.25
      sound('ui_locked')
      bus.fire(id, 'OnLockedUse', undefined, 'player')
    })
  }
  return handle
}

// ============================================================================================ lights

export type FixtureKind = 'tube' | 'cage' | 'pendant'

export interface LightFixtureSpec {
  id?: string
  /** Mounting point (ceiling attachment). */
  x: number
  y: number
  z: number
  yaw?: number
  kind?: FixtureKind
  color?: THREE.ColorRepresentation
  intensity?: number
  distance?: number
  decay?: number
  style?: LightStylePreset | string
  on?: boolean
  castShadow?: boolean
  /** Pendant cable length (m, default 0.6). */
  drop?: number
  /** Diffuser glow at full power (default 3.5). */
  glow?: number
  /** LightRig options. */
  priority?: number
  alwaysActive?: boolean
}

export interface LightFixtureHandle extends PrefabHandle {
  readonly light: THREE.PointLight
  readonly diffuser: THREE.MeshStandardNodeMaterial
  readonly rigLight: RigLight | null
  /** World position of the ballast (for a `transformer_hum` loop). */
  readonly humAt: Vec3Like
  on: boolean
  setStyle(style: LightStylePreset | string): void
}

export function createLightFixture(ctx: PrefabContext, spec: LightFixtureSpec): LightFixtureHandle {
  const id = spec.id ?? nextId('light')
  const kind = spec.kind ?? 'tube'
  const a = new Assembly(ctx, id, spec.x, spec.y, spec.z, spec.yaw ?? 0)
  const glow = spec.glow ?? 3.5
  const diffuser = a.own(ctx.materials.instance('emissive_tube', { emissiveIntensity: glow }))
  if (spec.color !== undefined) diffuser.emissive.set(spec.color)
  let lightY = -0.15
  if (kind === 'tube') {
    a.box(1.25, 0.06, 0.16, 'brushed_metal', 0, -0.03, 0)
    a.cyl(0.026, 1.18, diffuser, 0, -0.085, 0.04, 12).rotation.z = Math.PI / 2
    a.cyl(0.026, 1.18, diffuser, 0, -0.085, -0.04, 12).rotation.z = Math.PI / 2
    lightY = -0.2
  } else if (kind === 'cage') {
    a.cyl(0.09, 0.05, 'rusted_steel', 0, -0.025, 0, 14)
    a.cyl(0.055, 0.12, diffuser, 0, -0.11, 0, 14)
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2
      a.box(0.008, 0.16, 0.008, 'rusted_steel', Math.cos(ang) * 0.075, -0.11, Math.sin(ang) * 0.075)
    }
    lightY = -0.12
  } else {
    const drop = spec.drop ?? 0.6
    a.cyl(0.004, drop, 'brushed_metal', 0, -drop / 2, 0, 6)
    const shade = a.mesh(cylinderGeometry(0.05, 0.22, 0.16, 20, true), ctx.materials.get('hazard_stripe'), 0, -drop - 0.08, 0)
    ;(shade.material as THREE.Material).side = THREE.DoubleSide
    a.cyl(0.045, 0.06, diffuser, 0, -drop - 0.12, 0, 12)
    lightY = -drop - 0.18
  }
  const light = new THREE.PointLight(spec.color ?? 0xfff1e0, spec.intensity ?? 6, spec.distance ?? 9, spec.decay ?? 2)
  light.position.set(0, lightY, 0)
  light.castShadow = !!spec.castShadow
  if (light.castShadow) {
    light.shadow.mapSize.set(512, 512)
    light.shadow.bias = -0.001
  }
  a.group.add(light)
  a.group.updateMatrixWorld(true)

  let on = spec.on ?? true
  const rigLight = ctx.lights
    ? ctx.lights.add({
        light,
        id,
        style: spec.style ?? 'normal',
        emissive: diffuser,
        emissiveIntensity: glow,
        on,
        priority: spec.priority,
        alwaysActive: spec.alwaysActive,
      })
    : null
  const baseIntensity = light.intensity
  const applyDirect = (): void => {
    if (rigLight) return
    light.visible = on
    light.intensity = on ? baseIntensity : 0
    diffuser.emissiveIntensity = on ? glow : 0
  }
  applyDirect()
  const humAt = a.world(0, -0.04, 0)

  const handle: LightFixtureHandle = {
    id,
    group: a.group,
    colliders: a.colliders,
    light,
    diffuser,
    rigLight,
    humAt,
    get on() {
      return on
    },
    set on(v: boolean) {
      if (v === on) return
      on = v
      if (rigLight && ctx.lights) ctx.lights.setOn(rigLight, v)
      applyDirect()
      ctx.bus?.fire(id, v ? 'OnTurnOn' : 'OnTurnOff')
    },
    setStyle(style) {
      if (rigLight && ctx.lights) ctx.lights.setStyle(rigLight, style)
    },
    update() {},
    dispose() {
      if (rigLight && ctx.lights) ctx.lights.remove(rigLight)
      light.dispose()
      a.dispose()
    },
  }
  ctx.bus?.register({
    id,
    tags: ['light', `light_${kind}`],
    actions: {
      TurnOn: () => (handle.on = true),
      TurnOff: () => (handle.on = false),
      Toggle: () => (handle.on = !handle.on),
      SetStyle: (arg) => {
        if (typeof arg === 'string') handle.setStyle(arg)
      },
    },
  })
  return handle
}

// ============================================================================================ switches

export type SwitchKind = 'rocker' | 'lever' | 'button'

export interface SwitchSpec {
  id?: string
  /** Wall mounting point (plate center); the plate faces local +Z. */
  x: number
  y?: number
  z: number
  yaw?: number
  kind?: SwitchKind
  on?: boolean
  /** Entity selectors driven by this switch (e.g. `'@corridor_lights'`). */
  targets?: string | readonly string[]
  /** Inputs sent to targets (default rocker/lever: TurnOn/TurnOff; button: Toggle). */
  onAction?: string
  offAction?: string
  prompt?: string
  locked?: boolean
  requiresItem?: string
  holdTime?: number
  onChange?: (on: boolean) => void
}

export interface SwitchHandle extends PrefabHandle {
  readonly kind: SwitchKind
  readonly toggleMesh: THREE.Object3D
  on: boolean
  press(): void
}

export function createSwitch(ctx: PrefabContext, spec: SwitchSpec): SwitchHandle {
  const id = spec.id ?? nextId('switch')
  const kind = spec.kind ?? 'rocker'
  const a = new Assembly(ctx, id, spec.x, spec.y ?? 1.25, spec.z, spec.yaw ?? 0)
  const bus = ctx.bus ?? null
  let on = !!spec.on
  const knob = new THREE.Group()
  a.group.add(knob)
  if (kind === 'lever') {
    a.box(0.16, 0.3, 0.06, 'hazard_stripe', 0, 0, 0.03)
    knob.position.set(0, 0, 0.07)
    a.box(0.025, 0.18, 0.025, 'brushed_metal', 0, 0.09, 0, knob)
    a.cyl(0.022, 0.06, 'rusted_steel', 0, 0.18, 0, 10, knob).rotation.z = Math.PI / 2
  } else if (kind === 'button') {
    a.box(0.12, 0.12, 0.03, 'brushed_metal', 0, 0, 0.015)
    knob.position.set(0, 0, 0.035)
    const cap = a.own(ctx.materials.instance('emissive_tube', { emissiveIntensity: 0.6 }))
    cap.emissive.set(0xff5a2a)
    a.cyl(0.032, 0.02, cap, 0, 0, 0, 16, knob).rotation.x = Math.PI / 2
  } else {
    a.box(0.09, 0.13, 0.012, 'plaster_aged', 0, 0, 0.006)
    knob.position.set(0, 0, 0.016)
    a.box(0.032, 0.06, 0.012, 'brushed_metal', 0, 0, 0, knob)
  }
  const rest = kind === 'lever' ? 0.6 : kind === 'rocker' ? 0.22 : 0
  const spring = { value: on ? 1 : -1, vel: 0, target: on ? 1 : -1 }
  let pressDepth = 0
  const at = a.world(0, 0, 0.05)

  const targets = spec.targets === undefined ? [] : typeof spec.targets === 'string' ? [spec.targets] : [...spec.targets]
  if (bus) {
    const onAct = spec.onAction ?? (kind === 'button' ? 'Toggle' : 'TurnOn')
    const offAct = spec.offAction ?? 'TurnOff'
    for (const t of targets) {
      if (kind === 'button') bus.connect(id, 'OnPressed', t, onAct)
      else {
        bus.connect(id, 'OnOn', t, onAct)
        bus.connect(id, 'OnOff', t, offAct)
      }
    }
  }

  const handle: SwitchHandle = {
    id,
    kind,
    group: a.group,
    colliders: a.colliders,
    toggleMesh: knob,
    get on() {
      return on
    },
    set on(v: boolean) {
      if (v === on) return
      on = v
      spring.target = v ? 1 : -1
      spring.vel += v ? 6 : -6
      ctx.sounds?.play('ui_switch', { at, variant: v ? 0 : 1 })
      spec.onChange?.(v)
      bus?.fire(id, v ? 'OnOn' : 'OnOff', undefined, 'player')
    },
    press() {
      if (kind === 'button') {
        pressDepth = 1
        ctx.sounds?.play('ui_switch', { at, variant: 1, gain: 0.6 })
        bus?.fire(id, 'OnPressed', undefined, 'player')
        spec.onChange?.(true)
        return
      }
      bus?.fire(id, 'OnPressed', undefined, 'player')
      handle.on = !on
    },
    update(dt: number) {
      const h = Math.min(Math.max(dt, 0), 0.1)
      if (h <= 0) return
      // Snappy detent: ω = 38, ζ = 0.45 (a crisp overshoot into the stop).
      const w = 38
      const z = 0.45
      let rem = h
      while (rem > 1e-6) {
        const s = Math.min(rem, 1 / 240)
        spring.vel += (-w * w * (spring.value - spring.target) - 2 * z * w * spring.vel) * s
        spring.value += spring.vel * s
        rem -= s
      }
      if (kind === 'button') {
        pressDepth = Math.max(0, pressDepth - h * 7)
        knob.position.z = 0.035 - pressDepth * 0.012
      } else knob.rotation.x = -spring.value * rest
    },
    dispose() {
      if (bus) bus.disconnectAll(id)
      a.dispose()
    },
  }
  handle.update(1)

  ctx.interactions?.add({
    id,
    x: at.x,
    y: at.y,
    z: at.z,
    r: 0.12,
    range: 1.8,
    prompt: spec.prompt ?? (kind === 'button' ? 'Press' : 'Switch'),
    locked: spec.locked,
    requiresItem: spec.requiresItem,
    holdTime: spec.holdTime,
    onUse: () => handle.press(),
  })
  bus?.register({
    id,
    tags: ['switch', `switch_${kind}`],
    actions: {
      Press: () => handle.press(),
      TurnOn: () => (handle.on = true),
      TurnOff: () => (handle.on = false),
      Toggle: () => (handle.on = !handle.on),
      Lock: () => ctx.interactions?.setLocked(id, true),
      Unlock: () => ctx.interactions?.setLocked(id, false),
    },
  })
  return handle
}

// ============================================================================================ props

export type PropKind = 'crate' | 'barrel' | 'cabinet' | 'table' | 'chair' | 'pipe' | 'vent' | 'fusebox' | 'keycard' | 'clipboard'

export const PROP_KINDS: readonly PropKind[] = ['crate', 'barrel', 'cabinet', 'table', 'chair', 'pipe', 'vent', 'fusebox', 'keycard', 'clipboard']

export interface PropSpec {
  id?: string
  /** Floor point under the prop (wall mount point for vent/fusebox; pipe center for pipes). */
  x: number
  y?: number
  z: number
  yaw?: number
  /** Register colliders (default true for furniture, false for pickups/vents). */
  collide?: boolean
  /** Pipe length (m, default 3), pipe radius (default 0.08). */
  length?: number
  radius?: number
  /** Crate edge (default 0.8). */
  size?: number
  /** Pickups: inventory item id (default 'keycard' / 'clipboard'). */
  item?: string
  count?: number
  /** Clipboard: document archived on pickup. */
  document?: { title: string; body: string }
  /** Keycard / fusebox accent color. */
  color?: THREE.ColorRepresentation
  prompt?: string
  /** Fusebox: item needed to open (e.g. 'fuse'). */
  requiresItem?: string
  onPickup?: (item: string) => void
}

export interface PropHandle extends PrefabHandle {
  readonly kind: PropKind
  /** Present for keycard / clipboard / fusebox. */
  readonly interactive: boolean
  /** Fusebox panel open state; pickups: collected. */
  readonly state: { open: boolean; collected: boolean }
}

export function createProp(ctx: PrefabContext, kind: PropKind, spec: PropSpec): PropHandle {
  const id = spec.id ?? nextId(kind)
  const a = new Assembly(ctx, id, spec.x, spec.y ?? 0, spec.z, spec.yaw ?? 0)
  const m = ctx.materials
  const collide = spec.collide ?? !(kind === 'keycard' || kind === 'clipboard' || kind === 'vent')
  const col = (w: number, h: number, d: number, lx: number, ly: number, lz: number, mat: MaterialName): void => {
    if (collide) a.collider(w, h, d, lx, ly, lz, m.surfaceOf(mat))
  }
  const state = { open: false, collected: false }
  let interactive = false
  let animate: ((dt: number) => void) | null = null

  switch (kind) {
    case 'crate': {
      const s = spec.size ?? 0.8
      a.box(s * 0.94, s * 0.94, s * 0.94, 'aged_wood', 0, s / 2, 0)
      // Corner battens and a diagonal brace on the front/back faces.
      const b = s * 0.08
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) a.box(b, s, b, 'aged_wood', (sx * (s - b)) / 2, s / 2, (sz * (s - b)) / 2)
      for (const sz of [-1, 1]) {
        const brace = a.box(s * 1.2, b * 0.8, b * 0.4, 'aged_wood', 0, s / 2, (sz * s) / 2)
        brace.rotation.z = Math.PI / 4
      }
      col(s, s, s, 0, s / 2, 0, 'aged_wood')
      break
    }
    case 'barrel': {
      const r = 0.29
      const h = 0.88
      a.cyl(r, h, 'rusted_steel', 0, h / 2, 0, 20)
      for (const y of [0.2, 0.68]) a.cyl(r + 0.012, 0.035, 'rusted_steel', 0, y, 0, 20)
      a.cyl(r + 0.004, 0.14, 'hazard_stripe', 0, 0.44, 0, 20)
      col(r * 1.8, h, r * 1.8, 0, h / 2, 0, 'rusted_steel')
      break
    }
    case 'cabinet': {
      const w = 0.9
      const h = 1.85
      const d = 0.45
      a.box(w, h, d, 'brushed_metal', 0, h / 2, 0)
      // Two doors with a seam, handles and louvres.
      a.box(0.006, h - 0.1, 0.004, 'rusted_steel', 0, h / 2, d / 2 + 0.002)
      for (const sx of [-1, 1]) {
        a.box(0.02, 0.18, 0.025, 'rusted_steel', sx * 0.05, h * 0.55, d / 2 + 0.012)
        for (let i = 0; i < 4; i++) a.box(0.3, 0.012, 0.01, 'rusted_steel', sx * 0.22, h - 0.2 - i * 0.04, d / 2 + 0.005)
      }
      col(w, h, d, 0, h / 2, 0, 'brushed_metal')
      break
    }
    case 'table': {
      const w = 1.4
      const d = 0.75
      const h = 0.76
      a.box(w, 0.04, d, 'aged_wood', 0, h - 0.02, 0)
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) a.box(0.045, h - 0.04, 0.045, 'brushed_metal', sx * (w / 2 - 0.06), (h - 0.04) / 2, sz * (d / 2 - 0.06))
      a.box(w - 0.14, 0.06, 0.02, 'brushed_metal', 0, h - 0.08, d / 2 - 0.06)
      col(w, h, d, 0, h / 2, 0, 'aged_wood')
      break
    }
    case 'chair': {
      const s = 0.44
      a.box(s, 0.03, s, 'aged_wood', 0, 0.45, 0)
      a.box(s, 0.36, 0.025, 'aged_wood', 0, 0.68, -s / 2 + 0.012)
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) a.box(0.025, 0.45, 0.025, 'brushed_metal', sx * (s / 2 - 0.03), 0.225, sz * (s / 2 - 0.03))
      for (const sx of [-1, 1]) a.box(0.025, 0.4, 0.025, 'brushed_metal', sx * (s / 2 - 0.03), 0.66, -s / 2 + 0.03)
      col(s, 0.9, s, 0, 0.45, 0, 'aged_wood')
      break
    }
    case 'pipe': {
      const len = spec.length ?? 3
      const r = spec.radius ?? 0.08
      // Runs along local X at the given height (y is the pipe center).
      a.cyl(r, len, 'rusted_steel', 0, 0, 0, 16).rotation.z = Math.PI / 2
      const flanges = Math.max(2, Math.round(len / 1.5) + 1)
      for (let i = 0; i < flanges; i++) {
        const fx = -len / 2 + (i / (flanges - 1)) * len
        a.cyl(r * 1.45, 0.04, 'brushed_metal', fx, 0, 0, 16).rotation.z = Math.PI / 2
      }
      col(len, r * 2, r * 2, 0, 0, 0, 'rusted_steel')
      break
    }
    case 'vent': {
      // Wall grille: frame + angled louvres (local +Z faces out of the wall).
      const w = 0.6
      const h = 0.4
      a.box(w, 0.03, 0.04, 'brushed_metal', 0, h / 2, 0.02)
      a.box(w, 0.03, 0.04, 'brushed_metal', 0, -h / 2, 0.02)
      a.box(0.03, h, 0.04, 'brushed_metal', -w / 2, 0, 0.02)
      a.box(0.03, h, 0.04, 'brushed_metal', w / 2, 0, 0.02)
      for (let i = 0; i < 7; i++) {
        const slat = a.box(w - 0.04, 0.045, 0.006, 'brushed_metal', 0, -h / 2 + 0.04 + i * 0.053, 0.02)
        slat.rotation.x = -0.6
      }
      a.box(w - 0.04, h - 0.04, 0.005, 'concrete_grime', 0, 0, -0.01)
      col(w, h, 0.05, 0, 0, 0.02, 'brushed_metal')
      break
    }
    case 'fusebox': {
      interactive = true
      const w = 0.42
      const h = 0.56
      const d = 0.16
      a.box(w, h, d, 'brushed_metal', 0, 0, d / 2)
      // Fuse rows inside (visible when open).
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 4; c++) a.cyl(0.018, 0.07, 'cardboard_paper', -0.13 + c * 0.087, 0.14 - r * 0.13, d + 0.002, 10).rotation.x = Math.PI / 2
      const hinge = new THREE.Group()
      hinge.position.set(-w / 2, 0, d + 0.012)
      a.group.add(hinge)
      a.box(w, h, 0.014, 'hazard_stripe', w / 2, 0, 0, hinge)
      a.box(0.02, 0.07, 0.02, 'rusted_steel', w - 0.04, 0, 0.012, hinge)
      col(w, h, d, 0, 0, d / 2, 'brushed_metal')
      const sp = { value: 0, vel: 0, target: 0 }
      animate = (dt) => {
        let rem = Math.min(dt, 0.1)
        while (rem > 1e-6) {
          const s = Math.min(rem, 1 / 120)
          sp.vel += (-36 * (sp.value - sp.target) - 2 * 0.55 * 6 * sp.vel) * s
          sp.value += sp.vel * s
          rem -= s
        }
        hinge.rotation.y = -Math.max(0, Math.min(1.05, sp.value)) * 1.9
      }
      const at = a.world(0, 0, d + 0.05)
      const setOpen = (v: boolean): void => {
        if (v === state.open) return
        state.open = v
        sp.target = v ? 1 : 0
        ctx.sounds?.play(v ? 'ui_switch' : 'ui_locked', { at, variant: 1, gain: 0.7 })
        ctx.bus?.fire(id, v ? 'OnOpen' : 'OnClose', undefined, 'player')
      }
      ctx.interactions?.add({
        id,
        x: at.x,
        y: at.y,
        z: at.z,
        r: 0.25,
        range: 1.9,
        prompt: spec.prompt ?? 'Open panel',
        requiresItem: spec.requiresItem,
        onUse: () => setOpen(!state.open),
      })
      ctx.bus?.register({
        id,
        tags: ['fusebox'],
        actions: { Open: () => setOpen(true), Close: () => setOpen(false), Toggle: () => setOpen(!state.open) },
      })
      break
    }
    case 'keycard':
    case 'clipboard': {
      interactive = true
      const card = kind === 'keycard'
      if (card) {
        const body = a.own(m.instance('brushed_metal', { color: spec.color ?? 0x4f86c6 }))
        a.box(0.086, 0.004, 0.054, body, 0, 0.002, 0)
        const chip = a.own(m.instance('emissive_tube', { emissiveIntensity: 1.2 }))
        chip.emissive.set(spec.color ?? 0x7fb4ff)
        a.box(0.07, 0.0012, 0.008, chip, 0, 0.0045, -0.016)
      } else {
        a.box(0.23, 0.006, 0.32, 'cardboard_paper', 0, 0.003, 0)
        a.box(0.21, 0.002, 0.28, 'plaster_aged', 0, 0.007, 0.01)
        a.box(0.09, 0.012, 0.03, 'brushed_metal', 0, 0.01, -0.145)
      }
      const item = spec.item ?? kind
      const at = a.world(0, 0.03, 0)
      const collect = (): void => {
        if (state.collected) return
        state.collected = true
        a.group.visible = false
        const inv = ctx.inventory
        if (inv) {
          if (!inv.getDef(item)) {
            inv.define({ id: item, name: card ? 'Keycard' : 'Clipboard', category: card ? 'key' : 'document' })
          }
          inv.add(item, spec.count ?? 1)
          if (spec.document) inv.addDocument({ id: `${id}_doc`, title: spec.document.title, body: spec.document.body })
        }
        ctx.sounds?.play('ui_pickup', { at })
        ctx.interactions?.setEnabled(id, false)
        spec.onPickup?.(item)
        ctx.bus?.fire(id, 'OnPickup', item, 'player')
      }
      ctx.interactions?.add({
        id,
        x: at.x,
        y: at.y,
        z: at.z,
        r: card ? 0.12 : 0.2,
        range: 1.8,
        prompt: spec.prompt ?? (card ? 'Take keycard' : 'Take clipboard'),
        once: true,
        onUse: collect,
      })
      ctx.bus?.register({
        id,
        tags: ['pickup', kind],
        actions: {
          Hide: () => {
            a.group.visible = false
            ctx.interactions?.setEnabled(id, false)
          },
          Show: () => {
            if (state.collected) return
            a.group.visible = true
            ctx.interactions?.setEnabled(id, true)
          },
          Collect: collect,
        },
      })
      break
    }
    default:
      throw new Error(`wfe: unknown prop kind '${kind as string}'`)
  }

  a.group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.userData.prefab = id
  })

  return {
    id,
    kind,
    group: a.group,
    colliders: a.colliders,
    interactive,
    state,
    update(dt: number) {
      if (animate) animate(dt)
    },
    dispose() {
      a.dispose()
    },
  }
}

// ============================================================================================ kit

/** Convenience collection: shared context, one `update(dt)` for every prefab it created. */
export class PrefabKit {
  readonly ctx: PrefabContext
  readonly items: PrefabHandle[] = []

  constructor(ctx: PrefabContext) {
    this.ctx = ctx
  }

  door(spec: DoorSpec): DoorHandle {
    return this.track(createDoor(this.ctx, spec))
  }

  light(spec: LightFixtureSpec): LightFixtureHandle {
    return this.track(createLightFixture(this.ctx, spec))
  }

  switch(spec: SwitchSpec): SwitchHandle {
    return this.track(createSwitch(this.ctx, spec))
  }

  prop(kind: PropKind, spec: PropSpec): PropHandle {
    return this.track(createProp(this.ctx, kind, spec))
  }

  get(id: string): PrefabHandle | undefined {
    for (let i = 0; i < this.items.length; i++) if (this.items[i].id === id) return this.items[i]
    return undefined
  }

  update(dt: number, elapsed = 0): void {
    const list = this.items
    for (let i = 0; i < list.length; i++) list[i].update(dt, elapsed)
  }

  dispose(): void {
    for (const p of this.items) p.dispose()
    this.items.length = 0
  }

  private track<T extends PrefabHandle>(h: T): T {
    this.items.push(h)
    return h
  }
}
