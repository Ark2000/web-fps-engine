import * as THREE from 'three'
import type { HdrFormat } from '../../core/Caps'
import { createFullscreenPass, type FullscreenPass } from '../fullscreen'
import { createHdrTarget } from '../HdrTarget'

const DOWN_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uPrefilter;
uniform float uThreshold;
uniform float uKnee;
vec3 q(vec2 o) { return texture2D(uSrc, vUv + o * uTexel).rgb; }
void main() {
  vec3 a = q(vec2(-1., -1.)), b = q(vec2(1., -1.)), c = q(vec2(-1., 1.)), d = q(vec2(1., 1.));
  vec3 e = q(vec2(-2., 0.)),  f = q(vec2(2., 0.)),  g = q(vec2(0., -2.)), h = q(vec2(0., 2.)), m = q(vec2(0.));
  vec3 col = (a + b + c + d) * 0.125 + (e + f + g + h) * 0.0625 + m * 0.25;
  if (uPrefilter > 0.5) {
    col = min(col, vec3(24.0));
    float br = max(col.r, max(col.g, col.b));
    float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = (soft * soft) / (4.0 * uKnee + 1e-4);
    col *= max(soft, br - uThreshold) / max(br, 1e-4);
    col += m * 0.012;
  }
  gl_FragColor = vec4(col, 1.0);
}
`

const UP_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uTexel;
vec3 q(float x, float y) { return texture2D(uSrc, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 s = q(-1., -1.) + q(1., -1.) + q(-1., 1.) + q(1., 1.)
         + 2.0 * (q(0., -1.) + q(0., 1.) + q(-1., 0.) + q(1., 0.))
         + 4.0 * q(0., 0.);
  gl_FragColor = vec4(s * 0.0625, 1.0);
}
`

export interface BloomOptions {
  levels?: number
  start?: number
  threshold?: number
  knee?: number
  format?: HdrFormat
}

export class BloomPass {
  private mips: THREE.WebGLRenderTarget[] = []
  private readonly down: FullscreenPass
  private readonly up: FullscreenPass
  private readonly downU: Record<string, THREE.IUniform>
  private readonly upU: Record<string, THREE.IUniform>
  private levels: number
  private start: number
  private format: HdrFormat

  constructor(opts: BloomOptions = {}) {
    this.levels = Math.max(1, opts.levels ?? 4)
    this.start = Math.max(1, opts.start ?? 1)
    this.format = opts.format ?? 'RGBA16F'

    this.downU = {
      uSrc: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uPrefilter: { value: 0 },
      uThreshold: { value: opts.threshold ?? 0.62 },
      uKnee: { value: opts.knee ?? 0.42 },
    }
    this.upU = {
      uSrc: { value: null },
      uTexel: { value: new THREE.Vector2() },
    }
    this.down = createFullscreenPass(DOWN_FRAG, this.downU, THREE.NoBlending)
    this.up = createFullscreenPass(UP_FRAG, this.upU, THREE.AdditiveBlending)
    this.rebuildTargets(64, 64)
  }

  get texture(): THREE.Texture {
    return this.mips[0].texture
  }

  get strength(): number {
    return 1.15 / Math.sqrt(this.levels)
  }

  configure(levels: number, start: number, width: number, height: number, format?: HdrFormat): void {
    const nextLevels = Math.max(1, levels)
    const nextStart = Math.max(1, start)
    const nextFmt = format ?? this.format
    const countChanged = nextLevels !== this.levels || nextFmt !== this.format
    this.levels = nextLevels
    this.start = nextStart
    this.format = nextFmt
    if (countChanged) {
      this.rebuildTargets(width, height)
    } else {
      this.resize(width, height)
    }
  }

  private rebuildTargets(width: number, height: number): void {
    for (let i = 0; i < this.mips.length; i++) this.mips[i].dispose()
    this.mips = []
    for (let i = 0; i < this.levels; i++) {
      const k = 1 << (i + this.start)
      this.mips.push(
        createHdrTarget(Math.max(1, Math.ceil(width / k)), Math.max(1, Math.ceil(height / k)), {
          depth: false,
          format: this.format,
        }),
      )
    }
  }

  resize(width: number, height: number): void {
    for (let i = 0; i < this.mips.length; i++) {
      const k = 1 << (i + this.start)
      const w = Math.max(1, Math.ceil(width / k))
      const h = Math.max(1, Math.ceil(height / k))
      if (this.mips[i].width !== w || this.mips[i].height !== h) {
        this.mips[i].setSize(w, h)
      }
    }
  }

  render(renderer: THREE.WebGLRenderer, source: THREE.WebGLRenderTarget): void {
    let src = source
    for (let i = 0; i < this.mips.length; i++) {
      const ratio = i === 0 ? 1 << (this.start - 1) : 1
      this.downU.uSrc.value = src.texture
      this.downU.uTexel.value.set(ratio / src.width, ratio / src.height)
      this.downU.uPrefilter.value = i === 0 ? 1 : 0
      this.down.render(renderer, this.mips[i])
      src = this.mips[i]
    }
    const prevAutoClear = renderer.autoClear
    renderer.autoClear = false
    for (let i = this.mips.length - 1; i > 0; i--) {
      this.upU.uSrc.value = this.mips[i].texture
      this.upU.uTexel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height)
      this.up.render(renderer, this.mips[i - 1])
    }
    renderer.autoClear = prevAutoClear
  }

  dispose(): void {
    for (let i = 0; i < this.mips.length; i++) this.mips[i].dispose()
    this.mips.length = 0
    this.down.dispose()
    this.up.dispose()
  }
}
