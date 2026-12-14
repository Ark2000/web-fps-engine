import * as THREE from 'three/webgpu'
import {
  Fn,
  nodeObject,
  passTexture,
  texture,
  uniform,
  uv,
  vec2,
  vec4,
  float,
  max,
  mix,
  smoothstep,
  luminance,
  context,
} from 'three/tsl'

export interface FastBloomOptions {
  /** Number of pyramid levels (1 = 3 passes, 2 = 4 passes, 3 = 6 passes). Default 2. */
  levels?: number
  /** Starting resolution scale relative to drawing buffer (default 0.25 = quarter-res). */
  resolutionScale?: number
  /** Final composite strength multiplier (default 1.0). */
  strength?: number
  /** Blur spread radius in texels (default 0.65). */
  radius?: number
  /** Luminance extraction threshold (default 0.75). */
  threshold?: number
  /** Smooth ramp width above threshold (default 0.15). */
  smoothWidth?: number
  /** Average four bilinear taps after soft extraction to stabilize small, moving emitters. */
  prefilter?: boolean
}

const _quad = new THREE.QuadMesh(undefined as any)
const _size = new THREE.Vector2()
let _rendererState: any

/**
 * High-performance Dual-Kawase TSL Bloom node built natively for WebGPU + WebGL2.
 * Replaces Three.js's 12-pass 5-mip UnrealBloom with 3..6 quarter-res bilinear Kawase passes,
 * cutting post-processing render passes and GPU queue submits by 50–75%.
 */
export class FastBloomNode extends THREE.Node {
  static get type(): string {
    return 'FastBloomNode'
  }

  inputNode: any
  strength: any
  radius: any
  threshold: any
  smoothWidth: any
  readonly exposure = uniform(1)
  enabled = true
  private ready = false
  private readonly prefilter: boolean
  private readonly quarterTexel = uniform(new THREE.Vector2())

  private readonly _levels: number
  private _resolutionScale: number
  private _targets: THREE.RenderTarget[] = []
  private _upTargets: THREE.RenderTarget[] = []
  private _highPassMat: THREE.NodeMaterial | null = null
  private _downMats: THREE.NodeMaterial[] = []
  private _upMats: THREE.NodeMaterial[] = []
  private _downTexels: any[] = []
  private _upTexels: any[] = []
  private _blurMat: THREE.NodeMaterial | null = null
  private _blurTexel: any = null
  private _textureOutput: any

  constructor(inputNode: any, opts: FastBloomOptions = {}) {
    super('vec4')
    this.inputNode = inputNode
    this.prefilter = !!opts.prefilter && typeof inputNode.sample === 'function'
    this._levels = Math.max(1, Math.min(4, Math.round(opts.levels ?? 2)))
    this._resolutionScale = Math.max(0.125, Math.min(0.5, opts.resolutionScale ?? 0.25))
    this.strength = uniform(opts.strength ?? 1.0)
    this.radius = uniform(opts.radius ?? 0.65)
    this.threshold = uniform(opts.threshold ?? 0.75)
    this.smoothWidth = uniform(opts.smoothWidth ?? 0.15)

    const mkRT = (name: string): THREE.RenderTarget => {
      const rt = new THREE.RenderTarget(1, 1, {
        depthBuffer: false,
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      })
      rt.texture.name = name
      rt.texture.generateMipmaps = false
      return rt
    }

    // Downsample chain: targets[0] = bright extract @ resolutionScale, targets[1..levels-1] = half each step.
    for (let i = 0; i < this._levels; i++) {
      this._targets.push(mkRT(`WfeFastBloom.down${i}`))
    }
    // Single-level needs one ping-pong target for Kawase blur; multi-level uses upsample targets.
    if (this._levels === 1) {
      this._upTargets.push(mkRT('WfeFastBloom.blurA'))
      this._upTargets.push(mkRT('WfeFastBloom.blurB'))
      this._textureOutput = passTexture(this as any, this._upTargets[1].texture)
    } else {
      for (let i = 0; i < this._levels - 1; i++) {
        this._upTargets.push(mkRT(`WfeFastBloom.up${i}`))
      }
      this._textureOutput = passTexture(this as any, this._upTargets[0].texture)
    }

    ;(this as any).updateBeforeType = 'frame'
  }

  get levels(): number {
    return this._levels
  }

  getTextureNode(): any {
    return this._textureOutput
  }

  setResolutionScale(scale: number): this {
    this._resolutionScale = Math.max(0.125, Math.min(0.5, scale))
    return this
  }

  setSize(width: number, height: number): void {
    let w = Math.max(2, Math.floor(width * this._resolutionScale))
    let h = Math.max(2, Math.floor(height * this._resolutionScale))
    this.quarterTexel.value.set(0.25 / w, 0.25 / h)

    for (let i = 0; i < this._levels; i++) {
      const rt = this._targets[i]
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h)
      if (this._downTexels[i]) this._downTexels[i].value.set(1 / w, 1 / h)
      if (i < this._upTargets.length) {
        const ut = this._upTargets[i]
        if (ut.width !== w || ut.height !== h) ut.setSize(w, h)
      }
      if (this._upTexels[i]) this._upTexels[i].value.set(1 / w, 1 / h)
      w = Math.max(2, Math.floor(w / 2))
      h = Math.max(2, Math.floor(h / 2))
    }

    if (this._levels === 1) {
      const rw = this._targets[0].width
      const rh = this._targets[0].height
      for (const ut of this._upTargets) {
        if (ut.width !== rw || ut.height !== rh) ut.setSize(rw, rh)
      }
      if (this._blurTexel) this._blurTexel.value.set(1 / rw, 1 / rh)
    }
  }

  updateBefore(frame: any): boolean | undefined {
    // The output texture must be initialized even when the first frame has zero strength.
    if (!this.enabled && this.ready) return
    const { renderer } = frame
    _rendererState = THREE.RendererUtils.resetRendererState(renderer, _rendererState)

    const size = renderer.getDrawingBufferSize(_size)
    this.setSize(size.width, size.height)

    // 1. High-pass bright extract @ quarter-res
    renderer.setRenderTarget(this._targets[0])
    _quad.material = this._highPassMat!
    _quad.name = 'FastBloom [HighPass]'
    _quad.render(renderer)

    if (this._levels === 1) {
      // 2 passes of wide Kawase tent blur (3 passes total!)
      const matA = this._downMats[0]
      renderer.setRenderTarget(this._upTargets[0])
      _quad.material = matA
      _quad.name = 'FastBloom [Kawase 0]'
      _quad.render(renderer)

      renderer.setRenderTarget(this._upTargets[1])
      _quad.material = this._blurMat!
      _quad.name = 'FastBloom [Kawase 1]'
      _quad.render(renderer)
    } else {
      // 2. Downsample pyramid (5-tap Dual-Kawase downsample)
      for (let i = 1; i < this._levels; i++) {
        renderer.setRenderTarget(this._targets[i])
        _quad.material = this._downMats[i - 1]
        _quad.name = `FastBloom [Down ${i}]`
        _quad.render(renderer)
      }
      // 3. Upsample & accumulate pyramid (8-tap tent upsample + blend)
      for (let i = this._levels - 2; i >= 0; i--) {
        renderer.setRenderTarget(this._upTargets[i])
        _quad.material = this._upMats[i]
        _quad.name = `FastBloom [Up ${i}]`
        _quad.render(renderer)
      }
    }

    THREE.RendererUtils.restoreRendererState(renderer, _rendererState)
    this.ready = true
    return undefined
  }

  setup(builder: any): any {
    const sharedContext = context(builder.getSharedContext())

    // 1. High-pass with soft knee + anti-firefly luminance clamp
    if (!this._highPassMat) {
      const m = new THREE.NodeMaterial()
      m.name = 'WfeFastBloom_HighPass'
      m.contextNode = sharedContext
      m.fragmentNode = Fn(() => {
        const end = this.threshold.add(max(this.smoothWidth, float(0.001)))
        const extract = (col: any) => {
          // Use exposed luminance for the knee and peak compression only. The
          // grade still applies exposure once to both the scene and its glow.
          const lum = luminance(col.rgb).mul(this.exposure)
          const soft = smoothstep(this.threshold, end, lum)
          return col.rgb.mul(soft).div(float(1).add(lum.mul(0.25)))
        }
        if (!this.prefilter) return vec4(extract(this.inputNode), float(1))
        const a = this.quarterTexel
        const b = vec2(a.x, a.y.negate())
        const tap = (st: any) => extract(this.inputNode.sample(st))
        const sum = tap(uv().add(a)).add(tap(uv().sub(a))).add(tap(uv().add(b))).add(tap(uv().sub(b)))
        return vec4(sum.mul(0.25), float(1))
      })()
      m.needsUpdate = true
      this._highPassMat = m
    }

    const makeKawase = (srcTex: THREE.Texture, texelUniform: any, spread: number, name: string, mulStrength = false): THREE.NodeMaterial => {
      const m = new THREE.NodeMaterial()
      m.name = name
      m.fragmentNode = Fn(() => {
        const st = uv()
        const o = texelUniform.mul(this.radius.add(float(spread)))
        const c = texture(srcTex, st).rgb.mul(4.0)
        const d1 = texture(srcTex, st.add(vec2(o.x, o.y))).rgb
        const d2 = texture(srcTex, st.add(vec2(o.x.negate(), o.y))).rgb
        const d3 = texture(srcTex, st.add(vec2(o.x, o.y.negate()))).rgb
        const d4 = texture(srcTex, st.add(vec2(o.x.negate(), o.y.negate()))).rgb
        let sum = c.add(d1).add(d2).add(d3).add(d4).mul(0.125)
        if (mulStrength) sum = sum.mul(this.strength)
        return vec4(sum, float(1.0))
      })()
      m.needsUpdate = true
      return m
    }

    if (this._levels === 1) {
      if (!this._downMats.length) {
        const u0 = uniform(new THREE.Vector2(1 / 320, 1 / 180))
        this._downTexels = [u0]
        this._blurTexel = u0
        this._downMats.push(makeKawase(this._targets[0].texture, u0, 0.5, 'WfeFastBloom_Kawase0', false))
        this._blurMat = makeKawase(this._upTargets[0].texture, u0, 1.5, 'WfeFastBloom_Kawase1', true)
      }
    } else if (!this._downMats.length) {
      for (let i = 0; i < this._levels; i++) {
        this._downTexels.push(uniform(new THREE.Vector2(1 / 320, 1 / 180)))
        this._upTexels.push(uniform(new THREE.Vector2(1 / 320, 1 / 180)))
      }
      for (let i = 1; i < this._levels; i++) {
        this._downMats.push(
          makeKawase(this._targets[i - 1].texture, this._downTexels[i - 1], 0.5, `WfeFastBloom_Down${i}`, false),
        )
      }
      for (let i = this._levels - 2; i >= 0; i--) {
        const lowerTex = i === this._levels - 2 ? this._targets[i + 1].texture : this._upTargets[i + 1].texture
        const baseTex = this._targets[i].texture
        const uTexel = this._upTexels[i + 1]
        const isFinal = i === 0
        const m = new THREE.NodeMaterial()
        m.name = `WfeFastBloom_Up${i}`
        m.fragmentNode = Fn(() => {
          const st = uv()
          const o = uTexel.mul(this.radius.add(float(0.85)))
          const h1 = texture(lowerTex, st.add(vec2(o.x.negate(), float(0.0)))).rgb
          const h2 = texture(lowerTex, st.add(vec2(o.x, float(0.0)))).rgb
          const v1 = texture(lowerTex, st.add(vec2(float(0.0), o.y.negate()))).rgb
          const v2 = texture(lowerTex, st.add(vec2(float(0.0), o.y))).rgb
          const d1 = texture(lowerTex, st.add(vec2(o.x.negate(), o.y.negate()))).rgb.mul(2.0)
          const d2 = texture(lowerTex, st.add(vec2(o.x, o.y.negate()))).rgb.mul(2.0)
          const d3 = texture(lowerTex, st.add(vec2(o.x.negate(), o.y))).rgb.mul(2.0)
          const d4 = texture(lowerTex, st.add(vec2(o.x, o.y))).rgb.mul(2.0)
          const up = h1.add(h2).add(v1).add(v2).add(d1).add(d2).add(d3).add(d4).div(12.0)
          const base = texture(baseTex, st).rgb
          let out = mix(base, up, float(0.62)).add(up.mul(0.35))
          if (isFinal) out = out.mul(this.strength)
          return vec4(out, float(1.0))
        })()
        m.needsUpdate = true
        this._upMats[i] = m
      }
    }

    return this._textureOutput
  }

  dispose(): void {
    for (const rt of this._targets) rt.dispose()
    for (const rt of this._upTargets) rt.dispose()
    this._highPassMat?.dispose()
    this._blurMat?.dispose()
    for (const m of this._downMats) m.dispose()
    for (const m of this._upMats) m?.dispose()
    super.dispose()
  }
}

export const fastBloom = (inputNode: any, opts?: FastBloomOptions): any =>
  nodeObject(new FastBloomNode(nodeObject(inputNode), opts))
