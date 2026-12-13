/** Shared triangle lists. An indirect draw groups meshes by index topology.
 * The instance selects a vertex block, so two bottle silhouettes still share a draw. */
export enum Shape {
  Box,
  Glass,
  Profile,
  Ring,
  Card,
  Low,
  Count,
}
export const SEGMENTS = 16
const RINGS = 9
const TORUS = 48
const TUBE = 8
export type Vertex = [number, number, number, number, number, number, number, number]
export interface Mesh {
  shape: Shape
  first: number
  triangles: number
}
export interface Section {
  y: number
  radius: number
  /** Exponent of a superellipse. 1 is round, 0.2 is a softly bevelled rectangle. */
  curve?: number
  shift?: number
}
export const topologies = [36, 36, SEGMENTS * (RINGS - 2) * 6, TORUS * TUBE * 6, 6, 96]
function grid(indices: number[], columns: number, rows: number, capped = false) {
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      const i = y * (columns + 1) + x
      if (!capped || y > 0) indices.push(i, i + columns + 1, i + 1)
      if (!capped || y < rows - 1) indices.push(i + 1, i + columns + 1, i + columns + 2)
    }
}

export class GeometryBank {
  readonly meshes: Mesh[] = []
  readonly vertices: number[] = []
  readonly indices: number[] = []
  readonly box: number
  readonly glass: number
  readonly card: number
  constructor() {
    const quad = (
      x: number,
      y: number,
      z: number,
      dx: number,
      dy: number,
      dz: number,
      ux: number,
      uy: number,
      uz: number,
    ) => {
      for (const v of [0, 1])
        for (const u of [0, 1]) {
          this.vertices.push(
            (x + dx * (2 * u - 1) + ux * (1 - 2 * v)) / 2,
            (y + dy * (2 * u - 1) + uy * (1 - 2 * v)) / 2,
            (z + dz * (2 * u - 1) + uz * (1 - 2 * v)) / 2,
            x,
            y,
            z,
            u,
            v,
          )
        }
    }
    const boxes = () => {
      for (let f = 0; f < 24; f += 4) this.indices.push(f, f + 2, f + 1, f + 1, f + 2, f + 3)
    }
    this.box = this.add(Shape.Box)
    this.glass = this.add(Shape.Glass)
    quad(0, 0, 1, 1, 0, 0, 0, 1, 0)
    quad(0, 0, -1, -1, 0, 0, 0, 1, 0)
    quad(1, 0, 0, 0, 0, -1, 0, 1, 0)
    quad(-1, 0, 0, 0, 0, 1, 0, 1, 0)
    quad(0, 1, 0, 1, 0, 0, 0, 0, -1)
    quad(0, -1, 0, 1, 0, 0, 0, 0, 1)
    this.card = this.add(Shape.Card)
    for (const v of [0, 1]) for (const u of [0, 1]) this.vertices.push(u - 0.5, 0.5 - v, 0, 0, 0, 1, u, v)
    boxes()
    boxes()
    grid(this.indices, SEGMENTS, RINGS - 1, true)
    grid(this.indices, TORUS, TUBE)
    this.indices.push(0, 2, 1, 1, 2, 3)
    // Reuse the cap and shoulder vertices of the authored silhouette. This preserves
    // the texture seam and approximate outline when reducing 224 triangles to 32.
    const stride = SEGMENTS + 1
    for (let i = 0; i < SEGMENTS; i += 2) {
      const a = stride * 2 + i,
        b = stride * 6 + i
      this.indices.push(i, a, a + 2, a, b, a + 2, a + 2, b, b + 2, b, stride * 8 + i, b + 2)
    }
  }

  private add(shape: Shape) {
    return this.meshes.push({ shape, first: this.vertices.length / 8, triangles: topologies[shape] / 3 }) - 1
  }

  /** Keep an explicit seam for UVs. Normals come from the profile tangent and the ring gradient. */
  profile(rows: Section[]): number {
    if (rows.length !== RINGS) throw new Error(`Expected ${RINGS} profile sections`)
    const id = this.add(Shape.Profile)
    for (let j = 0; j < RINGS; j++) {
      const { y, radius: r, curve = 1, shift = 0 } = rows[j]
      const a = rows[Math.max(0, j - 1)],
        b = rows[Math.min(RINGS - 1, j + 1)]
      const slope = a.radius - b.radius,
        h = b.y - a.y
      const power = (v: number, p: number) => Math.sign(v) * Math.pow(Math.abs(v) < 1e-9 ? 0 : Math.abs(v), p)
      for (let i = 0; i <= SEGMENTS; i++) {
        const angle = (i / SEGMENTS - 0.25) * 2 * Math.PI
        const c = Math.cos(angle),
          s = Math.sin(angle)
        const nx = power(c, 2 - curve) * h,
          nz = power(s, 2 - curve) * h
        const length = Math.hypot(nx, slope, nz) || 1
        this.vertices.push(
          power(c, curve) * r + shift,
          y,
          power(s, curve) * r,
          nx / length,
          slope / length,
          nz / length,
          1 - i / SEGMENTS,
          0.5 - y,
        )
      }
    }
    return id
  }

  ring(tube: number): number {
    const id = this.add(Shape.Ring)
    for (let j = 0; j <= TUBE; j++)
      for (let i = 0; i <= TORUS; i++) {
        const u = i / TORUS,
          v = j / TUBE
        const c = Math.cos(u * 2 * Math.PI),
          s = Math.sin(u * 2 * Math.PI)
        const t = Math.cos(v * 2 * Math.PI),
          b = Math.sin(v * 2 * Math.PI)
        const r = 0.5 - tube + tube * t
        this.vertices.push(c * r, b * 0.5, s * r, c * t, b, s * t, u, v)
      }
    return id
  }
}
