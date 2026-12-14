import type { Stats } from '../core/Stats'

export interface DynamicResolutionOptions {
  enabled?: boolean
  targetMs?: number
  steps?: readonly number[]
  window?: number
  hysteresisSec?: number
}

/**
 * Quantised dynamic resolution controller driven by p95 frame time.
 * Only switches between discrete scale steps to avoid render-target churn.
 */
export class DynamicResolution {
  enabled: boolean
  private readonly targetMs: number
  private readonly steps: readonly number[]
  private readonly windowSize: number
  private readonly hysteresisSec: number
  private stepIdx: number
  private elapsed = 0
  private fastWindows = 0

  constructor(opts: DynamicResolutionOptions = {}) {
    this.enabled = opts.enabled ?? true
    this.targetMs = opts.targetMs ?? 16.7
    this.steps = opts.steps ?? [0.5, 0.625, 0.75, 0.875, 1.0]
    this.windowSize = opts.window ?? 120
    this.hysteresisSec = opts.hysteresisSec ?? 2.0
    this.stepIdx = this.steps.length - 1
  }

  get scale(): number {
    return this.steps[this.stepIdx]
  }

  reset(): void {
    this.stepIdx = this.steps.length - 1
    this.elapsed = 0
    this.fastWindows = 0
  }

  /** Returns true when scale changed and render targets should resize. */
  update(dt: number, stats: Stats): boolean {
    if (!this.enabled || dt <= 0 || dt > 0.5) return false
    this.elapsed += dt
    if (this.elapsed < this.hysteresisSec) return false
    this.elapsed = 0

    const snap = stats.snapshot(this.windowSize)
    if (snap.samples < 30) return false

    if (snap.p95 > this.targetMs * 1.18 && this.stepIdx > 0) {
      this.stepIdx--
      this.fastWindows = 0
      return true
    }
    if (snap.p95 < this.targetMs * 0.78 && this.stepIdx < this.steps.length - 1) {
      this.fastWindows++
      if (this.fastWindows >= 2) {
        this.stepIdx++
        this.fastWindows = 0
        return true
      }
    } else {
      this.fastWindows = 0
    }
    return false
  }
}
