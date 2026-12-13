import * as THREE from 'three/webgpu'
import { probeCaps, type Caps, type RenderBackend } from './Caps'
import { DEFAULT_TIERS, pickDefaultTier, type QualityTier } from './Quality'
import { Stats } from './Stats'
import { ContextGuard, type ContextHandlers, type ContextLostInfo } from './ContextGuard'
import { Loop } from './Loop'
import type { MeasuredFrame } from './FrameCapture'

export interface System {
  /** Once per submitted frame. The same sample object is reused. */
  measured?(sample: Readonly<MeasuredFrame>): void
  update?(dt: number, elapsed: number): void
  late?(dt: number, elapsed: number): void
  render?(dt: number, elapsed: number): void
  resize?(width: number, height: number): void
  onTier?(tier: QualityTier): void
  restore?(): Promise<void> | void
  dispose?(): void
}

export interface EngineOptions {
  canvas: HTMLCanvasElement
  tiers?: Record<string, QualityTier>
  pickTier?: (caps: Caps) => string
  tier?: string
  maxDt?: number
  fixedStep?: number
  pauseOnHidden?: boolean
  powerPreference?: 'high-performance' | 'low-power'
  antialias?: boolean
  /** Force WebGL2 fallback backend (default false: prefers WebGPU with automatic WebGL2 fallback). */
  forceWebGL?: boolean
  /** Enable multisampled default canvas / scene targets where supported. */
  samples?: number
}

export class Engine {
  readonly canvas: HTMLCanvasElement
  readonly renderer: THREE.WebGPURenderer
  readonly caps: Caps
  readonly backend: RenderBackend
  readonly tiers: Record<string, QualityTier>
  readonly stats = new Stats(600)
  readonly marks = new Map<string, number>()
  readonly contextGuard: ContextGuard

  private _tier: QualityTier
  private readonly systems: System[] = []
  private readonly tierListeners = new Set<(tier: QualityTier) => void>()
  private readonly loop: Loop
  private readonly pauseReasons = new Set<string>()
  private readonly pauseOnHidden: boolean
  private disposed = false
  private readonly sample: MeasuredFrame = { interval: 0, submit: 0, draws: 0, triangles: 0 }

  private constructor(
    canvas: HTMLCanvasElement,
    renderer: THREE.WebGPURenderer,
    caps: Caps,
    tiers: Record<string, QualityTier>,
    initialTier: QualityTier,
    opts: EngineOptions,
  ) {
    this.canvas = canvas
    this.renderer = renderer
    this.caps = caps
    this.backend = caps.backend
    this.tiers = tiers
    this._tier = initialTier
    this.pauseOnHidden = opts.pauseOnHidden ?? true

    this.loop = new Loop({
      maxDt: opts.maxDt ?? 0.1,
      fixedStep: opts.fixedStep ?? 0,
      onFrame: this.onFrame,
    })

    this.contextGuard = new ContextGuard(
      canvas,
      () => {
        this.pause('context-lost')
      },
      async () => {
        for (let i = 0; i < this.systems.length; i++) {
          await this.systems[i].restore?.()
        }
        this.resume('context-lost')
      },
    )

    // Wire WebGPU / WebGPURenderer native device loss callback.
    renderer.onDeviceLost = (info: ContextLostInfo) => {
      this.contextGuard.notifyLost(info)
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.handleResize)
    }
    if (this.pauseOnHidden && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibility)
    }
  }

  static async create(opts: EngineOptions): Promise<Engine> {
    const renderer = new THREE.WebGPURenderer({
      canvas: opts.canvas,
      alpha: false,
      antialias: opts.antialias ?? false,
      powerPreference: opts.powerPreference ?? 'high-performance',
      forceWebGL: opts.forceWebGL ?? false,
      samples: opts.samples ?? 0,
    })
    await renderer.init()
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.NoToneMapping
    renderer.info.autoReset = false

    const caps = probeCaps(renderer)
    const tiers = opts.tiers ?? DEFAULT_TIERS
    const picked =
      (opts.tier && tiers[opts.tier] ? opts.tier : undefined) ??
      opts.pickTier?.(caps) ??
      pickDefaultTier(caps, tiers)
    const initialTier = tiers[picked] ?? Object.values(tiers)[0]

    const engine = new Engine(opts.canvas, renderer, caps, tiers, initialTier, opts)
    engine.mark('engine-created')
    return engine
  }

  get tier(): QualityTier {
    return this._tier
  }

  get isPaused(): boolean {
    return this.pauseReasons.size > 0
  }

  add(sys: System): this {
    this.systems.push(sys)
    return this
  }

  remove(sys: System): void {
    const i = this.systems.indexOf(sys)
    if (i >= 0) this.systems.splice(i, 1)
  }

  start(): void {
    if (this.disposed) return
    this.loop.start()
  }

  stop(): void {
    this.loop.stop()
  }

  pause(reason = 'user'): void {
    this.pauseReasons.add(reason)
    this.loop.stop()
  }

  resume(reason = 'user'): void {
    this.pauseReasons.delete(reason)
    if (this.pauseReasons.size === 0 && !this.disposed && !this.contextGuard.isLost) {
      this.loop.start()
    }
  }

  step(dt: number): void {
    this.loop.step(dt)
  }

  setTier(name: string): void {
    const next = this.tiers[name]
    if (!next || next === this._tier) return
    this._tier = next
    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].onTier?.(next)
    }
    for (const cb of this.tierListeners) cb(next)
  }

  onTierChange(cb: (tier: QualityTier) => void): () => void {
    this.tierListeners.add(cb)
    return () => this.tierListeners.delete(cb)
  }

  onContext(h: ContextHandlers): () => void {
    return this.contextGuard.add(h)
  }

  async compile(scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    this.mark('compile-start')
    await this.renderer.compileAsync(scene, camera)
    this.mark('compile-end')
  }

  /**
   * Simulate or recover from a WebGPU device loss cleanly without page reload.
   * Used by `wfe qa contextloss` on WebGPU and by applications handling GPU resets.
   */
  async simulateDeviceLoss(durationMs = 200): Promise<void> {
    this.contextGuard.notifyLost({ api: this.backend === 'webgpu' ? 'WebGPU' : 'WebGL2', reason: 'simulated' })
    await new Promise<void>((r) => setTimeout(r, durationMs))
    await this.contextGuard.notifyRestored()
  }

  mark(name: string): void {
    const t = performance.now()
    this.marks.set(name, t)
    try {
      performance.mark('wfe:' + name)
    } catch {}
  }

  private readonly onFrame = (dt: number, elapsed: number, rawDtMs: number): void => {
    const cpuStart = performance.now()
    this.renderer.info.reset()
    const list = this.systems
    for (let i = 0; i < list.length; i++) list[i].update?.(dt, elapsed)
    for (let i = 0; i < list.length; i++) list[i].late?.(dt, elapsed)
    for (let i = 0; i < list.length; i++) list[i].render?.(dt, elapsed)
    const cpuMs = performance.now() - cpuStart
    const renderInfo = this.renderer.info.render as unknown as {
      drawCalls?: number
      calls?: number
      triangles?: number
    }
    const calls = renderInfo.drawCalls ?? renderInfo.calls ?? 0
    const tris = renderInfo.triangles ?? 0
    this.stats.record(rawDtMs, cpuMs, calls, tris)
    this.sample.interval = rawDtMs
    this.sample.submit = cpuMs
    this.sample.draws = calls
    this.sample.triangles = tris
    for (let i = 0; i < list.length; i++) list[i].measured?.(this.sample)
  }

  private readonly handleResize = (): void => {
    const w = Math.max(1, window.innerWidth)
    const h = Math.max(1, window.innerHeight)
    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].resize?.(w, h)
    }
  }

  private readonly handleVisibility = (): void => {
    if (document.hidden) this.pause('hidden')
    else this.resume('hidden')
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.loop.stop()
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.handleResize)
    }
    if (this.pauseOnHidden && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibility)
    }
    for (let i = this.systems.length - 1; i >= 0; i--) {
      this.systems[i].dispose?.()
    }
    this.systems.length = 0
    this.contextGuard.dispose()
    this.renderer.dispose()
  }
}
