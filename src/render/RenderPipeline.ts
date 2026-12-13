import * as THREE from 'three'
import type { Engine, System } from '../core/Engine'
import type { QualityTier } from '../core/Quality'
import { expandWfeChunks } from './chunks/glsl'
import { createFullscreenPass, type FullscreenPass } from './fullscreen'
import { createHdrTarget } from './HdrTarget'
import { DynamicResolution, type DynamicResolutionOptions } from './DynamicResolution'
import { BloomPass, type BloomOptions } from './passes/BloomPass'
import { AOPass, type AOOptions } from './passes/AOPass'
import { AlphaPrepass } from './passes/AlphaPrepass'

export interface CustomPass {
  name: string
  before?: 'scene' | 'bloom' | 'ao' | 'grade'
  resize?(width: number, height: number): void
  render(renderer: THREE.WebGLRenderer, dt: number, elapsed: number): void
  dispose?(): void
}

export interface RenderPipelineOptions {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  gradeFragment: string
  gradeUniforms?: Record<string, THREE.IUniform>
  bloom?: BloomOptions | false
  ao?: AOOptions | false
  alphaPrepassLayer?: number
  dynamicResolution?: DynamicResolutionOptions | false
  /** Override probed HDR format if a game strictly needs RGBA16F or RGBA8. */
  hdrFormat?: 'R11F_G11F_B10F' | 'RGBA16F' | 'RGBA8'
}

export class RenderPipeline implements System {
  readonly engine: Engine
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly bloom: BloomPass | null
  readonly ao: AOPass | null
  readonly alphaPrepass: AlphaPrepass | null
  readonly dynRes: DynamicResolution | null
  readonly gradeUniforms: Record<string, THREE.IUniform>

  alphaPrepassEnabled = true
  private readonly bloomStart: number
  private sceneTarget: THREE.WebGLRenderTarget
  private gradePass: FullscreenPass
  private readonly customPasses: CustomPass[] = []
  private width = 1
  private height = 1
  private cssWidth = 1
  private cssHeight = 1
  private userScale = 1
  private readonly hdrFormat: 'R11F_G11F_B10F' | 'RGBA16F' | 'RGBA8'

  constructor(engine: Engine, opts: RenderPipelineOptions) {
    this.engine = engine
    this.scene = opts.scene
    this.camera = opts.camera
    this.hdrFormat = opts.hdrFormat ?? engine.caps.hdrFormat

    const samples = this.effectiveSamples(engine.tier)
    this.sceneTarget = createHdrTarget(16, 16, {
      depth: true,
      samples,
      format: this.hdrFormat,
    })

    this.bloomStart = opts.bloom && typeof opts.bloom === 'object' ? (opts.bloom.start ?? 1) : 1
    this.bloom =
      opts.bloom === false
        ? null
        : new BloomPass({
            levels: engine.tier.bloomLevels,
            format: this.hdrFormat,
            ...opts.bloom,
          })

    this.ao =
      opts.ao === false
        ? null
        : new AOPass({
            mode: engine.tier.ao,
            ...opts.ao,
          })

    this.alphaPrepass =
      opts.alphaPrepassLayer !== undefined ? new AlphaPrepass(opts.alphaPrepassLayer) : null

    this.dynRes =
      opts.dynamicResolution === false ? null : new DynamicResolution(opts.dynamicResolution)

    this.gradeUniforms = {
      tScene: { value: this.sceneTarget.texture },
      tDepth: { value: this.sceneTarget.depthTexture },
      tBloom: { value: this.bloom ? this.bloom.texture : null },
      tAO: { value: this.ao ? this.ao.texture : null },
      uPixel: { value: new THREE.Vector2(1, 1) },
      uNearFar: { value: new THREE.Vector2(this.camera.near, this.camera.far) },
      uInvProj: { value: this.camera.projectionMatrixInverse },
      uTime: { value: 0 },
      uFxaa: { value: engine.tier.aa === 'fxaa' ? 1 : 0 },
      uBloomStrength: { value: this.bloom ? this.bloom.strength : 0 },
      uAOStrength: { value: engine.tier.ao === 'off' ? 0 : 1 },
      ...(opts.gradeUniforms ?? {}),
    }

    this.gradePass = createFullscreenPass(expandWfeChunks(opts.gradeFragment), this.gradeUniforms)

    const w = typeof window !== 'undefined' ? window.innerWidth : 1280
    const h = typeof window !== 'undefined' ? window.innerHeight : 720
    this.resize(w, h)
  }

  get renderWidth(): number {
    return this.width
  }

  get renderHeight(): number {
    return this.height
  }

  get target(): THREE.WebGLRenderTarget {
    return this.sceneTarget
  }

  private effectiveSamples(tier: QualityTier): number {
    if (this.engine.caps.software || tier.msaa === 0) return 0
    return Math.min(tier.msaa, this.engine.caps.maxSamples)
  }

  setUserScale(scale: number): void {
    this.userScale = Math.max(0.5, Math.min(1.5, scale))
    this.resize(this.cssWidth, this.cssHeight)
  }

  addPass(pass: CustomPass): void {
    this.customPasses.push(pass)
    pass.resize?.(this.width, this.height)
  }

  onTier(tier: QualityTier): void {
    const samples = this.effectiveSamples(tier)
    if (this.sceneTarget.samples !== samples) {
      this.sceneTarget.dispose()
      this.sceneTarget = createHdrTarget(this.width, this.height, {
        depth: true,
        samples,
        format: this.hdrFormat,
      })
      this.gradeUniforms.tScene.value = this.sceneTarget.texture
      this.gradeUniforms.tDepth.value = this.sceneTarget.depthTexture
    }
    this.gradeUniforms.uFxaa.value = tier.aa === 'fxaa' ? 1 : 0
    this.gradeUniforms.uAOStrength.value = tier.ao === 'off' ? 0 : 1
    this.bloom?.configure(tier.bloomLevels, this.bloomStart, this.width, this.height, this.hdrFormat)
    if (this.bloom) {
      this.gradeUniforms.tBloom.value = this.bloom.texture
      this.gradeUniforms.uBloomStrength.value = this.bloom.strength
    }
    this.ao?.setMode(tier.ao, this.width, this.height)
    if (this.ao) this.gradeUniforms.tAO.value = this.ao.texture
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
    this.engine.renderer.setSize(w, h, false)
    this.camera.aspect = this.cssWidth / this.cssHeight
    this.camera.updateProjectionMatrix()

    this.sceneTarget.setSize(w, h)
    this.bloom?.resize(w, h)
    this.ao?.resize(w, h)
    this.gradeUniforms.uPixel.value.set(1 / w, 1 / h)
    this.gradeUniforms.uNearFar.value.set(this.camera.near, this.camera.far)

    for (let i = 0; i < this.customPasses.length; i++) {
      this.customPasses[i].resize?.(w, h)
    }
  }

  render(dt: number, elapsed = 0): void {
    const renderer = this.engine.renderer
    if (this.dynRes?.update(dt, this.engine.stats)) {
      this.resize(this.cssWidth, this.cssHeight)
    }

    for (let i = 0; i < this.customPasses.length; i++) {
      if (this.customPasses[i].before === 'scene') {
        this.customPasses[i].render(renderer, dt, elapsed)
      }
    }

    // Main scene pass
    renderer.setRenderTarget(this.sceneTarget)
    renderer.clear()
    if (this.alphaPrepass && this.alphaPrepassEnabled) {
      const prevMask = this.camera.layers.mask
      this.camera.layers.disable(this.alphaPrepass.layer)
      renderer.render(this.scene, this.camera)
      this.camera.layers.mask = prevMask
      this.alphaPrepass.render(renderer, this.scene, this.camera)
    } else if (this.alphaPrepass) {
      const prevMask = this.camera.layers.mask
      this.camera.layers.enable(this.alphaPrepass.layer)
      renderer.render(this.scene, this.camera)
      this.camera.layers.mask = prevMask
    } else {
      renderer.render(this.scene, this.camera)
    }

    for (let i = 0; i < this.customPasses.length; i++) {
      if (this.customPasses[i].before === 'bloom') {
        this.customPasses[i].render(renderer, dt, elapsed)
      }
    }

    if (this.bloom) {
      this.bloom.render(renderer, this.sceneTarget)
      this.gradeUniforms.tBloom.value = this.bloom.texture
    }

    if (this.ao && this.sceneTarget.depthTexture) {
      this.ao.render(renderer, this.sceneTarget.depthTexture, this.camera.near, this.camera.far)
      this.gradeUniforms.tAO.value = this.ao.texture
    }

    for (let i = 0; i < this.customPasses.length; i++) {
      const b = this.customPasses[i].before
      if (b === 'ao' || b === 'grade' || b === undefined) {
        this.customPasses[i].render(renderer, dt, elapsed)
      }
    }

    this.gradeUniforms.uTime.value = elapsed
    this.gradeUniforms.uNearFar.value.set(this.camera.near, this.camera.far)
    this.gradePass.render(renderer, null)
  }

  dispose(): void {
    this.sceneTarget.dispose()
    this.bloom?.dispose()
    this.ao?.dispose()
    this.gradePass.dispose()
    for (let i = 0; i < this.customPasses.length; i++) {
      this.customPasses[i].dispose?.()
    }
    this.customPasses.length = 0
  }
}
