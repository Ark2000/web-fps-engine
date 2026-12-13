import { STRIDE, type SceneWriter, type Point } from './scene'

/** Four 64-lane workgroups per 16 KiB page. The prefix is permanent and holds moving objects first. */
export const PAGE = 256
const BYTES = STRIDE * Float32Array.BYTES_PER_ELEMENT
export interface Page {
  ids: Uint32Array
  center: Point
  bound: number
  range: number
  slot: number
  last: number
  pending: boolean
}
export interface DecodedPage {
  index: number
  values: Float32Array<ArrayBuffer>
  ms: number
}
export interface PageSource {
  decode(index: number, ids: Uint32Array, done: (result: DecodedPage) => void): void
  dispose(): void
}
export function gather(data: Float32Array, ids: Uint32Array, out: Float32Array) {
  for (let i = 0; i < ids.length; i++) {
    const p = ids[i] * STRIDE
    for (let j = 0; j < STRIDE; j++) out[i * STRIDE + j] = data[p + j]
  }
}

export class Residency {
  readonly pages: Page[] = []
  readonly pinned: Uint32Array
  readonly moving: Uint32Array
  readonly positions: Int32Array
  readonly capacity: number
  readonly groups: Uint32Array<ArrayBuffer>
  readonly initial: Float32Array<ArrayBuffer>
  private readonly slots: (Page | undefined)[]
  private readonly available: number[] = []
  private readonly decoded = new Map<number, DecodedPage>()
  private readonly staging = new Float32Array(PAGE * STRIDE)
  private readonly fresh = new Set<number>()
  private frame = 0
  private jobs = 0
  private workerMs = 0
  private readonly candidates: number[] = []
  private readonly active: number[] = []
  private readonly rank: Float32Array
  private source?: PageSource
  readonly origin: number
  readonly movingData: Float32Array<ArrayBuffer>
  constructor(
    readonly scene: SceneWriter,
    pageLimit: number,
  ) {
    const data = scene.data
    const live = new Set(scene.mobile)
    this.moving = Uint32Array.from(live)
    this.movingData = new Float32Array(this.moving.length * STRIDE)
    const pinned = [...live],
      regions = new Map<number, number[]>()
    for (let i = 0; i < scene.count; i++) {
      if (live.has(i)) continue
      const offset = i * STRIDE,
        range = data[offset + 15]
      if (range <= 0) {
        pinned.push(i)
        continue
      }
      const x = Math.floor(data[offset] / 10),
        z = Math.floor(data[offset + 2] / 10),
        y = Math.floor(data[offset + 1] / 6)
      const key = (y * 1024 + x) * 1024 + z
      let region = regions.get(key)
      if (!region) regions.set(key, (region = []))
      region.push(i)
    }
    for (const ids of regions.values())
      for (let i = 0; i < ids.length; i += PAGE) {
        const slice = Uint32Array.from(ids.slice(i, i + PAGE))
        let loX = Infinity,
          loY = Infinity,
          loZ = Infinity,
          hiX = -Infinity,
          hiY = -Infinity,
          hiZ = -Infinity,
          range = 0
        for (const id of slice) {
          const p = id * STRIDE
          range = Math.max(range, data[p + 15])
          loX = Math.min(loX, data[p])
          hiX = Math.max(hiX, data[p])
          loY = Math.min(loY, data[p + 1])
          hiY = Math.max(hiY, data[p + 1])
          loZ = Math.min(loZ, data[p + 2])
          hiZ = Math.max(hiZ, data[p + 2])
        }
        this.pages.push({
          ids: slice,
          center: [(loX + hiX) / 2, (loY + hiY) / 2, (loZ + hiZ) / 2],
          bound: Math.hypot(hiX - loX, hiY - loY, hiZ - loZ) * 0.5,
          range,
          slot: -1,
          last: -1,
          pending: false,
        })
      }
    this.rank = new Float32Array(this.pages.length)
    this.pinned = Uint32Array.from(pinned)
    this.positions = new Int32Array(scene.count).fill(-1)
    this.pinned.forEach((id, i) => {
      this.positions[id] = i
    })
    this.initial = new Float32Array(this.pinned.length * STRIDE)
    gather(data, this.pinned, this.initial)
    this.origin = Math.ceil(this.pinned.length / PAGE) * PAGE
    const limit = Math.min(pageLimit, this.pages.length)
    this.slots = Array(limit)
    for (let i = limit - 1; i >= 0; i--) this.available.push(i)
    this.capacity = this.origin + limit * PAGE
    this.groups = new Uint32Array(Math.ceil(this.capacity / 64) * 2)
  }

  /** Prefetch only immutable pages. Moving instances never enter a worker snapshot. */
  attach(source: PageSource) {
    this.source = source
  }

  private accept = (page: DecodedPage) => {
    this.jobs--
    this.workerMs += page.ms
    const item = this.pages[page.index]
    item.pending = false
    if (item.slot < 0 && this.frame - item.last < 30) this.decoded.set(page.index, page)
  }

  update(
    eye: Point,
    upload: (byteOffset: number, data: Float32Array<ArrayBuffer>, count: number) => void,
    forecast?: Point,
  ) {
    const start = performance.now(),
      tick = ++this.frame
    let uploadMs = 0,
      bytes = 0,
      decodeMs = 0,
      sent = 0,
      evicted = 0,
      missed = 0,
      candidates = 0,
      blocks = 0
    const send = (start: number, data: Float32Array<ArrayBuffer>, n: number) => {
      const t = performance.now()
      upload(start * BYTES, data, n * STRIDE)
      uploadMs += performance.now() - t
      bytes += n * BYTES
    }
    const enqueue = (first: number, n: number) => {
      candidates += n
      for (let i = 0; i < n; i += 64) {
        this.groups[blocks * 2] = first + i
        this.groups[blocks * 2 + 1] = Math.min(64, n - i)
        blocks++
      }
    }
    if (this.moving.length) {
      gather(this.scene.data, this.moving, this.movingData)
      send(0, this.movingData, this.moving.length)
    }
    enqueue(0, this.pinned.length)
    const active = this.active,
      ahead = this.candidates
    active.length = ahead.length = 0
    for (let index = 0; index < this.pages.length; index++) {
      const page = this.pages[index],
        c = page.center
      const dx = c[0] - eye[0],
        dy = c[1] - eye[1],
        dz = c[2] - eye[2]
      const d2 = dx * dx + dy * dy + dz * dz,
        max = page.bound + page.range
      this.rank[index] = d2 / (max * max)
      if (d2 <= max * max) {
        active.push(index)
        page.last = tick
      } else if (
        page.slot < 0 &&
        this.source &&
        (d2 < (max + 10) ** 2 ||
          (forecast && (c[0] - forecast[0]) ** 2 + (c[1] - forecast[1]) ** 2 + (c[2] - forecast[2]) ** 2 < max * max))
      ) {
        page.last = tick
        ahead.push(index)
      }
    }
    const byDistance = (a: number, b: number) => this.rank[a] - this.rank[b]
    if (active.length > this.slots.length) {
      active.sort(byDistance)
      for (let i = this.slots.length; i < active.length; i++) {
        const page = this.pages[active[i]]
        page.last = -1
        missed += page.ids.length
      }
      active.length = this.slots.length
    }
    for (const index of active) {
      const page = this.pages[index]
      if (page.slot < 0) {
        let slot = this.available.pop()
        if (slot === undefined) {
          let oldest = tick
          for (let s = 0; s < this.slots.length; s++) {
            const before = this.slots[s]!
            if (before.last < oldest) {
              oldest = before.last
              slot = s
            }
          }
          if (slot === undefined) throw new Error('Page reservation failed')
          const gone = this.slots[slot]!
          gone.slot = -1
          for (const id of gone.ids) this.positions[id] = -1
          evicted++
        }
        page.slot = this.origin + slot * PAGE
        this.slots[slot] = page
        const decoded = this.decoded.get(index)
        if (decoded) {
          this.decoded.delete(index)
          send(page.slot, decoded.values, page.ids.length)
        } else {
          const t = performance.now()
          gather(this.scene.data, page.ids, this.staging)
          decodeMs += performance.now() - t
          send(page.slot, this.staging, page.ids.length)
        }
        for (let j = 0; j < page.ids.length; j++) this.positions[page.ids[j]] = page.slot + j
        sent++
      }
      enqueue(page.slot, page.ids.length)
    }
    if (this.source) {
      for (const [id] of this.decoded) if (tick - this.pages[id].last > 30) this.decoded.delete(id)
      for (const index of ahead) {
        if (this.jobs >= 24 || this.decoded.size >= 256) break
        const page = this.pages[index]
        if (page.pending || this.decoded.has(index)) continue
        page.pending = true
        this.jobs++
        this.source.decode(index, page.ids, this.accept)
      }
    }
    // Patch currently resident interactive handles after any asynchronous snapshot is installed.
    for (const id of this.fresh) {
      const position = this.positions[id]
      if (position < 0) continue
      send(position, this.scene.data.subarray(id * STRIDE, (id + 1) * STRIDE), 1)
    }
    const workerDecodeMs = this.workerMs
    this.workerMs = 0
    return {
      blocks,
      candidates,
      bytes,
      sent,
      evicted,
      missed,
      pending: this.jobs,
      decodeMs,
      workerDecodeMs,
      uploadMs,
      visibilityMs: performance.now() - start - uploadMs - decodeMs,
      resident: this.slots.length - this.available.length,
    }
  }
  track(id: number) {
    this.fresh.add(id)
  }
  dispose() {
    this.source?.dispose()
  }
}
