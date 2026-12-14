export interface FrameSnapshot {
  fps: number
  p50: number
  p95: number
  p99: number
  max: number
  hitches: number
  cpuAvg: number
  draws: number
  tris: number
  samples: number
}

/**
 * Fixed-capacity ring buffer for frame telemetry.
 * Zero allocations during record(); scratch sort buffer allocated once.
 */
export class Stats {
  private readonly cap: number
  private readonly dtBuf: Float32Array
  private readonly cpuBuf: Float32Array
  private readonly scratch: Float32Array
  private head = 0
  private count = 0
  private hitchCount = 0
  draws = 0
  tris = 0
  readonly current: FrameSnapshot = {
    fps: 0,
    p50: 0,
    p95: 0,
    p99: 0,
    max: 0,
    hitches: 0,
    cpuAvg: 0,
    draws: 0,
    tris: 0,
    samples: 0,
  }

  constructor(capacity = 600) {
    this.cap = capacity
    this.dtBuf = new Float32Array(capacity)
    this.cpuBuf = new Float32Array(capacity)
    this.scratch = new Float32Array(capacity)
  }

  record(dtMs: number, cpuMs: number, draws: number, tris: number): void {
    const i = this.head
    this.dtBuf[i] = dtMs
    this.cpuBuf[i] = cpuMs
    this.head = (i + 1) % this.cap
    if (this.count < this.cap) this.count++
    if (dtMs > 33.3) this.hitchCount++
    this.draws = draws
    this.tris = tris
  }

  reset(): void {
    this.head = 0
    this.count = 0
    this.hitchCount = 0
  }

  /** Compute percentiles over the last `window` frames (default all recorded). */
  snapshot(window = this.count): FrameSnapshot {
    const n = Math.min(this.count, window)
    const out = this.current
    out.samples = n
    out.draws = this.draws
    out.tris = this.tris
    out.hitches = this.hitchCount
    if (n === 0) {
      out.fps = out.p50 = out.p95 = out.p99 = out.max = out.cpuAvg = 0
      return out
    }
    let dtSum = 0
    let cpuSum = 0
    const cap = this.cap
    let idx = (this.head - n + cap) % cap
    for (let k = 0; k < n; k++) {
      const d = this.dtBuf[idx]
      this.scratch[k] = d
      dtSum += d
      cpuSum += this.cpuBuf[idx]
      idx = (idx + 1) % cap
    }
    const view = this.scratch.subarray(0, n)
    view.sort()
    out.fps = dtSum > 0 ? (1000 * n) / dtSum : 0
    out.p50 = view[Math.floor((n - 1) * 0.5)]
    out.p95 = view[Math.floor((n - 1) * 0.95)]
    out.p99 = view[Math.floor((n - 1) * 0.99)]
    out.max = view[n - 1]
    out.cpuAvg = cpuSum / n
    return out
  }
}
