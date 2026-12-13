import { GeometryBank, Shape } from './geometry'
import type { Footprint } from './occlusion'

/** Four vec4s: sphere, scale and mesh, rotation xyzw, material / atlas / occlusion / detail distance.
 * Handles are indices in authoring order. The GPU page allocator never changes them. */
export const STRIDE = 16
export type Point = [number, number, number]
export type Rotation = [number, number, number, number]
export type Tint = [number, number, number]
export enum Surface {
  Plain,
  Stone,
  Wood,
  Tile,
  Metal,
  Textile,
  Concrete,
  Light,
  Sign,
  Glass,
  Screen,
  Leaf,
  Water,
  Mirror,
  Mark,
  Emergency,
}
export interface Material {
  color: number
  roughness: number
  metal?: number
  emission?: number
  surface?: Surface
  alpha?: number
}
export interface Light {
  position: Point
  radius: number
  color: number
  intensity: number
  cone?: number
  circuit?: number
}
export interface Skylight {
  center: Point
  floor: number
  halfSize: [number, number]
  spacing: [number, number]
  slope: [number, number]
}
export interface Projector {
  lens: Point
  screen: Point
  halfSize: [number, number]
}
export const linear = (c: number): Tint =>
  [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255].map((x) =>
    x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4,
  ) as Tint

export function orientation(yaw = 0, pitch = 0, roll = 0): Rotation {
  const s = Math.sin(yaw / 2),
    c = Math.cos(yaw / 2)
  const p = Math.sin(pitch / 2),
    q = Math.cos(pitch / 2)
  const u = Math.sin(roll / 2),
    v = Math.cos(roll / 2)
  return [p * c * v + q * s * u, q * s * v - p * c * u, q * c * u - p * s * v, q * c * v + p * s * u]
}

export class SceneWriter {
  readonly bank = new GeometryBank()
  readonly materials: Material[] = []
  readonly lights: Light[] = []
  skylight?: Skylight
  readonly projectors: Projector[] = []
  readonly occluders: number[] = []
  readonly grounding: Footprint[] = []
  readonly mobile: number[] = []
  data: Float32Array<ArrayBuffer>
  count = 0
  triangles = 0
  constructor(capacity = 16384) {
    this.data = new Float32Array(STRIDE * capacity)
  }

  material(m: Material) {
    return this.materials.push(m) - 1
  }

  add(
    mesh: number,
    mat: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rot: number | Rotation = 0,
    tile = 0,
    ao = 1,
    range = 0,
  ): number {
    const id = this.count++
    const n = id * STRIDE
    if (n === this.data.length) {
      const grown = new Float32Array(Math.max(STRIDE, n * 2))
      grown.set(this.data)
      this.data = grown
    }
    const a = this.data
    a[n] = x
    a[n + 1] = y
    a[n + 2] = z
    a[n + 3] = Math.sqrt(w * w + h * h + d * d) * 0.5
    a[n + 4] = w
    a[n + 5] = h
    a[n + 6] = d
    a[n + 7] = mesh
    if (typeof rot === 'number') {
      a[n + 9] = Math.sin(rot / 2)
      a[n + 11] = Math.cos(rot / 2)
    } else a.set(rot, n + 8)
    a[n + 12] = mat
    a[n + 13] = tile
    a[n + 14] = ao
    a[n + 15] = range
    this.triangles += this.bank.meshes[mesh].triangles
    return id
  }

  /** Measured before culling. Count referenced definitions, including the actual indexed triangle lists. */
  inventory() {
    const meshes = new Set<number>(),
      materials = new Set<number>(),
      tiles = new Set<number>()
    const shapes = Array<number>(Shape.Count).fill(0)
    let triangles = 0
    for (let i = 0; i < this.count * STRIDE; i += STRIDE) {
      const mesh = this.data[i + 7],
        mat = this.data[i + 12],
        tile = this.data[i + 13]
      if (
        !this.materials[mat] ||
        !this.bank.meshes[mesh] ||
        !Number.isFinite(this.data[i] + this.data[i + 1] + this.data[i + 2] + this.data[i + 3]) ||
        !(this.data[i + 4] > 0 && this.data[i + 5] > 0 && this.data[i + 6] > 0)
      ) {
        throw new Error(`Invalid instance ${i / STRIDE}`)
      }
      meshes.add(mesh)
      materials.add(mat)
      if (tile) tiles.add(tile)
      shapes[this.bank.meshes[mesh].shape]++
      triangles += this.bank.meshes[mesh].triangles
    }
    return {
      instances: this.count,
      meshes: meshes.size,
      materials: materials.size,
      textureRegions: tiles.size,
      triangles,
      lights: this.lights.length,
      shapes,
    }
  }

  materialTable() {
    return new Float32Array(
      this.materials.flatMap((m) => [
        ...linear(m.color),
        m.roughness,
        m.metal ?? 0,
        m.emission ?? 0,
        m.surface ?? 0,
        m.alpha ?? 1,
      ]),
    )
  }

  meshTable() {
    return new Uint32Array(this.bank.meshes.flatMap((m) => [m.shape, m.first]))
  }
}
