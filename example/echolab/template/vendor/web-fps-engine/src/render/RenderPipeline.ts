import * as THREE from 'three/webgpu'
import { pass, uniform, screenUV, vec2, vec3, vec4, float, clamp } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { FastBloomNode, fastBloom } from './FastBloomNode'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { ao as gtao } from 'three/addons/tsl/display/GTAONode.js'
import type { Engine, System } from '../core/Engine'
import type { QualityTier } from '../core/Quality'
import { DynamicResolution, type DynamicResolutionOptions } from './DynamicResolution'
import { AutoExposure, type AutoExposureOptions } from './AutoExposure'
import { ExposureMeter } from './ExposureMeter'
import { buildDefaultGradeNode } from './chunks/tsl'

export interface BloomConfig {
  strength?: number
  radius?: number
  threshold?: number
  smoothWidth?: number
  /** Evaluate the highlight threshold after exposure, keeping the bloom signal scene-linear. */
  exposureAware?: boolean
  /**
   * `'fast'` (default): quarter-res Dual-Kawase TSL bloom (3..6 passes matching `tier.bloomLevels`).
   * `'cinema'`: Three.js 5-mip separable Gaussian bloom (12 passes).
   */
  mode?: 'fast' | 'cinema'
  /** Override mip level count in `'fast'` mode (1..4). Defaults to `tier.bloomLevels`. */
  levels?: number
  /** Override starting resolution scale in `'fast'` mode (default 0.25). */
  resolutionScale?: number
}

export interface AOConfig {
  radius?: number
  distanceExponent?: number
  thickness?: number
  scale?: number
  samples?: number
  resolutionScale?: number
}

export interface GradeContext {
  /** Linear HDR scene color (`vec4` texture node). */
  color: any
  /** Hardware depth texture node (`float` in [0, 1]). */
  depth: any
  /** Linear view-space distance from camera in world units (`float` > 0). */
  viewDistance: any
  /** Normalized linear depth in [0, 1]. */
  linearDepth: any
  /** Bloom contribution (`vec4`, or `vec4(0)` when bloom is disabled). */
  bloom: any
  /** Ambient occlusion visibility (`float` in [0, 1], or `1.0` when AO is disabled). */
  ao: any
  /** Screen UV (`vec2` in [0, 1]). */
  uv: any
  /** 1 / renderSize (`uniform(vec2)`). */
  pixel: any
  /** Elapsed time in seconds (`uniform(float)`). */
  time: any
  /** Camera near plane (`uniform(float)`). */
  near: any
  /** Camera far plane (`uniform(float)`). */
  far: any
  /** Bloom strength uniform (`uniform(float)`). */
  bloomStrength: any
  /** AO strength uniform (`uniform(float)`). */
  aoStrength: any
  /** Effective exposure uniform (manual gain × adaptation). Apply once before tone mapping. */
  exposure: any
  /** Vignette strength uniform (`uniform(float)`). */
  vignetteStrength: any
  /** Film grain strength uniform (`uniform(float)`). */
  grainStrength: any
  /** Source color grade warmth uniform (`uniform(float)`). */
  warmth: any
  /** Source color grade micro-contrast uniform (`uniform(float)`). */
  contrast: any
  /** Sample the same perspective ray across colour, depth, bloom and AO.
   * For optical distortion, use this before the display-space grade. */
  sampleAt: (uv: any) => { color: any; depth: any; viewDistance: any; bloom: any; ao: any }
  /** Direct access to the underlying TSL scene pass node. */
  scenePass: any
}

export type GradeNodeBuilder = (ctx: GradeContext) => any

export interface RenderPipelineOptions {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  /**
   * Custom TSL grading function returning a final sRGB `vec4` node.
   * Omit to use the engine's built-in Source-inspired ACES filmic grade.
   */
  gradeNode?: GradeNodeBuilder
  bloom?: BloomConfig | false
  ao?: AOConfig | false
  dynamicResolution?: DynamicResolutionOptions | false
  /** Manual linear gain. The public exposure uniform retains this value during adaptation. */
  exposure?: number
  /** Disabled by default. true uses the built-in meter settings. */
  autoExposure?: boolean | AutoExposureOptions
  vignette?: number
  grain?: number
  warmth?: number
  contrast?: number
}

/**
 * WebGPU-first TSL RenderPipeline built on `THREE.RenderPipeline` (`three/webgpu`).
 * Compiles natively to WGSL on WebGPU and falls back transparently to WebGL2.
 * Provides HDR scene pass, Bloom, half-res GTAO, customizable TSL grading, FXAA,
 * quality-tier live switching, and quantized dynamic resolution.
 */
export class RenderPipeline implements System {
  readonly engine: Engine
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly pipeline: THREE.RenderPipeline
  readonly dynRes: DynamicResolution | null
  readonly autoExposure: AutoExposure

  readonly uniforms: {
    pixel: { value: THREE.Vector2 }
    time: { value: number }
    near: { value: number }
    far: { value: number }
    bloomStrength: { value: number }
    aoStrength: { value: number }
    exposure: { value: number }
    vignetteStrength: { value: number }
    grainStrength: { value: number }
    warmth: { value: number }
    contrast: { value: number }
  }

  private readonly gradeBuilder: GradeNodeBuilder
  private readonly bloomCfg: BloomConfig | false
  private readonly aoCfg: AOConfig | false
  private readonly gradeExposure = uniform(1)
  private readonly exposureAwareBloom: boolean
  private meter: ExposureMeter | null = null
  private lastElapsed?: number
  private scenePass: any
  private bloomNode: any = null
  private aoNode: any = null
  private width = 1
  private height = 1
  private cssWidth = 1
  private cssHeight = 1
  private userScale = 1

  constructor(engine: Engine, opts: RenderPipelineOptions) {
    this.engine = engine
    this.scene = opts.scene
    this.camera = opts.camera
    this.bloomCfg = opts.bloom === undefined ? {} : opts.bloom
    this.aoCfg = opts.ao === undefined ? {} : opts.ao
    this.autoExposure = new AutoExposure(opts.autoExposure ?? false)
    this.exposureAwareBloom = this.bloomCfg !== false &&
      (this.bloomCfg.exposureAware ?? this.autoExposure.enabled)
    this.gradeExposure.value = opts.exposure ?? 1
    this.gradeBuilder = opts.gradeNode ?? ((ctx) => buildDefaultGradeNode(ctx))
    this.dynRes =
      opts.dynamicResolution === false ? null : new DynamicResolution(opts.dynamicResolution)

    const bloomOn = this.bloomCfg !== false && engine.tier.bloomLevels > 0
    const aoOn = this.aoCfg !== false && engine.tier.ao !== 'off'

    this.uniforms = {
      pixel: uniform(new THREE.Vector2(1 / 1280, 1 / 720)),
      time: uniform(0),
      near: uniform(this.camera.near),
      far: uniform(this.camera.far),
      bloomStrength: uniform(bloomOn ? (typeof this.bloomCfg === 'object' ? (this.bloomCfg.strength ?? 0.35) : 0.35) : 0),
      aoStrength: uniform(aoOn ? 1 : 0),
      exposure: uniform(opts.exposure ?? 1.0),
      vignetteStrength: uniform(opts.vignette ?? 0.28),
      grainStrength: uniform(opts.grain ?? 0.018),
      warmth: uniform(opts.warmth ?? 0.35),
      contrast: uniform(opts.contrast ?? 0.12),
    }

    this.pipeline = new THREE.RenderPipeline(engine.renderer)
    // Our grade node outputs display-referred sRGB so FXAA runs post-tonemap cleanly.
    this.pipeline.outputColorTransform = false
    this.rebuildGraph(engine.tier)

    const w = typeof window !== 'undefined' ? window.innerWidth : 1280
    const h = typeof window !== 'undefined' ? window.innerHeight : 720
    this.resize(w, h)
  }

  get renderWidth(): number {
    return this.width
  }

  get effectiveExposure(): number {
    return this.uniforms.exposure.value * this.autoExposure.multiplier
  }

  get renderHeight(): number {
    return this.height
  }

  setUserScale(scale: number): void {
    this.userScale = Math.max(0.5, Math.min(1.5, scale))
    this.resize(this.cssWidth, this.cssHeight)
  }

  /** Rebuild the TSL post-processing node graph for a given quality tier. */
  rebuildGraph(tier: QualityTier): void {
    this.releaseGraph()
    this.scenePass = pass(this.scene, this.camera)
    const sceneColor = this.scenePass.getTextureNode('output')
    const sceneDepth = this.scenePass.getTextureNode('depth')
    const viewDistance = this.scenePass.getViewZNode().negate()
    const linearDepth = this.scenePass.getLinearDepthNode()

    const useBloom = this.bloomCfg !== false && tier.bloomLevels > 0
    let bloomOut: any = vec4(0.0, 0.0, 0.0, 0.0)
    if (useBloom) {
      const cfg = typeof this.bloomCfg === 'object' ? this.bloomCfg : {}
      const strength = cfg.strength ?? 0.35
      const radius = cfg.radius ?? 0.45
      const threshold = cfg.threshold ?? 0.9
      const useCinema = cfg.mode === 'cinema' || (cfg.mode === undefined && tier.bloomLevels >= 4)
      if (useCinema) {
        this.bloomNode = bloom(sceneColor, 1.0, radius, threshold)
        if (cfg.smoothWidth !== undefined && this.bloomNode.smoothWidth) {
          this.bloomNode.smoothWidth.value = cfg.smoothWidth
        }
      } else {
        this.bloomNode = fastBloom(sceneColor, {
          strength: 1.0,
          radius,
          threshold,
          smoothWidth: cfg.smoothWidth ?? 0.15,
          levels: cfg.levels ?? tier.bloomLevels,
          resolutionScale: cfg.resolutionScale ?? 0.25,
          prefilter: this.exposureAwareBloom,
        })
      }
      this.uniforms.bloomStrength.value = strength
      bloomOut = this.bloomNode
    } else {
      this.bloomNode = null
      this.uniforms.bloomStrength.value = 0
    }

    const useAO = this.aoCfg !== false && tier.ao !== 'off'
    let aoOut: any = float(1.0)
    if (useAO) {
      const cfg = typeof this.aoCfg === 'object' ? this.aoCfg : {}
      // Reconstructs view normals from depth automatically (no extra MRT G-buffer pass needed).
      this.aoNode = gtao(sceneDepth, null as any, this.camera)
      this.aoNode.resolutionScale = cfg.resolutionScale ?? (tier.ao === 'full' ? 1.0 : 0.5)
      if (cfg.radius !== undefined) this.aoNode.radius.value = cfg.radius
      if (cfg.distanceExponent !== undefined) this.aoNode.distanceExponent.value = cfg.distanceExponent
      if (cfg.thickness !== undefined) this.aoNode.thickness.value = cfg.thickness
      if (cfg.scale !== undefined) this.aoNode.scale.value = cfg.scale
      if (cfg.samples !== undefined) this.aoNode.samples.value = cfg.samples
      else this.aoNode.samples.value = tier.ao === 'full' ? 12 : 8
      this.uniforms.aoStrength.value = 1
      aoOut = clamp(this.aoNode.getTextureNode().r, 0.0, 1.0)
    } else {
      this.aoNode = null
      this.uniforms.aoStrength.value = 0
    }

    const bloomTexture = this.bloomNode?.getTextureNode()
    const aoTexture = this.aoNode?.getTextureNode()
    const ctx: GradeContext = {
      color: sceneColor,
      depth: sceneDepth,
      viewDistance,
      linearDepth,
      bloom: bloomOut,
      ao: aoOut,
      uv: screenUV,
      pixel: this.uniforms.pixel,
      time: this.uniforms.time,
      near: this.uniforms.near,
      far: this.uniforms.far,
      bloomStrength: this.uniforms.bloomStrength,
      aoStrength: this.uniforms.aoStrength,
      exposure: this.gradeExposure,
      vignetteStrength: this.uniforms.vignetteStrength,
      grainStrength: this.uniforms.grainStrength,
      warmth: this.uniforms.warmth,
      contrast: this.uniforms.contrast,
      sampleAt: (uv: any) => {
        const depth = sceneDepth.sample(uv).r
        const near = this.uniforms.near as any
        const far = this.uniforms.far as any
        return {
          color: sceneColor.sample(uv),
          depth,
          viewDistance: near.mul(far).div(far.sub(depth.mul(far.sub(near)))),
          bloom: bloomTexture ? bloomTexture.sample(uv) : bloomOut,
          ao: aoTexture ? clamp(aoTexture.sample(uv).r, 0.0, 1.0) : aoOut,
        }
      },
      scenePass: this.scenePass,
    }

    const graded = this.gradeBuilder(ctx)
    this.pipeline.outputNode = tier.aa === 'fxaa' ? fxaa(graded) : graded
    this.pipeline.needsUpdate = true
  }

  onTier(tier: QualityTier): void {
    this.rebuildGraph(tier)
    this.dynRes?.reset()
    this.resize(this.cssWidth, this.cssHeight)
  }

  resize(cssWidth: number, cssHeight: number): void {
    this.cssWidth = Math.max(1, cssWidth)
    this.cssHeight = Math.max(1, cssHeight)
    const tier = this.engine.tier
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    const capScale = Math.sqrt(tier.maxPixels / (this.cssWidth * this.cssHeight))
    const dynScale = this.dynRes ? this.dynRes.scale : 1
    const ratio = Math.min(dpr, tier.dpr, capScale) * this.userScale * dynScale
    const w = Math.max(160, Math.round(this.cssWidth * ratio))
    const h = Math.max(90, Math.round(this.cssHeight * ratio))

    this.width = w
    this.height = h
    this.engine.renderer.setPixelRatio(1)
    this.engine.renderer.setSize(w, h, false)
    this.camera.aspect = this.cssWidth / this.cssHeight
    this.camera.updateProjectionMatrix()

    this.uniforms.pixel.value.set(1 / w, 1 / h)
    this.uniforms.near.value = this.camera.near
    this.uniforms.far.value = this.camera.far
  }

  render(dt: number, elapsed?: number): void {
    if (this.dynRes?.update(dt, this.engine.stats)) {
      this.resize(this.cssWidth, this.cssHeight)
    }
    this.uniforms.time.value = elapsed ?? 0
    this.uniforms.near.value = this.camera.near
    this.uniforms.far.value = this.camera.far
    // Multiple views of the same simulation frame must share the same exposure.
    const advance = elapsed === undefined || elapsed !== this.lastElapsed
    if (elapsed !== undefined && this.lastElapsed !== undefined &&
      (elapsed < this.lastElapsed || elapsed - this.lastElapsed > 0.35)) this.autoExposure.invalidate()
    this.lastElapsed = elapsed
    if (advance && !this.engine.isPaused) this.autoExposure.update(dt)
    this.gradeExposure.value = this.effectiveExposure
    if (this.bloomNode && this.bloomCfg) {
      const gain = Math.max(1e-4, this.gradeExposure.value)
      if (this.bloomNode instanceof FastBloomNode) {
        this.bloomNode.enabled = this.uniforms.bloomStrength.value !== 0
        if (this.exposureAwareBloom) this.bloomNode.exposure.value = gain
      } else if (this.exposureAwareBloom) {
        this.bloomNode.threshold.value = (this.bloomCfg.threshold ?? 0.9) / gain
        this.bloomNode.smoothWidth.value = (this.bloomCfg.smoothWidth ?? 0.15) / gain
      }
    }
    this.pipeline.render()
    if (advance && !this.engine.isPaused && this.autoExposure.needsSample) {
      void this.autoExposure.capture(() => {
        const { foregroundDistance, centerWeight } = this.autoExposure.options
        this.meter ??= new ExposureMeter(this.scenePass.renderTarget, foregroundDistance, centerWeight)
        return this.meter.read(this.engine.renderer, this.camera)
      })
    }
  }

  private releaseGraph(): void {
    this.autoExposure.invalidate()
    this.meter?.dispose()
    this.meter = null
    this.bloomNode?.dispose()
    this.aoNode?.dispose()
    this.scenePass?.dispose()
  }

  dispose(): void {
    this.releaseGraph()
    this.pipeline.dispose()
  }
}
