import type { Vec3Like } from '../../world/SpatialWorld'

export interface NavNode {
  id: number
  x: number
  y: number
  z: number
  neighbors: number[]
  costs: number[]
}

/**
 * Zero-allocation A* navigation graph using preallocated binary heap and generation stamps.
 * Replaces per-query Map/Set allocations in AI pathfinding.
 */
export class NavGraph {
  readonly nodes: NavNode[] = []
  private gScore = new Float32Array(0)
  private fScore = new Float32Array(0)
  private cameFrom = new Int32Array(0)
  private closedStamp = new Uint32Array(0)
  private openStamp = new Uint32Array(0)
  private heap = new Int32Array(0)
  private heapPos = new Int32Array(0)
  private stamp = 0

  addNode(x: number, y: number, z: number): number {
    const id = this.nodes.length
    this.nodes.push({ id, x, y, z, neighbors: [], costs: [] })
    return id
  }

  connect(a: number, b: number, bidirectional = true): void {
    const na = this.nodes[a]
    const nb = this.nodes[b]
    if (!na || !nb) return
    const cost = Math.hypot(nb.x - na.x, nb.y - na.y, nb.z - na.z)
    if (!na.neighbors.includes(b)) {
      na.neighbors.push(b)
      na.costs.push(cost)
    }
    if (bidirectional && !nb.neighbors.includes(a)) {
      nb.neighbors.push(a)
      nb.costs.push(cost)
    }
  }

  private ensureScratch(): void {
    const n = this.nodes.length
    if (this.gScore.length >= n) return
    const cap = Math.max(64, n * 2)
    this.gScore = new Float32Array(cap)
    this.fScore = new Float32Array(cap)
    this.cameFrom = new Int32Array(cap)
    this.closedStamp = new Uint32Array(cap)
    this.openStamp = new Uint32Array(cap)
    this.heap = new Int32Array(cap)
    this.heapPos = new Int32Array(cap)
  }

  nearest(p: Vec3Like, allow?: (node: NavNode) => boolean): number {
    let best = -1
    let bestD = Infinity
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i]
      if (allow && !allow(n)) continue
      const dy = n.y - p.y
      const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2 + dy * dy * 4
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    return best
  }

  route(
    from: Vec3Like,
    to: Vec3Like,
    allow?: (node: NavNode) => boolean,
    out: NavNode[] = [],
  ): NavNode[] {
    out.length = 0
    const start = this.nearest(from, allow)
    const goal = this.nearest(to, allow)
    if (start < 0 || goal < 0) return out
    if (start === goal) {
      out.push(this.nodes[goal])
      return out
    }

    this.ensureScratch()
    const st = ++this.stamp
    const nodes = this.nodes
    const gScore = this.gScore
    const fScore = this.fScore
    const cameFrom = this.cameFrom
    const closed = this.closedStamp
    const open = this.openStamp
    const heap = this.heap
    const heapPos = this.heapPos
    const gn = nodes[goal]

    let heapSize = 0
    const swap = (i: number, j: number) => {
      const a = heap[i]
      const b = heap[j]
      heap[i] = b
      heap[j] = a
      heapPos[b] = i
      heapPos[a] = j
    }
    const siftUp = (i: number) => {
      while (i > 0) {
        const p = (i - 1) >> 1
        if (fScore[heap[i]] >= fScore[heap[p]]) break
        swap(i, p)
        i = p
      }
    }
    const siftDown = (i: number) => {
      while (true) {
        const l = i * 2 + 1
        const r = l + 1
        let smallest = i
        if (l < heapSize && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l
        if (r < heapSize && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r
        if (smallest === i) break
        swap(i, smallest)
        i = smallest
      }
    }
    const push = (id: number) => {
      heap[heapSize] = id
      heapPos[id] = heapSize
      siftUp(heapSize++)
    }
    const pop = (): number => {
      const top = heap[0]
      heapSize--
      if (heapSize > 0) {
        heap[0] = heap[heapSize]
        heapPos[heap[0]] = 0
        siftDown(0)
      }
      return top
    }

    gScore[start] = 0
    fScore[start] = Math.hypot(gn.x - nodes[start].x, gn.y - nodes[start].y, gn.z - nodes[start].z)
    cameFrom[start] = -1
    open[start] = st
    push(start)

    while (heapSize > 0) {
      const cur = pop()
      if (cur === goal) {
        let u = cur
        while (u >= 0) {
          out.push(nodes[u])
          u = cameFrom[u]
        }
        out.reverse()
        return out
      }
      closed[cur] = st
      const cn = nodes[cur]
      const nbrs = cn.neighbors
      const costs = cn.costs
      for (let i = 0; i < nbrs.length; i++) {
        const nb = nbrs[i]
        if (closed[nb] === st) continue
        if (allow && !allow(nodes[nb])) continue
        const tentative = gScore[cur] + costs[i]
        if (open[nb] !== st || tentative < gScore[nb]) {
          cameFrom[nb] = cur
          gScore[nb] = tentative
          const nn = nodes[nb]
          fScore[nb] = tentative + Math.hypot(gn.x - nn.x, gn.y - nn.y, gn.z - nn.z)
          if (open[nb] !== st) {
            open[nb] = st
            push(nb)
          } else {
            siftUp(heapPos[nb])
          }
        }
      }
    }
    return out
  }
}
