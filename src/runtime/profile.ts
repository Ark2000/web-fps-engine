import type { GpuSample } from './counters'
import type { Submission } from './renderer'

const columns = [
  'frameMs',
  'mainMs',
  'simulationMs',
  'visibilityMs',
  'preparationMs',
  'gpuMs',
  'draws',
  'nonEmptyDraws',
  'switches',
  'passes',
  'computePasses',
  'candidates',
  'visible',
  'culled',
  'triangles',
  'earlyDepthTriangles',
  'shadowTriangles',
  'lod',
  'activeBodies',
  'contacts',
  'physicsMs',
  'pending',
  'decodeMs',
  'workerDecodeMs',
  'uploadMs',
  'uploadBytes',
  'pagesIn',
  'evictions',
  'residentPages',
  'missingInstances',
  'processBytes',
  'heapBytes',
  'audioVoices',
  'audioMs',
  'readbackWaitMs',
] as const
export type Metric = (typeof columns)[number]
export interface Distribution {
  mean: number
  p50: number
  p95: number
  p99: number
  p999: number
  max: number
  samples: number
}
export interface CaptureSummary {
  frames: number
  elapsedMs: number
  fps: number
  over50ms: number
  metrics: Record<Metric, Distribution | null>
  gpuPassMs: Record<string, Distribution> | null
}

const round = (n: number) => Math.round(n * 10000) / 10000
export function distribution(data: Float64Array): Distribution | null {
  const n = data.length
  if (!n) return null
  data.sort()
  const p = (percent: number) => round(data[Math.ceil(n * percent) - 1])
  return {
    samples: n,
    mean: round(data.reduce((a, b) => a + b, 0) / n),
    p50: p(0.5),
    p95: p(0.95),
    p99: p(0.99),
    p999: p(0.999),
    max: p(1),
  }
}

export interface FrameInfo {
  frameMs: number
  /** Wall time spent awaiting GPU readbacks in this interval, including host scheduling. */
  readbackWaitMs?: number
  mainMs: number
  simulationMs: number
  physicsMs: number
  activeBodies: number
  contacts: number
  audioVoices: number | null
  audioMs: number | null
  processBytes: number | null
  heapBytes: number | null
}

/** Columnar storage. Bounded allocation per chunk instead of retaining a graph of per-frame objects. */
class Column {
  private readonly chunks: Float64Array[] = []
  set(i: number, n: number | null) {
    const block = i >> 11
    if (!this.chunks[block]) this.chunks[block] = new Float64Array(2048).fill(NaN)
    this.chunks[block][i & 2047] = n ?? NaN
  }
  get(i: number) {
    return this.chunks[i >> 11]?.[i & 2047] ?? NaN
  }
  values(start: number, end: number) {
    const out = new Float64Array(end - start)
    let n = 0
    for (let i = start; i < end; i++) {
      const v = this.get(i)
      if (Number.isFinite(v)) out[n++] = v
    }
    return out.subarray(0, n)
  }
}

export class FrameTrace {
  private data = Object.fromEntries(columns.map((k) => [k, new Column()])) as Record<Metric, Column>
  private gpuPasses = new Map<string, Column>()
  count = 0

  record(host: FrameInfo, submission: Submission, gpu: GpuSample) {
    if (!Number.isFinite(host.frameMs) || host.frameMs <= 0) throw new RangeError('Invalid measured frame interval')
    const index = this.count++
    const s = submission.stream
    const values: Record<Metric, number | null> = {
      ...host,
      readbackWaitMs: host.readbackWaitMs ?? null,
      visibilityMs: s.visibilityMs,
      preparationMs: submission.prepMs,
      gpuMs: gpu.gpuMs,
      draws: submission.draws,
      nonEmptyDraws: gpu.nonEmptyDraws,
      switches: submission.switches,
      passes: submission.passes,
      computePasses: submission.computePasses,
      candidates: s.candidates,
      visible: gpu.visible,
      culled: s.candidates - gpu.visible,
      triangles: gpu.triangles,
      earlyDepthTriangles: gpu.earlyDepthTriangles,
      shadowTriangles: gpu.shadowTriangles,
      lod: gpu.lod,
      pending: s.pending,
      decodeMs: s.decodeMs,
      workerDecodeMs: s.workerDecodeMs,
      uploadMs: s.uploadMs,
      uploadBytes: s.bytes,
      pagesIn: s.sent,
      evictions: s.evicted,
      residentPages: s.resident,
      missingInstances: s.missed,
    }
    for (const k of columns) this.data[k].set(index, values[k])
    if (gpu.passes)
      for (const [label, n] of Object.entries(gpu.passes)) {
        let column = this.gpuPasses.get(label)
        if (!column) this.gpuPasses.set(label, (column = new Column()))
        column.set(index, n)
      }
  }

  summarize(start = 0, end = this.count): CaptureSummary {
    if (start < 0 || end > this.count || start >= end) throw new RangeError('Empty capture interval')
    const metrics = {} as CaptureSummary['metrics']
    let elapsed = 0,
      over = 0
    for (const key of columns) {
      const values = this.data[key].values(start, end)
      if (key === 'frameMs')
        for (const ms of values) {
          elapsed += ms
          if (ms > 50) over++
        }
      metrics[key] = distribution(values)
    }
    const passes: Record<string, Distribution> = {}
    for (const [label, values] of this.gpuPasses) {
      const stats = distribution(values.values(start, end))
      if (stats) passes[label] = stats
    }
    return {
      frames: end - start,
      elapsedMs: round(elapsed),
      fps: round(((end - start) * 1000) / elapsed),
      over50ms: over,
      metrics,
      gpuPassMs: Object.keys(passes).length ? passes : null,
    }
  }
  export() {
    const all = [...columns.map((k) => this.data[k]), ...this.gpuPasses.values()]
    return {
      columns: [...columns, ...Array.from(this.gpuPasses.keys(), (id) => 'gpu.' + id + 'Ms')],
      frames: Array.from({ length: this.count }, (_, i) =>
        all.map((c) => {
          const v = c.get(i)
          return Number.isFinite(v) ? round(v) : null
        }),
      ),
    }
  }
}
