import { Resources } from './device'
import { Shape } from './geometry'
import { STRIDE, Surface, type SceneWriter } from './scene'

export const DRAW_SLOTS = Shape.Count * 3
export const COUNTERS = DRAW_SLOTS * 5
const TIME_OFFSET = 512
const QUERY_CAPACITY = 40
const SIZE = TIME_OFFSET + QUERY_CAPACITY * 8
export interface GpuSample {
  gpuMs: number | null
  passes: Record<string, number> | null
  visible: number
  triangles: number
  earlyDepthTriangles: number
  shadowTriangles: number
  nonEmptyDraws: number
  lod: number
}

/** A bit per indirect topology. Only fully opaque lists can be drawn without testing alpha.
 * Masked profiles can also appear in the reduced topology. Mesh and material identities
 * are fixed at scene compilation, even for transforms that move between pages. */
export function solidDepthMask(scene: SceneWriter) {
  let opaque = ((1 << Shape.Count) - 1) & ~(1 << Shape.Glass) & ~(1 << Shape.Card)
  for (let i = 0; i < scene.count * STRIDE; i += STRIDE) {
    const surface = scene.materials[scene.data[i + 12]].surface
    if (surface !== Surface.Leaf && surface !== Surface.Mark) continue
    const shape = scene.bank.meshes[scene.data[i + 7]].shape
    opaque &= ~(1 << shape)
    if (shape === Shape.Profile) opaque &= ~(1 << Shape.Low)
  }
  return opaque
}

/** All passes share the indirect lists. Count depth submissions again without
 * counting the underlying scene instance twice. */
export function drawTotals(counts: Uint32Array, depthMask: number, directTriangles: number, directDraws: number) {
  let visible = 0,
    triangles = directTriangles,
    nonEmptyDraws = directDraws,
    lod = 0,
    earlyDepthTriangles = 0,
    shadowTriangles = 0
  for (let i = 0; i < DRAW_SLOTS; i++) {
    const n = counts[5 * i + 1],
      tris = (counts[5 * i] * n) / 3
    if (i < Shape.Count) {
      visible += n
      if (depthMask & (1 << i)) {
        earlyDepthTriangles += tris
        if (n) nonEmptyDraws++
      }
    } else shadowTriangles += tris
    if (i === Shape.Low) lod = n
    triangles += tris
    if (n) nonEmptyDraws++
  }
  return {
    visible,
    triangles: triangles + earlyDepthTriangles,
    earlyDepthTriangles,
    shadowTriangles,
    nonEmptyDraws,
    lod,
  }
}

/** GPU measurements come back after submission and are associated with the frame that issued them.
 * Each in-flight frame owns its own readback buffer. Never read a recycled slot or block the render thread. */
export class Counters {
  private readonly queries?: GPUQuerySet
  private readonly timings?: GPUBuffer
  private readonly pool: GPUBuffer[] = []
  private labels: string[] = []
  constructor(
    readonly resources: Resources,
    readonly timestamps: boolean,
  ) {
    const usage = GPUBufferUsage
    if (timestamps) {
      this.queries = resources.device.createQuerySet({ type: 'timestamp', count: QUERY_CAPACITY })
      this.timings = resources.buffer('Timestamps', usage.QUERY_RESOLVE | usage.COPY_SRC, QUERY_CAPACITY * 8)
    }
    for (let i = 0; i < 5; i++)
      this.pool.push(resources.buffer('Frame readback', usage.COPY_DST | usage.MAP_READ, SIZE))
  }

  begin() {
    this.labels = []
  }
  time(label: string) {
    const index = this.labels.push(label) - 1
    if (!this.queries) return undefined
    if (index * 2 >= QUERY_CAPACITY) throw new RangeError('GPU pass capacity exceeded')
    return { querySet: this.queries, beginningOfPassWriteIndex: index * 2, endOfPassWriteIndex: index * 2 + 1 }
  }

  submit(
    encoder: GPUCommandEncoder,
    indirect: GPUBuffer,
    directTriangles: number,
    directDraws: number,
    depthMask: number,
  ): Promise<GpuSample> {
    const target = this.pool.pop()
    if (!target) throw new Error('Too many frames in flight. Await an earlier submission before rendering again.')
    const labels = this.labels
    encoder.copyBufferToBuffer(indirect, 0, target, 0, COUNTERS * 4)
    if (this.queries && this.timings) {
      encoder.resolveQuerySet(this.queries, 0, labels.length * 2, this.timings, 0)
      encoder.copyBufferToBuffer(this.timings, 0, target, TIME_OFFSET, labels.length * 16)
    }
    this.resources.device.queue.submit([encoder.finish()])
    return target
      .mapAsync(GPUMapMode.READ)
      .then(() => {
        const result = target.getMappedRange()
        const counts = new Uint32Array(result, 0, COUNTERS)
        const submissions = drawTotals(counts, depthMask, directTriangles, directDraws)
        let gpuMs: number | null = null
        let passes: Record<string, number> | null = null
        if (this.queries) {
          const ticks = new BigUint64Array(result, TIME_OFFSET, labels.length * 2)
          passes = {}
          for (let i = 0; i < labels.length; i++) {
            const duration = Number(ticks[i * 2 + 1] - ticks[i * 2]) / 1e6
            passes[labels[i]] = (passes[labels[i]] ?? 0) + duration
          }
          gpuMs = Number(ticks[ticks.length - 1] - ticks[0]) / 1e6
          if (gpuMs <= 0 || Object.values(passes).some((t) => t < 0)) {
            gpuMs = null
            passes = null
          }
        }
        return { gpuMs, passes, ...submissions }
      })
      .finally(() => {
        target.unmap()
        this.pool.push(target)
      })
  }
  dispose() {
    this.queries?.destroy()
  }
}
