export interface MeasuredFrame {
  /** Unclamped callback interval, CPU submission time, total draws and triangles for all passes. */
  interval: number
  submit: number
  draws: number
  triangles: number
}

/**
 * Fixed length benchmark capture. The interval observed on callback N+1 belongs to
 * frame N. Prime at the first measured submission and flush with the next interval
 * after the final submission. Never use simulation time as a performance metric.
 */
export class FrameCapture {
  readonly intervals: Float64Array
  readonly cpu: Float64Array
  readonly calls: Float64Array
  readonly triangles: Float64Array
  private head = 0
  private primed = false

  constructor(readonly capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('Expected positive frame count')
    this.intervals = new Float64Array(capacity)
    this.cpu = new Float64Array(capacity)
    this.calls = new Float64Array(capacity)
    this.triangles = new Float64Array(capacity)
  }

  get count() {
    return this.head
  }
  get complete() {
    return this.head === this.capacity
  }
  /** Call after tab suspension to skip the interrupted interval, retaining finished samples. */
  interrupt() {
    this.primed = false
  }

  record(frame: MeasuredFrame): boolean {
    if (this.complete) return true
    if (this.primed) {
      if (!Number.isFinite(frame.interval) || frame.interval <= 0) throw new RangeError('Invalid frame interval')
      this.intervals[this.head++] = frame.interval
      if (this.complete) return true
    }
    this.cpu[this.head] = frame.submit
    this.calls[this.head] = frame.draws
    this.triangles[this.head] = frame.triangles
    this.primed = true
    return false
  }

  report(includeTrace = false) {
    const n = this.head
    if (n === 0) throw new Error('No complete frame')
    const dist = (source: Float64Array) => {
      const a = source.slice(0, n).sort()
      const pct = (p: number) => a[Math.ceil(p * n) - 1]
      return { mean: a.reduce((s, t) => s + t, 0) / n, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), peak: a[n - 1] }
    }
    const intervalMs = dist(this.intervals)
    const dt = this.intervals.subarray(0, n)
    return {
      frames: n,
      fps: 1000 / intervalMs.mean,
      intervalMs,
      submitMs: dist(this.cpu),
      draws: dist(this.calls),
      triangles: dist(this.triangles),
      over33ms: dt.reduce((s, t) => s + Number(t > 1000 / 30), 0),
      over50ms: dt.reduce((s, t) => s + Number(t > 50), 0),
      trace: includeTrace
        ? Array.from(dt, (ms, i) => [ms, this.cpu[i], this.calls[i], this.triangles[i]])
        : undefined,
    }
  }
}
