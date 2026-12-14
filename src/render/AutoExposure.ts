/** Exposure is a dimensionless gain applied to linear light, before tone mapping. */
export interface AutoExposureOptions {
  /** Scene luminance that leaves the manual exposure unchanged. */
  key?: number
  /** Fraction of the measured change in stops to compensate (0..1). */
  response?: number
  /** Bounds for adaptive gain, independent of player brightness. */
  minMultiplier?: number
  maxMultiplier?: number
  /** Seconds to cover half the remaining EV difference after lights go out / come on. */
  darkHalfLife?: number
  brightHalfLife?: number
  /** Upper-midtones above this scene-linear value limit additional gain. */
  highlightLimit?: number
  /** Ignore small changes of the target, in stops. */
  deadBand?: number
  /** Maximum frequency of asynchronous GPU measurements (1..30 Hz). */
  meterHz?: number
  /** Concentrate samples around the optical axis while retaining the full field (0..0.6). */
  centerWeight?: number
  /** Exclude near objects in the lower half of the image up to this view distance. */
  foregroundDistance?: number
  reducedFlash?: boolean
}

export interface ExposureReading {
  /** Trimmed geometric mean of positive scene-linear luminances. */
  luminance: number
  /** Geometric mean of the 75th..95th percentiles. */
  highlights: number
  p90: number
  p99: number
  peak: number
  /** Fraction of the measurement area that contributed light. */
  coverage: number
}

export interface AutoExposureSnapshot extends ExposureReading {
  enabled: boolean
  paused: boolean
  locked: boolean
  reducedFlash: boolean
  multiplier: number
  target: number
  /** log2(multiplier), relative to the manual exposure. */
  ev: number
  /** Number of accepted measurements since reset. */
  samples: number
  pending: boolean
  error: string | null
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const bounded = (v: number | undefined, fallback: number, lo: number, hi: number) =>
  Number.isFinite(v) ? clamp(v!, lo, hi) : fallback
const empty = { luminance: 0, highlights: 0, p90: 0, p99: 0, peak: 0, coverage: 0 }

/**
 * Meter a small field of samples. Black masks and invalid pixels have no vote.
 * A handful of hot pixels in a black frame cannot stand in for the rest of the scene.
 */
export function measureLuminance(values: ArrayLike<number>): ExposureReading | null {
  const stops = new Float32Array(values.length)
  let count = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (Number.isFinite(v) && v > 0) stops[count++] = Math.log2(v)
  }
  if (!count || count < values.length * 0.05) return null
  const sorted = stops.subarray(0, count).sort()
  const mean = (start: number, end: number) => {
    const lo = Math.floor(start * count)
    const hi = Math.ceil(end * count)
    let sum = 0
    for (let i = lo; i < hi; i++) sum += sorted[i]
    return 2 ** (sum / (hi - lo))
  }
  const percentile = (p: number) => 2 ** sorted[Math.ceil(count * p) - 1]
  return {
    luminance: mean(0.15, 0.85),
    highlights: mean(0.75, 0.95),
    p90: percentile(0.9),
    p99: percentile(0.99),
    peak: percentile(1),
    coverage: count / values.length,
  }
}

/** Frame-rate independent adaptation in stops. All time comes from rendered frames. */
export class AutoExposure {
  readonly options: Readonly<Required<AutoExposureOptions>>
  private active: boolean
  private paused = false
  private locked = false
  private reduced: boolean
  private ev = 0
  private goal = 0
  private reading: ExposureReading = empty
  private samples = 0
  private nextRead = 0
  private pending = false
  private error: string | null = null
  private generation = 0

  constructor(config: boolean | AutoExposureOptions = true) {
    const o = typeof config === 'object' ? config : {}
    this.options = Object.freeze({
      key: bounded(o.key, 0.12, 1e-6, 16),
      response: bounded(o.response, 0.6, 0, 1),
      minMultiplier: bounded(o.minMultiplier, 0.4, 1 / 64, 1),
      maxMultiplier: bounded(o.maxMultiplier, 4, 1, 64),
      darkHalfLife: bounded(o.darkHalfLife, 1.4, 0.02, 30),
      brightHalfLife: bounded(o.brightHalfLife, 0.23, 0.02, 30),
      highlightLimit: bounded(o.highlightLimit, 0.85, 0.01, 100),
      deadBand: bounded(o.deadBand, 0.05, 0, 1),
      meterHz: bounded(o.meterHz, 10, 1, 30),
      centerWeight: bounded(o.centerWeight, 0, 0, 0.6),
      foregroundDistance: bounded(o.foregroundDistance, 0, 0, 1000),
      reducedFlash: o.reducedFlash ?? false,
    })
    this.active = config !== false
    this.reduced = this.options.reducedFlash
  }

  get multiplier(): number {
    return 2 ** this.ev
  }

  get enabled(): boolean {
    return this.active
  }

  private get running(): boolean {
    return this.active && !this.paused && !this.locked
  }

  get needsSample(): boolean {
    return this.running && !this.pending && this.nextRead <= 1e-8
  }

  /** Invalidate outstanding GPU work without jumping to another exposure. */
  invalidate(): void {
    this.generation++
    this.nextRead = 0
    this.goal = this.ev
  }

  /** Reset history, keeping the current on/off, lock and pause modes. */
  reset(multiplier = 1): void {
    this.ev = this.active ? this.toEV(multiplier) : 0
    this.invalidate()
    this.reading = empty
    this.samples = 0
    this.error = null
  }

  private toEV(multiplier: number): number {
    return Math.log2(bounded(multiplier, 1, this.options.minMultiplier, this.options.maxMultiplier))
  }

  /** Switching off restores manual exposure immediately, including any player compensation. */
  setEnabled(enabled: boolean): void {
    if (this.active === enabled) return
    this.active = enabled
    this.locked = false
    this.reset()
  }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return
    this.paused = paused
    this.invalidate()
  }

  setReducedFlash(reduced: boolean): void {
    if (reduced === this.reduced) return
    this.reduced = reduced
    this.invalidate()
  }

  /** Use lock(1) for equal-exposure A/B captures, or lock() to hold the current gain. */
  lock(multiplier?: number): void {
    this.locked = true
    if (multiplier !== undefined && this.active) this.ev = this.toEV(multiplier)
    this.invalidate()
  }

  unlock(): void {
    if (!this.locked) return
    this.locked = false
    this.invalidate()
  }

  /** Feed linear luminances directly, e.g. from a custom meter or deterministic test. */
  meter(values: ArrayLike<number>): void {
    if (!this.running) return
    const reading = measureLuminance(values)
    this.error = null
    this.reading = reading ?? empty
    if (!reading) {
      this.goal = this.ev
      return
    }
    this.samples++
    const o = this.options
    // Limit the influence of small emitters while protecting broad, bright surfaces.
    const middle = o.response * Math.log2(o.key / reading.luminance)
    const headroom = Math.log2(o.highlightLimit / reading.highlights)
    const desired = middle - 0.65 * Math.max(0, middle - headroom)
    const limit = this.reduced ? Math.min(o.maxMultiplier, 1.6) : o.maxMultiplier
    const next = clamp(desired, Math.log2(o.minMultiplier), Math.log2(limit))
    if (Math.abs(next - this.goal) >= o.deadBand) this.goal = next
  }

  /** Advance once per rendered frame. Ignore discontinuities instead of integrating a pause. */
  update(dt: number): void {
    if (!this.running || !(dt > 0)) return
    if (dt > 0.25) {
      this.invalidate()
      return
    }
    this.nextRead -= dt
    const half = this.goal > this.ev
      ? this.options.darkHalfLife
      : this.options.brightHalfLife * (this.reduced ? 0.55 : 1)
    this.ev += (this.goal - this.ev) * (1 - 2 ** (-dt / half))
  }

  /** Issue at most one transfer at a time. Never wait on the rendering path. */
  async capture(read: () => Promise<ArrayLike<number>>): Promise<void> {
    if (!this.needsSample) return
    const generation = this.generation
    this.pending = true
    this.nextRead = 1 / this.options.meterHz
    try {
      const values = await read()
      if (generation === this.generation) this.meter(values)
    } catch (err) {
      if (generation === this.generation) {
        this.error = err instanceof Error ? err.message : String(err)
        this.nextRead = 2
        this.goal = 0
      }
    } finally {
      this.pending = false
    }
  }

  snapshot(): AutoExposureSnapshot {
    return {
      ...this.reading,
      enabled: this.active,
      paused: this.paused,
      locked: this.locked,
      reducedFlash: this.reduced,
      multiplier: this.multiplier,
      target: 2 ** this.goal,
      ev: this.ev,
      samples: this.samples,
      pending: this.pending,
      error: this.error,
    }
  }
}
