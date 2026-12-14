/**
 * SceneBuilder — declarative Hammer-style brushes, rooms, zones (PVS-lite visibility + atmosphere blending),
 * trigger volumes and `trigger_look`, all wired into `THREE.Scene`, `SpatialWorld` and the `EntityBus`.
 *
 * Brush UVs are generated in world meters (world-aligned, like Hammer's default texture alignment), so a
 * material tiles seamlessly across adjacent brushes and rooms regardless of their size.
 */
import * as THREE from 'three/webgpu'
import { MASK_ALL, MASK_PHYSICS, MASK_SIGHT, MASK_SOLID, type SpatialWorld, type Vec3Like } from '../world/SpatialWorld'
import type { EntityBus } from './EntityBus'

export type Vec3Tuple = readonly [number, number, number]

/** Anything that can hand out materials by name (e.g. `createMaterialLibrary()`). */
export interface MaterialSource {
  get(name: string): THREE.Material
}

export interface BoxSpec {
  id?: string
  /** Center. */
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  yaw?: number
  material?: THREE.Material | string
  /** Acoustic surface tag (defaults to `material.userData.surface`, then the builder default). */
  surface?: string
  /** Register a SpatialWorld collider (default true). */
  collide?: boolean
  mask?: number
  /** Zone group to parent into (for zone visibility culling). */
  zone?: string
  /** Texture meters per UV unit (default builder `uvScale`). */
  uvScale?: number
  castShadow?: boolean
  receiveShadow?: boolean
  /** Visual only for a specific parent instead of the zone/root group. */
  parent?: THREE.Object3D
}

export interface BrushHandle {
  id: string
  mesh: THREE.Mesh
  colliderId: number
  surface: string
  zone: string | null
  min: THREE.Vector3
  max: THREE.Vector3
}

export type WallSide = 'north' | 'south' | 'east' | 'west'

export interface DoorwaySpec {
  wall: WallSide
  /** Offset of the opening center along the wall from the wall center (meters). */
  offset?: number
  width?: number
  height?: number
  /** Optional sill height (windows / pass-throughs), default 0. */
  sill?: number
}

export interface RoomSpec {
  id: string
  /** Floor center X/Z and floor height. */
  x: number
  z: number
  y?: number
  /** Interior width (X), depth (Z), height (Y). */
  w: number
  d: number
  h: number
  wall?: number
  floor?: boolean
  ceiling?: boolean
  walls?: Partial<Record<WallSide, boolean>>
  floorMaterial?: THREE.Material | string
  wallMaterial?: THREE.Material | string
  ceilingMaterial?: THREE.Material | string
  floorSurface?: string
  wallSurface?: string
  ceilingSurface?: string
  doors?: readonly DoorwaySpec[]
  /** Parent into this zone; `true` auto-creates a zone with the room id covering the interior. */
  zone?: string | true | Omit<ZoneSpec, 'id' | 'min' | 'max'>
  uvScale?: number
}

export interface RoomHandle {
  id: string
  group: THREE.Group
  brushes: BrushHandle[]
  min: THREE.Vector3
  max: THREE.Vector3
  /** World-space centers of door openings (bottom center). */
  openings: { wall: WallSide; x: number; y: number; z: number; width: number; height: number }[]
}

export interface ZoneSpec {
  id: string
  min: Vec3Tuple
  max: Vec3Tuple
  ambientColor?: THREE.ColorRepresentation
  ambientIntensity?: number
  fogColor?: THREE.ColorRepresentation
  fogDensity?: number
  /** Reverb send level 0..1 for audio. */
  reverbSend?: number
  /** Zones visible from inside this one (PVS-lite). Omit = everything visible. */
  visibleZones?: readonly string[]
  /** Higher wins when zones overlap (default 0; ties → smaller volume). */
  priority?: number
}

export interface Zone {
  id: string
  min: THREE.Vector3
  max: THREE.Vector3
  group: THREE.Group
  ambientColor: THREE.Color
  ambientIntensity: number
  fogColor: THREE.Color
  fogDensity: number
  reverbSend: number
  visibleZones: Set<string> | null
  priority: number
  volume: number
}

/** Smoothly blended zone parameters (read each frame by `Atmosphere.applyZoneBlend` / audio). */
export interface ZoneBlendState {
  ambientColor: THREE.Color
  ambientIntensity: number
  fogColor: THREE.Color
  fogDensity: number
  reverbSend: number
}

export interface TriggerSpec {
  id: string
  min: Vec3Tuple
  max: Vec3Tuple
  /** `once` = trigger_once (fires then removes itself), `multiple` = trigger_multiple. */
  mode?: 'once' | 'multiple'
  /** Re-arm delay for `multiple` after an OnEnter (default 0). */
  wait?: number
  enabled?: boolean
  tags?: readonly string[]
  onEnter?: () => void
  onExit?: () => void
}

export interface Trigger {
  id: string
  min: THREE.Vector3
  max: THREE.Vector3
  mode: 'once' | 'multiple'
  wait: number
  enabled: boolean
  inside: boolean
  cooldown: number
  fired: number
  onEnter?: () => void
  onExit?: () => void
}

export interface LookTriggerSpec {
  id: string
  target: Vec3Like | Vec3Tuple
  /** Max distance from eye (default 12). */
  range?: number
  /** Cone half-angle in degrees (default 10). */
  angle?: number
  /** Seconds the player must keep looking (default 0.5). */
  dwell?: number
  /** Fire once (default true). */
  once?: boolean
  /** Require an unobstructed sight line through the SpatialWorld (default true). */
  requireLOS?: boolean
  enabled?: boolean
  onTrigger?: () => void
}

export interface LookTrigger {
  id: string
  target: THREE.Vector3
  range: number
  cosAngle: number
  dwell: number
  once: boolean
  requireLOS: boolean
  enabled: boolean
  timer: number
  looking: boolean
  fired: number
  onTrigger?: () => void
}

export interface SceneBuilderOptions {
  scene: THREE.Object3D
  world?: SpatialWorld
  bus?: EntityBus
  materials?: MaterialSource
  /** Meters per UV unit for generated brush UVs (default 1: 1 UV = 1 m). */
  uvScale?: number
  defaultSurface?: string
  defaultMaterial?: THREE.Material
  /** Player height used for trigger overlap below the eye (default 1.6). */
  playerHeight?: number
  /** Zone blend rate (1/s, default 2.5). */
  blendRate?: number
  /** Defaults used for zones that omit a field (and when outside all zones). */
  zoneDefaults?: {
    ambientColor?: THREE.ColorRepresentation
    ambientIntensity?: number
    fogColor?: THREE.ColorRepresentation
    fogDensity?: number
    reverbSend?: number
  }
  shadows?: boolean
  onZoneChange?: (to: Zone | null, from: Zone | null) => void
}

const BRUSH_MASK = MASK_SOLID | MASK_SIGHT | MASK_PHYSICS
const _down = { x: 0, y: -1, z: 0 }
const _hit = { t: 0, colliderId: -1, x: 0, y: 0, z: 0 }
const _v = new THREE.Vector3()

/**
 * Rewrite a geometry's UVs as world-aligned planar projections (dominant normal axis), in meters / `scale`.
 * `offset` is the geometry's world translation (for seamless tiling across separate meshes).
 */
export function applyWorldUVs(
  geo: THREE.BufferGeometry,
  scale = 1,
  offset: Vec3Like = { x: 0, y: 0, z: 0 },
  yaw = 0,
): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const nor = geo.getAttribute('normal') as THREE.BufferAttribute | undefined
  if (!nor) geo.computeVertexNormals()
  const n = geo.getAttribute('normal') as THREE.BufferAttribute
  const count = pos.count
  const uv = new Float32Array(count * 2)
  const inv = 1 / scale
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  for (let i = 0; i < count; i++) {
    const lx = pos.getX(i)
    const ly = pos.getY(i)
    const lz = pos.getZ(i)
    // World position (rotate local about Y, then translate).
    const wx = lx * c + lz * s + offset.x
    const wy = ly + offset.y
    const wz = -lx * s + lz * c + offset.z
    const nx = Math.abs(n.getX(i))
    const ny = Math.abs(n.getY(i))
    const nz = Math.abs(n.getZ(i))
    let u: number
    let v: number
    if (ny >= nx && ny >= nz) {
      u = wx
      v = -wz
    } else if (nx >= nz) {
      // Walls facing ±X (in local space): tile along local Z projected into world.
      u = yaw === 0 ? wz : lz + offset.x * s + offset.z * c
      v = wy
    } else {
      u = yaw === 0 ? wx : lx + offset.x * c - offset.z * s
      v = wy
    }
    uv[i * 2] = u * inv
    uv[i * 2 + 1] = v * inv
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return geo
}

/** Box geometry with world-meter UVs. */
export function createBrushGeometry(w: number, h: number, d: number, scale = 1, offset?: Vec3Like, yaw = 0): THREE.BufferGeometry {
  return applyWorldUVs(new THREE.BoxGeometry(w, h, d), scale, offset, yaw)
}

export class SceneBuilder {
  readonly root: THREE.Object3D
  readonly world: SpatialWorld | null
  readonly bus: EntityBus | null
  readonly brushes: BrushHandle[] = []
  readonly rooms = new Map<string, RoomHandle>()
  readonly zones = new Map<string, Zone>()
  readonly triggers = new Map<string, Trigger>()
  readonly lookTriggers = new Map<string, LookTrigger>()
  readonly blend: ZoneBlendState
  currentZone: Zone | null = null
  onZoneChange: SceneBuilderOptions['onZoneChange']

  private readonly materials: MaterialSource | null
  private readonly uvScale: number
  private readonly defaultSurface: string
  private readonly defaultMaterial: THREE.Material
  private readonly playerHeight: number
  private readonly blendRate: number
  private readonly shadows: boolean
  private readonly fallback: Omit<Zone, 'id' | 'min' | 'max' | 'group' | 'visibleZones' | 'priority' | 'volume'>
  private readonly surfaceByCollider = new Map<number, string>()
  private readonly ownedGeometries: THREE.BufferGeometry[] = []
  private readonly zoneList: Zone[] = []
  private readonly triggerList: Trigger[] = []
  private readonly lookList: LookTrigger[] = []
  private autoId = 0

  constructor(o: SceneBuilderOptions) {
    this.root = o.scene
    this.world = o.world ?? null
    this.bus = o.bus ?? null
    this.materials = o.materials ?? null
    this.uvScale = o.uvScale ?? 1
    this.defaultSurface = o.defaultSurface ?? 'concrete'
    this.defaultMaterial = o.defaultMaterial ?? new THREE.MeshStandardNodeMaterial({ color: 0x808080, roughness: 0.9 })
    this.playerHeight = o.playerHeight ?? 1.6
    this.blendRate = o.blendRate ?? 2.5
    this.shadows = o.shadows ?? false
    this.onZoneChange = o.onZoneChange
    const zd = o.zoneDefaults ?? {}
    this.fallback = {
      ambientColor: new THREE.Color(zd.ambientColor ?? 0x404650),
      ambientIntensity: zd.ambientIntensity ?? 0.35,
      fogColor: new THREE.Color(zd.fogColor ?? 0x0b0d10),
      fogDensity: zd.fogDensity ?? 0.02,
      reverbSend: zd.reverbSend ?? 0.2,
    }
    this.blend = {
      ambientColor: this.fallback.ambientColor.clone(),
      ambientIntensity: this.fallback.ambientIntensity,
      fogColor: this.fallback.fogColor.clone(),
      fogDensity: this.fallback.fogDensity,
      reverbSend: this.fallback.reverbSend,
    }
  }

  // ---------------------------------------------------------------------------------------------- brushes

  resolveMaterial(m: THREE.Material | string | undefined): THREE.Material {
    if (!m) return this.defaultMaterial
    if (typeof m !== 'string') return m
    if (!this.materials) throw new Error(`wfe: SceneBuilder has no material source for '${m}'`)
    return this.materials.get(m)
  }

  addBox(spec: BoxSpec): BrushHandle {
    const id = spec.id ?? `brush_${++this.autoId}`
    const yaw = spec.yaw ?? 0
    const mat = this.resolveMaterial(spec.material)
    const surface = spec.surface ?? (mat.userData?.surface as string | undefined) ?? this.defaultSurface
    const geo = createBrushGeometry(spec.w, spec.h, spec.d, spec.uvScale ?? this.uvScale, spec, yaw)
    this.ownedGeometries.push(geo)
    const mesh = new THREE.Mesh(geo, mat)
    mesh.name = id
    mesh.position.set(spec.x, spec.y, spec.z)
    mesh.rotation.y = yaw
    mesh.castShadow = spec.castShadow ?? this.shadows
    mesh.receiveShadow = spec.receiveShadow ?? this.shadows
    mesh.userData.surface = surface
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()

    const parent = spec.parent ?? (spec.zone ? this.zoneGroup(spec.zone) : this.root)
    parent.add(mesh)

    let colliderId = -1
    if (this.world && spec.collide !== false) {
      colliderId = this.world.addBox({
        x: spec.x,
        y: spec.y,
        z: spec.z,
        w: spec.w,
        h: spec.h,
        d: spec.d,
        yaw,
        mask: spec.mask ?? BRUSH_MASK,
        tag: surface,
      })
      this.surfaceByCollider.set(colliderId, surface)
    }
    const c = Math.abs(Math.cos(yaw))
    const s = Math.abs(Math.sin(yaw))
    const ex = (c * spec.w + s * spec.d) * 0.5
    const ez = (s * spec.w + c * spec.d) * 0.5
    const b: BrushHandle = {
      id,
      mesh,
      colliderId,
      surface,
      zone: spec.zone ?? null,
      min: new THREE.Vector3(spec.x - ex, spec.y - spec.h * 0.5, spec.z - ez),
      max: new THREE.Vector3(spec.x + ex, spec.y + spec.h * 0.5, spec.z + ez),
    }
    this.brushes.push(b)
    return b
  }

  /** Build floor, ceiling and four walls (with doorway cut-outs) around an interior volume. */
  addRoom(spec: RoomSpec): RoomHandle {
    const t = spec.wall ?? 0.2
    const y0 = spec.y ?? 0
    const { x, z, w, d, h } = spec
    let zoneId: string | undefined
    if (spec.zone === true || (typeof spec.zone === 'object' && spec.zone)) {
      const extra = spec.zone === true ? {} : spec.zone
      this.addZone({
        ...extra,
        id: spec.id,
        min: [x - w / 2, y0, z - d / 2],
        max: [x + w / 2, y0 + h, z + d / 2],
      })
      zoneId = spec.id
    } else if (typeof spec.zone === 'string') {
      zoneId = spec.zone
    }

    const group = new THREE.Group()
    group.name = `room:${spec.id}`
    ;(zoneId ? this.zoneGroup(zoneId) : this.root).add(group)
    const uvScale = spec.uvScale ?? this.uvScale
    const brushes: BrushHandle[] = []
    const add = (sub: string, bx: number, by: number, bz: number, bw: number, bh: number, bd: number, mat: THREE.Material | string | undefined, surface?: string): void => {
      if (bw <= 1e-4 || bh <= 1e-4 || bd <= 1e-4) return
      brushes.push(
        this.addBox({
          id: `${spec.id}:${sub}`,
          x: bx,
          y: by,
          z: bz,
          w: bw,
          h: bh,
          d: bd,
          material: mat,
          surface,
          zone: zoneId,
          parent: group,
          uvScale,
        }),
      )
    }

    if (spec.floor !== false) add('floor', x, y0 - t / 2, z, w + 2 * t, t, d + 2 * t, spec.floorMaterial ?? spec.wallMaterial, spec.floorSurface)
    if (spec.ceiling !== false)
      add('ceiling', x, y0 + h + t / 2, z, w + 2 * t, t, d + 2 * t, spec.ceilingMaterial ?? spec.wallMaterial, spec.ceilingSurface)

    const openings: RoomHandle['openings'] = []
    const sides: WallSide[] = ['north', 'south', 'east', 'west']
    for (const side of sides) {
      if (spec.walls && spec.walls[side] === false) continue
      const alongX = side === 'north' || side === 'south'
      const len = alongX ? w + 2 * t : d
      const cx = alongX ? x : side === 'east' ? x + w / 2 + t / 2 : x - w / 2 - t / 2
      const cz = alongX ? (side === 'north' ? z - d / 2 - t / 2 : z + d / 2 + t / 2) : z
      const doors = (spec.doors ?? []).filter((o) => o.wall === side).map((o) => ({
        c: o.offset ?? 0,
        hw: (o.width ?? 1.2) / 2,
        top: Math.min(h, (o.sill ?? 0) + (o.height ?? 2.2)),
        sill: o.sill ?? 0,
      }))
      doors.sort((a, b) => a.c - b.c)
      let cursor = -len / 2
      let seg = 0
      const piece = (a: number, b: number, ya: number, yb: number): void => {
        const mid = (a + b) / 2
        const px = alongX ? cx + mid : cx
        const pz = alongX ? cz : cz + mid
        add(
          `${side}_${seg++}`,
          px,
          y0 + (ya + yb) / 2,
          pz,
          alongX ? b - a : t,
          yb - ya,
          alongX ? t : b - a,
          spec.wallMaterial,
          spec.wallSurface,
        )
      }
      for (const o of doors) {
        const a = Math.max(-len / 2, o.c - o.hw)
        const b = Math.min(len / 2, o.c + o.hw)
        if (a > cursor) piece(cursor, a, 0, h)
        if (o.top < h) piece(a, b, o.top, h) // lintel
        if (o.sill > 0) piece(a, b, 0, o.sill)
        openings.push({
          wall: side,
          x: alongX ? cx + o.c : cx,
          y: y0 + o.sill,
          z: alongX ? cz : cz + o.c,
          width: b - a,
          height: o.top - o.sill,
        })
        cursor = Math.max(cursor, b)
      }
      if (cursor < len / 2) piece(cursor, len / 2, 0, h)
    }

    const room: RoomHandle = {
      id: spec.id,
      group,
      brushes,
      min: new THREE.Vector3(x - w / 2, y0, z - d / 2),
      max: new THREE.Vector3(x + w / 2, y0 + h, z + d / 2),
      openings,
    }
    this.rooms.set(spec.id, room)
    return room
  }

  // ---------------------------------------------------------------------------------------------- zones

  addZone(spec: ZoneSpec): Zone {
    const existing = this.zones.get(spec.id)
    const group = existing?.group ?? new THREE.Group()
    group.name = `zone:${spec.id}`
    if (!group.parent) this.root.add(group)
    const f = this.fallback
    const min = new THREE.Vector3(Math.min(spec.min[0], spec.max[0]), Math.min(spec.min[1], spec.max[1]), Math.min(spec.min[2], spec.max[2]))
    const max = new THREE.Vector3(Math.max(spec.min[0], spec.max[0]), Math.max(spec.min[1], spec.max[1]), Math.max(spec.min[2], spec.max[2]))
    const zone: Zone = {
      id: spec.id,
      min,
      max,
      group,
      ambientColor: new THREE.Color(spec.ambientColor ?? f.ambientColor),
      ambientIntensity: spec.ambientIntensity ?? f.ambientIntensity,
      fogColor: new THREE.Color(spec.fogColor ?? f.fogColor),
      fogDensity: spec.fogDensity ?? f.fogDensity,
      reverbSend: spec.reverbSend ?? f.reverbSend,
      visibleZones: spec.visibleZones ? new Set(spec.visibleZones) : null,
      priority: spec.priority ?? 0,
      volume: (max.x - min.x) * (max.y - min.y) * (max.z - min.z),
    }
    this.zones.set(spec.id, zone)
    const i = this.zoneList.findIndex((z) => z.id === spec.id)
    if (i >= 0) this.zoneList[i] = zone
    else this.zoneList.push(zone)
    if (this.bus) {
      this.bus.register({
        id: spec.id,
        tags: ['zone'],
        actions: {
          Show: () => (zone.group.visible = true),
          Hide: () => (zone.group.visible = false),
        },
      })
    }
    return zone
  }

  /** Get (creating lazily) the group that holds a zone's geometry. */
  zoneGroup(id: string): THREE.Group {
    const z = this.zones.get(id)
    if (z) return z.group
    // Zone referenced before definition: create a placeholder group; addZone() adopts it.
    const g = new THREE.Group()
    g.name = `zone:${id}`
    this.root.add(g)
    const placeholder: Zone = {
      id,
      min: new THREE.Vector3(1, 1, 1),
      max: new THREE.Vector3(-1, -1, -1),
      group: g,
      ambientColor: this.fallback.ambientColor.clone(),
      ambientIntensity: this.fallback.ambientIntensity,
      fogColor: this.fallback.fogColor.clone(),
      fogDensity: this.fallback.fogDensity,
      reverbSend: this.fallback.reverbSend,
      visibleZones: null,
      priority: -1e9,
      volume: 0,
    }
    this.zones.set(id, placeholder)
    return g
  }

  /** Zone containing a point (highest priority, then smallest volume). */
  zoneAt(x: number, y: number, z: number): Zone | null {
    let best: Zone | null = null
    for (let i = 0; i < this.zoneList.length; i++) {
      const zn = this.zoneList[i]
      if (x < zn.min.x || x > zn.max.x || y < zn.min.y || y > zn.max.y || z < zn.min.z || z > zn.max.z) continue
      if (!best || zn.priority > best.priority || (zn.priority === best.priority && zn.volume < best.volume)) best = zn
    }
    return best
  }

  /** Apply PVS-lite visibility for a zone (null = show everything). */
  applyVisibility(zone: Zone | null): void {
    for (const zn of this.zones.values()) {
      zn.group.visible = !zone || !zone.visibleZones || zn.id === zone.id || zone.visibleZones.has(zn.id)
    }
  }

  // ---------------------------------------------------------------------------------------------- triggers

  addTrigger(spec: TriggerSpec): Trigger {
    const tr: Trigger = {
      id: spec.id,
      min: new THREE.Vector3(Math.min(spec.min[0], spec.max[0]), Math.min(spec.min[1], spec.max[1]), Math.min(spec.min[2], spec.max[2])),
      max: new THREE.Vector3(Math.max(spec.min[0], spec.max[0]), Math.max(spec.min[1], spec.max[1]), Math.max(spec.min[2], spec.max[2])),
      mode: spec.mode ?? 'once',
      wait: spec.wait ?? 0,
      enabled: spec.enabled ?? true,
      inside: false,
      cooldown: 0,
      fired: 0,
      onEnter: spec.onEnter,
      onExit: spec.onExit,
    }
    this.triggers.set(tr.id, tr)
    this.triggerList.push(tr)
    this.bus?.register({
      id: tr.id,
      tags: spec.tags ?? ['trigger'],
      actions: {
        Enable: () => (tr.enabled = true),
        Disable: () => {
          tr.enabled = false
          tr.inside = false
        },
        Toggle: () => (tr.enabled = !tr.enabled),
      },
    })
    return tr
  }

  addLookTrigger(spec: LookTriggerSpec): LookTrigger {
    const t = spec.target
    const target = Array.isArray(t)
      ? new THREE.Vector3(t[0], t[1], t[2])
      : new THREE.Vector3((t as Vec3Like).x, (t as Vec3Like).y, (t as Vec3Like).z)
    const lt: LookTrigger = {
      id: spec.id,
      target,
      range: spec.range ?? 12,
      cosAngle: Math.cos(((spec.angle ?? 10) * Math.PI) / 180),
      dwell: spec.dwell ?? 0.5,
      once: spec.once ?? true,
      requireLOS: spec.requireLOS ?? true,
      enabled: spec.enabled ?? true,
      timer: 0,
      looking: false,
      fired: 0,
      onTrigger: spec.onTrigger,
    }
    this.lookTriggers.set(lt.id, lt)
    this.lookList.push(lt)
    this.bus?.register({
      id: lt.id,
      tags: ['trigger_look'],
      actions: {
        Enable: () => (lt.enabled = true),
        Disable: () => {
          lt.enabled = false
          lt.timer = 0
        },
      },
    })
    return lt
  }

  // ---------------------------------------------------------------------------------------------- per-frame

  /**
   * Track the player: zone membership + visibility + atmosphere blending, volume triggers, look triggers.
   * `eye` is the camera position; `forward` (unit) enables `trigger_look`. Zero allocations.
   */
  update(dt: number, eye: Vec3Like, forward?: Vec3Like): void {
    // Zones (sticky: keep the last zone while in gaps between volumes).
    const zn = this.zoneAt(eye.x, eye.y - 0.05, eye.z) ?? this.zoneAt(eye.x, eye.y - this.playerHeight + 0.05, eye.z)
    if (zn && zn !== this.currentZone) {
      const from = this.currentZone
      this.currentZone = zn
      this.applyVisibility(zn)
      if (this.bus) {
        if (from) this.bus.fire(from.id, 'OnPlayerExit', undefined, 'player')
        this.bus.fire(zn.id, 'OnPlayerEnter', undefined, 'player')
      }
      this.onZoneChange?.(zn, from)
    }
    const src = this.currentZone ?? this.fallback
    const k = 1 - Math.exp(-this.blendRate * Math.max(0, dt))
    const b = this.blend
    b.ambientColor.lerp(src.ambientColor, k)
    b.fogColor.lerp(src.fogColor, k)
    b.ambientIntensity += (src.ambientIntensity - b.ambientIntensity) * k
    b.fogDensity += (src.fogDensity - b.fogDensity) * k
    b.reverbSend += (src.reverbSend - b.reverbSend) * k

    // Volume triggers: player column [eye - height, eye].
    const feet = eye.y - this.playerHeight
    for (let i = 0; i < this.triggerList.length; i++) {
      const t = this.triggerList[i]
      if (t.cooldown > 0) t.cooldown -= dt
      if (!t.enabled) continue
      const inside =
        eye.x >= t.min.x && eye.x <= t.max.x && eye.z >= t.min.z && eye.z <= t.max.z && eye.y >= t.min.y && feet <= t.max.y
      if (inside && !t.inside) {
        if (t.cooldown > 0) continue
        t.inside = true
        t.fired++
        t.onEnter?.()
        if (this.bus) {
          this.bus.fire(t.id, 'OnEnter', undefined, 'player')
          this.bus.fire(t.id, 'OnTrigger', undefined, 'player')
        }
        if (t.mode === 'once') {
          t.enabled = false
          t.inside = false
        } else t.cooldown = t.wait
      } else if (!inside && t.inside) {
        t.inside = false
        t.onExit?.()
        this.bus?.fire(t.id, 'OnExit', undefined, 'player')
      }
    }

    if (forward) this.updateLook(dt, eye, forward)
  }

  private updateLook(dt: number, eye: Vec3Like, f: Vec3Like): void {
    for (let i = 0; i < this.lookList.length; i++) {
      const lt = this.lookList[i]
      if (!lt.enabled) continue
      const dx = lt.target.x - eye.x
      const dy = lt.target.y - eye.y
      const dz = lt.target.z - eye.z
      const dist = Math.hypot(dx, dy, dz)
      let looking = dist <= lt.range && dist > 1e-4 && (dx * f.x + dy * f.y + dz * f.z) / dist >= lt.cosAngle
      if (looking && lt.requireLOS && this.world) looking = this.world.lineOfSight(eye, lt.target, MASK_SIGHT, 0.1)
      if (looking) {
        if (!lt.looking) this.bus?.fire(lt.id, 'OnStartLook', undefined, 'player')
        lt.timer += dt
        if (lt.timer >= lt.dwell) {
          lt.fired++
          lt.timer = 0
          lt.onTrigger?.()
          this.bus?.fire(lt.id, 'OnTrigger', undefined, 'player')
          if (lt.once) lt.enabled = false
        }
      } else {
        if (lt.looking) this.bus?.fire(lt.id, 'OnEndLook', undefined, 'player')
        lt.timer = 0
      }
      lt.looking = looking && lt.enabled
    }
  }

  // ---------------------------------------------------------------------------------------------- queries

  /** Acoustic surface tag under a point (first brush within 2.5 m below), e.g. for footsteps & impacts. */
  querySurface(x: number, y: number, z: number, maxDrop = 2.5): string {
    _v.set(x, y + 0.05, z)
    if (this.world && this.world.raycast(_v, _down, maxDrop, MASK_ALL, _hit)) {
      const s = this.surfaceByCollider.get(_hit.colliderId) ?? this.world.colliders[_hit.colliderId]?.tag
      if (s) return s
    }
    // Fallback (no SpatialWorld or non-colliding brushes): highest brush top below the point.
    let best = -Infinity
    let surface = this.defaultSurface
    for (let i = 0; i < this.brushes.length; i++) {
      const b = this.brushes[i]
      if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z) continue
      if (b.min.y > y + 0.05 || b.max.y < y - maxDrop) continue
      const top = Math.min(b.max.y, y + 0.05)
      if (top > best) {
        best = top
        surface = b.surface
      }
    }
    return surface
  }

  dispose(): void {
    for (const g of this.ownedGeometries) g.dispose()
    this.ownedGeometries.length = 0
    for (const b of this.brushes) b.mesh.removeFromParent()
    for (const z of this.zones.values()) z.group.removeFromParent()
    this.brushes.length = 0
  }
}
