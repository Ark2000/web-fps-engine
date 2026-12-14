export interface LoopOptions {
  maxDt?: number
  fixedStep?: number
  onFrame: (dt: number, elapsed: number, rawDtMs: number) => void
}

export class Loop {
  private readonly maxDt: number
  private readonly fixedStep: number
  private readonly onFrame: LoopOptions['onFrame']
  private rafId = 0
  private running = false
  private lastTs = 0
  private elapsed = 0
  private acc = 0

  constructor(opts: LoopOptions) {
    this.maxDt = opts.maxDt ?? 0.1
    this.fixedStep = opts.fixedStep ?? 0
    this.onFrame = opts.onFrame
  }

  get isRunning(): boolean {
    return this.running
  }

  get time(): number {
    return this.elapsed
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.lastTs = performance.now()
    this.rafId = requestAnimationFrame(this.tick)
  }

  stop(): void {
    if (!this.running) return
    this.running = false
    cancelAnimationFrame(this.rafId)
    this.rafId = 0
  }

  /** Step deterministically (used in headless tests / simulation). */
  step(dt: number): void {
    const clamped = Math.max(0.0001, Math.min(this.maxDt, dt))
    this.elapsed += clamped
    this.onFrame(clamped, this.elapsed, clamped * 1000)
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return
    const rawMs = Math.max(0.001, now - this.lastTs)
    this.lastTs = now
    const dt = Math.max(0.0001, Math.min(this.maxDt, rawMs * 0.001))

    if (this.fixedStep > 0) {
      this.acc += dt
      const maxSub = 5
      let sub = 0
      while (this.acc >= this.fixedStep && sub < maxSub) {
        this.elapsed += this.fixedStep
        this.onFrame(this.fixedStep, this.elapsed, rawMs)
        this.acc -= this.fixedStep
        sub++
      }
      if (sub === maxSub) this.acc = 0
    } else {
      this.elapsed += dt
      this.onFrame(dt, this.elapsed, rawMs)
    }

    if (this.running) {
      this.rafId = requestAnimationFrame(this.tick)
    }
  }
}
