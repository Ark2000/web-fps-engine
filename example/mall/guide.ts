import { NavGraph, type NavNode } from '../../src/plugins/ai/NavGraph'
import type { SpatialWorld, Vec3Like } from '../../src/world/SpatialWorld'

/** Guidance uses the avatar footprint and solid floors, including atrium holes and railing gaps.
 * The graph is built lazily only when a direct approach is blocked and retained for one floor. */
export class Guide {
  private graph?: NavGraph
  private floor = Infinity
  private path: NavNode[] = []
  private key = ''
  private from = { x: Infinity, z: Infinity }
  private next?: Vec3Like
  constructor(private world: SpatialWorld) {}
  private walkable(x: number, y: number, z: number, radius: number) {
    return this.world.heightAt?.(x, z, y) === y && !this.world.blocked(x, y, z, radius)
  }
  private clear(a: Vec3Like, b: Vec3Like) {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 5)
    for (let j = 1; j <= steps; j++) {
      const t = j / steps
      if (!this.walkable(a.x + t * (b.x - a.x), a.y, a.z + t * (b.z - a.z), 0.28)) return false
    }
    return true
  }
  private floorGraph(y: number) {
    if (this.graph && this.floor === y) return this.graph
    const graph = new NavGraph()
    const row = new Int32Array(201).fill(-1)
    const endX = y > 0 ? 85 : y === -6 ? 89 : 99,
      endZ = y > 0 ? 55 : y === -6 ? 59 : 74
    for (let z = -endZ; z <= endZ; z++) {
      let left = -1
      for (let x = -endX; x <= endX; x++) {
        let node = -1
        if (this.walkable(x, y, z, 0.36)) {
          node = graph.addNode(x, y, z)
          const back = row[x + 100]
          if (left >= 0 && this.walkable(x - 0.5, y, z, 0.36)) graph.connect(left, node)
          if (back >= 0 && this.walkable(x, y, z - 0.5, 0.36)) graph.connect(back, node)
        }
        row[x + 100] = left = node
      }
    }
    this.graph = graph
    this.floor = y
    return graph
  }
  waypoint(p: Vec3Like, approach: Vec3Like) {
    if (p.y !== approach.y || Math.hypot(p.x - approach.x, p.z - approach.z) < 0.5) return undefined
    const key = [approach.x, approach.y, approach.z].join(',')
    if (this.key === key && Math.hypot(this.from.x - p.x, this.from.z - p.z) < 0.44) return this.next
    this.from = { x: p.x, z: p.z }
    this.next = undefined
    const changed = this.key !== key
    this.key = key
    if (this.clear(p, approach)) return (this.next = approach)
    if (changed || this.path.length === 0 || !this.path.some((n) => Math.hypot(n.x - p.x, n.z - p.z) < 2)) {
      this.floorGraph(p.y).route(p, approach, undefined, this.path)
    }
    for (let i = this.path.length - 1; i >= 0; i--) {
      const n = this.path[i]
      if (Math.hypot(n.x - p.x, n.z - p.z) < 0.33) continue
      if (this.clear(p, n)) return (this.next = { x: n.x, y: n.y, z: n.z })
    }
    return undefined
  }
}
