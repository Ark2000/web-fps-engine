import { SpatialWorld, MASK_SOLID, MASK_SIGHT, MASK_PHYSICS } from '../../src/world/SpatialWorld'
import { SceneWriter, Surface, orientation, type Point, type Rotation } from '../../src/runtime/scene'
import { finishLibrary, meshLibrary, type Finishes, type Forms } from './materials'
import { LEVELS, STOREY, type Tier } from './reference'

export interface Shop {
  id: string
  level: number
  entry: Point
  yaw: number
  width: number
  depth: number
  kind: 'fashion' | 'arcade' | 'cinema' | 'jewelry' | 'food' | 'retail'
}
export interface Lift {
  x: number
  z: number
  parts: [number, number][]
  left: number
  right: number
}
export interface Escalator {
  x: number
  base: number
  speed: number
  steps: number[]
}
export interface Marker {
  id: 'relay' | 'key' | 'exit'
  position: Point
  lamp: number
}

export const SOLID = MASK_SOLID | MASK_PHYSICS
export const WALL = SOLID | MASK_SIGHT
export const OCCLUDER = WALL | 16

export class Mall {
  scene: SceneWriter
  world = new SpatialWorld({ cell: 4 })
  lifts: Lift[] = []
  escalators: Escalator[] = []
  shops: Shop[] = []
  markers: Marker[] = []
  emitters: Point[] = []
  productIds: number[] = []
  specials: number[] = []
  animations: number[] = []
  watcher: number[] = []
  credential: number[] = []
  shelves = 0
  fixtures = 0
  carts = 0
  floorArea = 0
  m: Finishes
  g: Forms
  root: Room
  constructor(readonly tier: Tier) {
    this.scene = new SceneWriter(LEVELS[tier].objects + 48000)
    this.m = finishLibrary(this.scene, tier)
    this.g = meshLibrary(this.scene, tier)
    this.root = new Room(this, [0, 0, 0], 0)
  }

  inventory() {
    const s = this.scene
    const open = this.shops.filter((shop) => {
      const [x, y, z] = shop.entry
      for (let step = -8; step <= 10; step++) {
        const t = step * 0.2
        if (this.world.blocked(x + Math.sin(shop.yaw) * t, y, z + Math.cos(shop.yaw) * t)) return false
      }
      return true
    })
    return {
      ...s.inventory(),
      footprint: [200, 150],
      floorArea: this.floorArea,
      floors: { above: 5, below: 2 },
      atriumHeight: 5 * STOREY,
      shops: this.shops.length,
      accessible: open.length,
      escalators: this.escalators.length,
      elevators: this.lifts.length,
      emitters: this.emitters.length,
      animated:
        this.animations.length +
        this.lifts.reduce((n, l) => n + l.parts.length, 0) +
        this.escalators.reduce((n, e) => n + e.steps.length, 0),
      dynamicHandles: s.mobile.length,
      supermarket: {
        products: this.productIds.length,
        shelving: this.shelves,
        carts: this.carts,
        fixtures: this.fixtures,
        meshes: new Set(this.productIds.map((id) => s.data[id * 16 + 7])).size,
        variants: new Set(this.productIds.map((id) => s.data[id * 16 + 13])).size,
      },
    }
  }
}

/** Local +z faces the gallery. Art, collision and interaction markers share the same transform. */
export class Room {
  readonly c: number
  readonly s: number
  readonly m: Finishes
  readonly g: Forms
  constructor(
    readonly mall: Mall,
    readonly origin: Point,
    readonly yaw = 0,
  ) {
    this.c = Math.cos(yaw)
    this.s = Math.sin(yaw)
    this.m = mall.m
    this.g = mall.g
  }
  point(x: number, y: number, z: number): Point {
    return [this.origin[0] + this.c * x + this.s * z, this.origin[1] + y, this.origin[2] - this.s * x + this.c * z]
  }
  local(x: number, y: number, z: number, yaw = 0) {
    return new Room(this.mall, this.point(x, y, z), this.yaw + yaw)
  }
  obj(
    mesh: number,
    mat: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
    tile = 0,
    range = 0,
    ao = 1,
    pitch = 0,
    roll = 0,
  ): number {
    const rot: Rotation | number = pitch || roll ? orientation(this.yaw + yaw, pitch, roll) : this.yaw + yaw
    return this.mall.scene.add(mesh, mat, ...this.point(x, y, z), w, h, d, rot, tile, ao, range)
  }
  block(x: number, y: number, z: number, w: number, h: number, d: number, mask = WALL, yaw = 0) {
    const [px, py, pz] = this.point(x, y, z)
    this.mall.world.addBox({ x: px, y: py, z: pz, w, h, d, mask: mask & WALL, yaw: this.yaw + yaw })
    this.mall.scene.grounding.push({
      x: px,
      y: py - h * 0.5,
      z: pz,
      halfWidth: w / 2,
      halfDepth: d / 2,
      height: h,
      yaw: this.yaw + yaw,
    })
  }
  box(
    mat: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mask = 0,
    yaw = 0,
    tile = 0,
    range = 0,
    ao = 1,
  ) {
    const scene = this.mall.scene
    const glass = scene.materials[mat].surface === Surface.Glass
    const id = this.obj(glass ? scene.bank.glass : scene.bank.box, mat, x, y, z, w, h, d, yaw, tile, range, ao)
    if (mask & WALL) this.block(x, y, z, w, h, d, mask, yaw)
    if (mask & 16 && !glass) scene.occluders.push(id)
    return id
  }
  plate(mat: number, x: number, y: number, z: number, w: number, h: number, tile: number, yaw = 0) {
    return this.obj(this.mall.scene.bank.card, mat, x, y, z, w, h, 0.002, yaw, tile)
  }
  light(x: number, y: number, z: number, color: number, radius: number, intensity = 8, cone = 0, circuit = 0) {
    this.mall.scene.lights.push({ position: this.point(x, y, z), color, radius, intensity, cone, circuit })
  }
  sign(tile: number, x: number, y: number, z: number, w: number, h: number, mat = this.m.sign) {
    this.box(this.m.charcoal, x, y, z - 0.045, w + 0.12, h + 0.12, 0.08)
    this.plate(mat, x, y, z, w, h, tile)
  }
}
