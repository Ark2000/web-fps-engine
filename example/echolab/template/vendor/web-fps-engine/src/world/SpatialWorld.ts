import { clamp } from '../core/rng'

export interface Vec3Like {
  x: number
  y: number
  z: number
}

export interface ColliderSpec {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  yaw?: number
  mask?: number
  enabled?: boolean
  tag?: string
}

export interface Collider {
  id: number
  x: number
  y: number
  z: number
  hw: number
  hh: number
  hd: number
  minY: number
  maxY: number
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  cos: number
  sin: number
  rotated: boolean
  mask: number
  enabled: boolean
  tag: string
  stamp: number
}

export interface RayHit {
  t: number
  colliderId: number
  x: number
  y: number
  z: number
}

export interface Interactable {
  id: string
  x: number
  y: number
  z: number
  r: number
  range: number
  hw?: number
  hh?: number
  hd?: number
  yaw?: number
  enabled: boolean
  penalty?: number
  meta?: unknown
}

export interface SpatialWorldOptions {
  cell?: number
  bounds?: [number, number, number, number]
}

export const MASK_SOLID = 1 << 0
export const MASK_SIGHT = 1 << 1
export const MASK_DOOR = 1 << 2
export const MASK_PHYSICS = 1 << 3
export const MASK_ALL = 0xffffffff

/**
 * DOM-free uniform spatial grid supporting AABB and yaw-rotated OBB colliders,
 * circle slide resolution, slab raycast/lineOfSight, and analytic interactable picking.
 * Hot-path queries use generation-stamped deduplication and caller-provided Int32Array buffers.
 */
export class SpatialWorld {
  readonly cell: number
  readonly invCell: number
  readonly bounds: [number, number, number, number] | null
  readonly colliders: Collider[] = []
  readonly uses: Interactable[] = []
  readonly useById = new Map<string, Interactable>()

  heightAt?: (x: number, z: number, prevY: number) => number

  private readonly grid = new Map<number, number[]>()
  private readonly internalQuery = new Int32Array(256)
  private stamp = 0

  constructor(opts: SpatialWorldOptions = {}) {
    this.cell = opts.cell ?? 2
    this.invCell = 1 / this.cell
    this.bounds = opts.bounds ?? null
  }

  private cellKey(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768)
  }

  addBox(spec: ColliderSpec): number {
    const id = this.colliders.length
    const hw = spec.w * 0.5
    const hh = spec.h * 0.5
    const hd = spec.d * 0.5
    const yaw = spec.yaw ?? 0
    const rotated = Math.abs(yaw) > 1e-5
    const cos = rotated ? Math.cos(yaw) : 1
    const sin = rotated ? Math.sin(yaw) : 0
    const ex = rotated ? Math.abs(cos) * hw + Math.abs(sin) * hd : hw
    const ez = rotated ? Math.abs(sin) * hw + Math.abs(cos) * hd : hd

    const col: Collider = {
      id,
      x: spec.x,
      y: spec.y,
      z: spec.z,
      hw,
      hh,
      hd,
      minY: spec.y - hh,
      maxY: spec.y + hh,
      minX: spec.x - ex,
      maxX: spec.x + ex,
      minZ: spec.z - ez,
      maxZ: spec.z + ez,
      cos,
      sin,
      rotated,
      mask: spec.mask ?? (MASK_SOLID | MASK_SIGHT | MASK_PHYSICS),
      enabled: spec.enabled ?? true,
      tag: spec.tag ?? '',
      stamp: 0,
    }
    this.colliders.push(col)
    this.insertIntoGrid(col)
    return id
  }

  addAABB(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mask?: number): number {
    return this.addBox({
      x: (x0 + x1) * 0.5,
      y: (y0 + y1) * 0.5,
      z: (z0 + z1) * 0.5,
      w: Math.abs(x1 - x0),
      h: Math.abs(y1 - y0),
      d: Math.abs(z1 - z0),
      mask,
    })
  }

  private insertIntoGrid(col: Collider): void {
    const x0 = Math.floor(col.minX * this.invCell)
    const x1 = Math.floor(col.maxX * this.invCell)
    const z0 = Math.floor(col.minZ * this.invCell)
    const z1 = Math.floor(col.maxZ * this.invCell)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this.cellKey(cx, cz)
        let bucket = this.grid.get(k)
        if (!bucket) {
          bucket = []
          this.grid.set(k, bucket)
        }
        // Stable insertion order also after an animated collider re-enters
        // an occupied cell. The normal append path is constant-time.
        let index = bucket.length
        while (index > 0 && bucket[index - 1] > col.id) index--
        if (index === bucket.length) bucket.push(col.id)
        else bucket.splice(index, 0, col.id)
      }
    }
  }

  setEnabled(id: number, on: boolean): void {
    const c = this.colliders[id]
    if (c) c.enabled = on
  }

  /** Update an AABB collider's XZ bounds in-place (for sliding doors). */
  updateAABB(id: number, minX: number, maxX: number, minZ: number, maxZ: number): void {
    const c = this.colliders[id]
    if (!c) return
    if (c.minX === minX && c.maxX === maxX && c.minZ === minZ && c.maxZ === maxZ) return
    if (!(minX <= maxX && minZ <= maxZ && Number.isFinite(maxX - minX) && Number.isFinite(maxZ - minZ))) return
    const k = this.invCell
    const x0 = Math.floor(c.minX * k), x1 = Math.floor(c.maxX * k)
    const z0 = Math.floor(c.minZ * k), z1 = Math.floor(c.maxZ * k)
    const moved = x0 !== Math.floor(minX * k) || x1 !== Math.floor(maxX * k)
      || z0 !== Math.floor(minZ * k) || z1 !== Math.floor(maxZ * k)
    if (moved) {
      for (let x = x0; x <= x1; x++) {
        for (let z = z0; z <= z1; z++) {
          const key = this.cellKey(x, z)
          const bucket = this.grid.get(key)
          if (!bucket) continue
          const i = bucket.indexOf(id)
          if (i >= 0) bucket.splice(i, 1)
          if (bucket.length === 0) this.grid.delete(key)
        }
      }
    }
    c.minX = minX
    c.maxX = maxX
    c.minZ = minZ
    c.maxZ = maxZ
    c.x = (minX + maxX) * 0.5
    c.z = (minZ + maxZ) * 0.5
    c.hw = (maxX - minX) * 0.5
    c.hd = (maxZ - minZ) * 0.5
    if (moved) this.insertIntoGrid(c)
  }

  /**
   * Query all enabled colliders whose broadphase AABB overlaps (x±r, z±r) and matches `mask`.
   * Writes collider IDs into `out` and returns the count. Zero allocations.
   */
  query(x: number, z: number, r: number, mask: number, out: Int32Array): number {
    const stamp = ++this.stamp
    const x0 = Math.floor((x - r) * this.invCell)
    const x1 = Math.floor((x + r) * this.invCell)
    const z0 = Math.floor((z - r) * this.invCell)
    const z1 = Math.floor((z + r) * this.invCell)
    const maxOut = out.length
    let count = 0

    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const bucket = this.grid.get(this.cellKey(cx, cz))
        if (!bucket) continue
        for (let i = 0; i < bucket.length; i++) {
          const id = bucket[i]
          const c = this.colliders[id]
          if (c.stamp === stamp) continue
          c.stamp = stamp
          if (!c.enabled || (c.mask & mask) === 0) continue
          if (x + r < c.minX || x - r > c.maxX || z + r < c.minZ || z - r > c.maxZ) continue
          if (count < maxOut) out[count++] = id
        }
      }
    }
    return count
  }

  /** Push a vertical cylinder (p.x, p.z, radius r, y0..y1) out of all overlapping colliders. */
  resolveCircle(
    p: { x: number; z: number },
    r: number,
    y0: number,
    y1: number,
    mask = MASK_SOLID,
    passes = 2,
  ): boolean {
    let hit = false
    for (let pass = 0; pass < passes; pass++) {
      const n = this.query(p.x, p.z, r + 0.05, mask, this.internalQuery)
      for (let i = 0; i < n; i++) {
        const c = this.colliders[this.internalQuery[i]]
        if (c.minY >= y1 || c.maxY <= y0) continue
        const dx = p.x - c.x
        const dz = p.z - c.z
        const lx = c.rotated ? dx * c.cos - dz * c.sin : dx
        const lz = c.rotated ? dx * c.sin + dz * c.cos : dz
        if (Math.abs(lx) > c.hw + r || Math.abs(lz) > c.hd + r) continue

        let mx = lx - clamp(lx, -c.hw, c.hw)
        let mz = lz - clamp(lz, -c.hd, c.hd)
        const l2 = mx * mx + mz * mz
        if (l2 >= r * r) continue

        hit = true
        if (l2 < 1e-9) {
          if (c.hw - Math.abs(lx) < c.hd - Math.abs(lz)) {
            mx = (lx < 0 ? -1 : 1) * (c.hw + r - Math.abs(lx))
            mz = 0
          } else {
            mz = (lz < 0 ? -1 : 1) * (c.hd + r - Math.abs(lz))
            mx = 0
          }
        } else {
          const dist = Math.sqrt(l2)
          const k = (r - dist) / dist
          mx *= k
          mz *= k
        }

        if (c.rotated) {
          p.x += mx * c.cos + mz * c.sin
          p.z += -mx * c.sin + mz * c.cos
        } else {
          p.x += mx
          p.z += mz
        }
      }
    }
    if (this.bounds) {
      p.x = clamp(p.x, this.bounds[0] + r, this.bounds[2] - r)
      p.z = clamp(p.z, this.bounds[1] + r, this.bounds[3] - r)
    }
    return hit
  }

  /** Sub-stepped movement with optional step-height constraint (for stairs/multi-floor). */
  move(
    p: Vec3Like,
    dx: number,
    dz: number,
    r = 0.24,
    height = 1.73,
    mask = MASK_SOLID,
    maxStepY = 0.24,
  ): void {
    const dist = Math.hypot(dx, dz)
    const steps = Math.max(1, Math.ceil(dist / 0.08))
    const sx = dx / steps
    const sz = dz / steps
    for (let i = 0; i < steps; i++) {
      const prevX = p.x
      const prevZ = p.z
      const prevY = p.y
      p.x += sx
      p.z += sz
      this.resolveCircle(p, r, p.y + 0.12, p.y + height, mask, 2)
      if (this.heightAt) {
        const ny = this.heightAt(p.x, p.z, prevY)
        if (Math.abs(ny - prevY) > maxStepY) {
          p.x = prevX
          p.z = prevZ
        } else {
          p.y = ny
        }
      }
    }
  }

  /** Check if a circle overlaps any solid collider (boolean query, no mutation). */
  blocked(x: number, y: number, z: number, r = 0.24, height = 1.73, mask = MASK_SOLID): boolean {
    const n = this.query(x, z, r, mask, this.internalQuery)
    for (let i = 0; i < n; i++) {
      const c = this.colliders[this.internalQuery[i]]
      if (c.minY >= y + height || c.maxY <= y + 0.12) continue
      const dx = x - c.x
      const dz = z - c.z
      const lx = c.rotated ? dx * c.cos - dz * c.sin : dx
      const lz = c.rotated ? dx * c.sin + dz * c.cos : dz
      const mx = lx - clamp(lx, -c.hw, c.hw)
      const mz = lz - clamp(lz, -c.hd, c.hd)
      if (mx * mx + mz * mz < r * r) return true
    }
    return false
  }

  /** Raycast along unit direction `d` up to `maxDist` against all matching colliders. */
  raycast(
    o: Vec3Like,
    d: Vec3Like,
    maxDist: number,
    mask = MASK_SIGHT,
    hitOut?: RayHit,
  ): boolean {
    const ex = o.x + d.x * maxDist
    const ez = o.z + d.z * maxDist
    const midX = (o.x + ex) * 0.5
    const midZ = (o.z + ez) * 0.5
    const rad = Math.hypot(ex - o.x, ez - o.z) * 0.5 + 0.5
    const n = this.query(midX, midZ, rad, mask, this.internalQuery)

    let bestT = maxDist
    let bestId = -1

    for (let i = 0; i < n; i++) {
      const c = this.colliders[this.internalQuery[i]]
      const ox = o.x - c.x
      const oz = o.z - c.z
      const lx = c.rotated ? ox * c.cos - oz * c.sin : ox
      const lz = c.rotated ? ox * c.sin + oz * c.cos : oz
      const dx = c.rotated ? d.x * c.cos - d.z * c.sin : d.x
      const dz = c.rotated ? d.x * c.sin + d.z * c.cos : d.z

      const ix = Math.abs(dx) > 1e-8 ? 1 / dx : 1e8
      const iy = Math.abs(d.y) > 1e-8 ? 1 / d.y : 1e8
      const iz = Math.abs(dz) > 1e-8 ? 1 / dz : 1e8

      const tx0 = (-c.hw - lx) * ix
      const tx1 = (c.hw - lx) * ix
      const ty0 = (c.minY - o.y) * iy
      const ty1 = (c.maxY - o.y) * iy
      const tz0 = (-c.hd - lz) * iz
      const tz1 = (c.hd - lz) * iz

      const tmin = Math.max(0, Math.min(tx0, tx1), Math.min(ty0, ty1), Math.min(tz0, tz1))
      const tmax = Math.min(bestT, Math.max(tx0, tx1), Math.max(ty0, ty1), Math.max(tz0, tz1))
      if (tmin <= tmax && tmin < bestT) {
        bestT = tmin
        bestId = c.id
      }
    }

    if (bestId < 0) return false
    if (hitOut) {
      hitOut.t = bestT
      hitOut.colliderId = bestId
      hitOut.x = o.x + d.x * bestT
      hitOut.y = o.y + d.y * bestT
      hitOut.z = o.z + d.z * bestT
    }
    return true
  }

  lineOfSight(a: Vec3Like, b: Vec3Like, mask = MASK_SIGHT, margin = 0.05): boolean {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dz = b.z - a.z
    const dist = Math.hypot(dx, dy, dz)
    if (dist <= margin) return true
    const inv = 1 / dist
    const dir = { x: dx * inv, y: dy * inv, z: dz * inv }
    return !this.raycast(a, dir, dist - margin, mask)
  }

  addUse(u: Omit<Interactable, 'enabled'> & { enabled?: boolean }): Interactable {
    const item: Interactable = { enabled: true, ...u }
    this.uses.push(item)
    this.useById.set(item.id, item)
    return item
  }

  setUseEnabled(id: string, on: boolean): void {
    const u = this.useById.get(id)
    if (u) u.enabled = on
  }

  /** Analytic ray/cone interactable picking with LOS verification (no Three Raycaster meshes). */
  pick(
    eye: Vec3Like,
    dir: Vec3Like,
    filter?: (u: Interactable) => boolean,
    losMask = MASK_SIGHT,
  ): Interactable | null {
    let best: Interactable | null = null
    let bestScore = 1e9
    const list = this.uses
    for (let i = 0; i < list.length; i++) {
      const u = list[i]
      if (!u.enabled) continue
      if (filter && !filter(u)) continue
      const vx = u.x - eye.x
      const vy = u.y - eye.y
      const vz = u.z - eye.z
      const d = Math.hypot(vx, vy, vz)
      if (d > u.range || d < 0.025) continue
      const along = vx * dir.x + vy * dir.y + vz * dir.z
      if (along < 0.14 * d) continue
      const miss = Math.sqrt(Math.max(0, d * d - along * along))
      if (miss > u.r + d * 0.08) continue
      const score = miss / (0.29 + u.r * 0.36) + d * 0.17 + (u.penalty ?? 0)
      if (score < bestScore) {
        if (losMask !== 0 && !this.lineOfSight(eye, u, losMask, Math.min(0.22, d * 0.25))) continue
        bestScore = score
        best = u
      }
    }
    return best
  }
}
