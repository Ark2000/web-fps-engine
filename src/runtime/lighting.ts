import { linear, type Light, type Point } from './scene'

/** Sparse world-space clusters, indexed by floor band. Lights are sorted by influence at the cell centre.
 * Unlike a forward loop over every lamp, the fragment shader only visits nearby sources. */
export class LightGrid {
  readonly bounds: Float32Array
  readonly entries: Uint32Array
  readonly values: Float32Array
  readonly lookup: number[][]
  constructor(
    readonly lamps: Light[],
    min: Point,
    max: Point,
    size: Point,
    readonly maxLights: number,
  ) {
    const [x0, y0, z0] = min,
      [sx, sy, sz] = size
    const w = Math.ceil((max[0] - x0) / sx),
      h = Math.ceil((max[1] - y0) / sy),
      d = Math.ceil((max[2] - z0) / sz)
    this.bounds = new Float32Array([...min, 0, ...size, 0, w, h, d, maxLights])
    this.lookup = Array.from({ length: w * h * d }, () => [])
    this.values = new Float32Array(Math.max(1, lamps.length) * 12)
    lamps.forEach((l, i) => {
      this.values.set(
        [...l.position, l.radius, ...linear(l.color), l.intensity, l.cone ?? 0, l.circuit ?? 0, 0, 0],
        i * 12,
      )
      const [x, y, z] = l.position,
        r = l.radius
      const row = Math.floor((y - y0) / sy)
      const a = Math.max(0, Math.floor((x - r - x0) / sx)),
        b = Math.min(w - 1, Math.floor((x + r - x0) / sx))
      const c = Math.max(0, Math.floor((z - r - z0) / sz)),
        e = Math.min(d - 1, Math.floor((z + r - z0) / sz))
      for (let k = c; k <= e; k++)
        for (let j = a; j <= b; j++) {
          if (row >= 0 && row < h) this.lookup[(k * h + row) * w + j].push(i)
        }
    })
    const packed: number[] = Array(this.lookup.length * 2)
    this.lookup.forEach((list, i) => {
      const x = x0 + ((i % w) + 0.5) * sx,
        z = z0 + (Math.floor(i / (w * h)) + 0.5) * sz
      const rank = (j: number) => {
        const l = lamps[j]
        return ((l.position[0] - x) ** 2 + (l.position[2] - z) ** 2 + 2) / l.intensity
      }
      list.sort((a, b) => rank(a) - rank(b))
      packed[i * 2] = packed.length
      packed[i * 2 + 1] = Math.min(list.length, maxLights)
      packed.push(...list.slice(0, maxLights))
    })
    this.entries = Uint32Array.from(packed)
  }

  strongest([x, y, z]: Point) {
    let nearest = -1,
      best = -Infinity
    const [x0, y0, z0, , sx, sy, sz, , w, h, d] = this.bounds
    const row = Math.floor((y - y0) / sy),
      col = Math.floor((x - x0) / sx),
      slab = Math.floor((z - z0) / sz)
    if (row < 0 || col < 0 || slab < 0 || row >= h || col >= w || slab >= d) return -1
    const index = (slab * h + row) * w + col
    for (let i = 0; i < this.entries[index * 2 + 1]; i++) {
      const j = this.entries[this.entries[index * 2] + i],
        l = this.lamps[j]
      const dist = (l.position[0] - x) ** 2 + (l.position[2] - z) ** 2
      const score = l.intensity / (dist + 2)
      if (score > best && l.position[1] > y + 0.3) {
        best = score
        nearest = j
      }
    }
    return nearest
  }
}
