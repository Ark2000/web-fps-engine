import * as THREE from 'three'
import { createFullscreenPass, type FullscreenPass } from '../fullscreen'

const AO_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uDepth;
uniform vec2 uPixel;
uniform vec2 uNearFar;
uniform float uRadius;
uniform float uStrength;
uniform float uMaxDist;

float zAt(vec2 uv) {
  float d = texture2D(uDepth, uv).r;
  return (uNearFar.x * uNearFar.y) / max(1e-5, uNearFar.y - d * (uNearFar.y - uNearFar.x));
}
float hash(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  float z = zAt(vUv);
  if (z >= uMaxDist) {
    gl_FragColor = vec4(1.0);
    return;
  }
  float o = 0.0;
  float a = hash(gl_FragCoord.xy) * 6.2831853;
  vec2 d = vec2(cos(a), sin(a));
  vec2 r = vec2(uPixel.x / max(1e-6, uPixel.y), 1.0) * clamp(uRadius / z, 0.002, 0.11);
  for (int i = 0; i < 5; i++) {
    float t = (float(i) + 0.7) * 0.2;
    vec2 offset = d * r * t * t;
    float A = z - zAt(vUv + offset);
    float B = z - zAt(vUv - offset);
    float extent = 0.04 + 0.38 * t;
    float ao1 = max(0.0, A - 0.0015 * z) / (abs(A) + 0.019 * t + 0.001) * max(0.0, 1.0 - abs(A) / extent);
    float ao2 = max(0.0, B - 0.0015 * z) / (abs(B) + 0.019 * t + 0.001) * max(0.0, 1.0 - abs(B) / extent);
    o += min(1.0, (ao1 + ao2) * smoothstep(0.001, 0.018 * t + 0.004, A + B));
    d = mat2(-0.737, 0.676, -0.676, -0.737) * d;
  }
  float ao = 1.0 - clamp(o * 0.165 * uStrength, 0.0, 0.55);
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}
`

const BILATERAL_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uAO;
uniform sampler2D uDepth;
uniform vec2 uAxis;
uniform vec2 uNearFar;

float zAt(vec2 uv) {
  float d = texture2D(uDepth, uv).r;
  return (uNearFar.x * uNearFar.y) / max(1e-5, uNearFar.y - d * (uNearFar.y - uNearFar.x));
}

void main() {
  float cZ = zAt(vUv);
  float sum = texture2D(uAO, vUv).r * 0.32;
  float wSum = 0.32;
  for (int i = -2; i <= 2; i++) {
    if (i == 0) continue;
    vec2 uv = vUv + uAxis * float(i);
    float z = zAt(uv);
    float w = exp(-abs(z - cZ) * 4.0) * (abs(i) == 1 ? 0.22 : 0.12);
    sum += texture2D(uAO, uv).r * w;
    wSum += w;
  }
  float v = sum / max(1e-4, wSum);
  gl_FragColor = vec4(v, v, v, 1.0);
}
`

const BILATERAL_SINGLE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uAO;
uniform sampler2D uDepth;
uniform vec2 uPixel;
uniform vec2 uNearFar;

float zAt(vec2 uv) {
  float d = texture2D(uDepth, uv).r;
  return (uNearFar.x * uNearFar.y) / max(1e-5, uNearFar.y - d * (uNearFar.y - uNearFar.x));
}

void main() {
  float cZ = zAt(vUv);
  float sum = texture2D(uAO, vUv).r * 0.28;
  float wSum = 0.28;
  vec2 o0 = vec2(uPixel.x, 0.0);
  vec2 o1 = vec2(0.0, uPixel.y);
  vec2 o2 = vec2(uPixel.x, uPixel.y) * 1.35;
  vec2 o3 = vec2(uPixel.x, -uPixel.y) * 1.35;
  float z; float w;
  z = zAt(vUv + o0); w = exp(-abs(z - cZ) * 4.0) * 0.12; sum += texture2D(uAO, vUv + o0).r * w; wSum += w;
  z = zAt(vUv - o0); w = exp(-abs(z - cZ) * 4.0) * 0.12; sum += texture2D(uAO, vUv - o0).r * w; wSum += w;
  z = zAt(vUv + o1); w = exp(-abs(z - cZ) * 4.0) * 0.12; sum += texture2D(uAO, vUv + o1).r * w; wSum += w;
  z = zAt(vUv - o1); w = exp(-abs(z - cZ) * 4.0) * 0.12; sum += texture2D(uAO, vUv - o1).r * w; wSum += w;
  z = zAt(vUv + o2); w = exp(-abs(z - cZ) * 4.0) * 0.06; sum += texture2D(uAO, vUv + o2).r * w; wSum += w;
  z = zAt(vUv - o2); w = exp(-abs(z - cZ) * 4.0) * 0.06; sum += texture2D(uAO, vUv - o2).r * w; wSum += w;
  z = zAt(vUv + o3); w = exp(-abs(z - cZ) * 4.0) * 0.06; sum += texture2D(uAO, vUv + o3).r * w; wSum += w;
  z = zAt(vUv - o3); w = exp(-abs(z - cZ) * 4.0) * 0.06; sum += texture2D(uAO, vUv - o3).r * w; wSum += w;
  float v = sum / max(1e-4, wSum);
  gl_FragColor = vec4(v, v, v, 1.0);
}
`

export type AOMode = 'off' | 'half' | 'full'
export type AOBlur = 'none' | 'single' | 'separable'

export interface AOOptions {
  mode?: AOMode
  blur?: AOBlur
  radius?: number
  strength?: number
  maxDist?: number
}

/**
 * Paired-sample horizon-aware SSAO with depth-aware bilateral filter.
 * Runs at half resolution on medium/high tiers for ~4x lower fragment cost.
 * Defaults to a single-pass cross+diagonal bilateral filter (2 FBO passes total).
 */
export class AOPass {
  private mode: AOMode
  private blur: AOBlur
  private readonly rtRaw: THREE.WebGLRenderTarget
  private readonly rtBlurA: THREE.WebGLRenderTarget
  private readonly rtBlurB: THREE.WebGLRenderTarget
  private readonly whiteTex: THREE.DataTexture
  private readonly aoPass: FullscreenPass
  private readonly blurPass: FullscreenPass
  private readonly singleBlurPass: FullscreenPass
  private readonly aoU: Record<string, THREE.IUniform>
  private readonly blurU: Record<string, THREE.IUniform>
  private readonly singleBlurU: Record<string, THREE.IUniform>
  private curW = 1
  private curH = 1

  constructor(opts: AOOptions = {}) {
    this.mode = opts.mode ?? 'half'
    this.blur = opts.blur ?? 'single'
    const mk = () =>
      new THREE.WebGLRenderTarget(1, 1, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      })
    this.rtRaw = mk()
    this.rtBlurA = mk()
    this.rtBlurB = mk()

    this.whiteTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    this.whiteTex.needsUpdate = true

    this.aoU = {
      uDepth: { value: null },
      uPixel: { value: new THREE.Vector2(1, 1) },
      uNearFar: { value: new THREE.Vector2(0.05, 100) },
      uRadius: { value: opts.radius ?? 0.082 },
      uStrength: { value: opts.strength ?? 1.0 },
      uMaxDist: { value: opts.maxDist ?? 38.0 },
    }
    this.blurU = {
      uAO: { value: null },
      uDepth: { value: null },
      uAxis: { value: new THREE.Vector2() },
      uNearFar: { value: new THREE.Vector2(0.05, 100) },
    }
    this.singleBlurU = {
      uAO: { value: null },
      uDepth: { value: null },
      uPixel: { value: new THREE.Vector2(1, 1) },
      uNearFar: { value: new THREE.Vector2(0.05, 100) },
    }
    this.aoPass = createFullscreenPass(AO_FRAG, this.aoU)
    this.blurPass = createFullscreenPass(BILATERAL_FRAG, this.blurU)
    this.singleBlurPass = createFullscreenPass(BILATERAL_SINGLE_FRAG, this.singleBlurU)
  }

  get texture(): THREE.Texture {
    if (this.mode === 'off') return this.whiteTex
    if (this.blur === 'none') return this.rtRaw.texture
    if (this.blur === 'single') return this.rtBlurA.texture
    return this.rtBlurB.texture
  }

  setMode(mode: AOMode, width: number, height: number): void {
    this.mode = mode
    this.resize(width, height)
  }

  setBlur(blur: AOBlur): void {
    this.blur = blur
  }

  resize(width: number, height: number): void {
    const scale = this.mode === 'full' ? 1 : 0.5
    const w = Math.max(1, Math.ceil(width * scale))
    const h = Math.max(1, Math.ceil(height * scale))
    if (w === this.curW && h === this.curH) return
    this.curW = w
    this.curH = h
    this.rtRaw.setSize(w, h)
    if (this.blur !== 'none') this.rtBlurA.setSize(w, h)
    if (this.blur === 'separable') this.rtBlurB.setSize(w, h)
    this.aoU.uPixel.value.set(1 / w, 1 / h)
    this.singleBlurU.uPixel.value.set(1 / w, 1 / h)
  }

  render(
    renderer: THREE.WebGLRenderer,
    depthTex: THREE.DepthTexture,
    near: number,
    far: number,
  ): void {
    if (this.mode === 'off') return
    this.aoU.uDepth.value = depthTex
    this.aoU.uNearFar.value.set(near, far)
    this.aoPass.render(renderer, this.rtRaw)

    if (this.blur === 'none') return

    const w = this.rtRaw.width
    const h = this.rtRaw.height
    if (this.blur === 'single') {
      if (this.rtBlurA.width !== w || this.rtBlurA.height !== h) this.rtBlurA.setSize(w, h)
      this.singleBlurU.uAO.value = this.rtRaw.texture
      this.singleBlurU.uDepth.value = depthTex
      this.singleBlurU.uNearFar.value.set(near, far)
      this.singleBlurU.uPixel.value.set(1 / w, 1 / h)
      this.singleBlurPass.render(renderer, this.rtBlurA)
      return
    }

    if (this.rtBlurA.width !== w || this.rtBlurA.height !== h) this.rtBlurA.setSize(w, h)
    if (this.rtBlurB.width !== w || this.rtBlurB.height !== h) this.rtBlurB.setSize(w, h)
    this.blurU.uDepth.value = depthTex
    this.blurU.uNearFar.value.set(near, far)

    this.blurU.uAO.value = this.rtRaw.texture
    this.blurU.uAxis.value.set(1 / w, 0)
    this.blurPass.render(renderer, this.rtBlurA)

    this.blurU.uAO.value = this.rtBlurA.texture
    this.blurU.uAxis.value.set(0, 1 / h)
    this.blurPass.render(renderer, this.rtBlurB)
  }

  dispose(): void {
    this.rtRaw.dispose()
    this.rtBlurA.dispose()
    this.rtBlurB.dispose()
    this.whiteTex.dispose()
    this.aoPass.dispose()
    this.blurPass.dispose()
    this.singleBlurPass.dispose()
  }
}
