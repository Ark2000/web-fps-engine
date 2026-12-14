import {
  Fn,
  float,
  vec2,
  vec3,
  vec4,
  dot,
  fract,
  sin,
  clamp,
  pow,
  mix,
  smoothstep,
  max,
  min,
  length,
  sub,
  mul,
  add,
} from 'three/tsl'

/**
 * Reusable TSL post-processing & shading building blocks that compile natively
 * to WGSL on WebGPU and transparently fall back to GLSL3 on WebGL2.
 */

/** Narkowicz ACES filmic tone mapping curve (linear HDR -> [0, 1] linear). */
export const acesFilm = Fn(([col]: [any]) => {
  const x = max(col, vec3(0.0))
  const a = x.mul(x.mul(2.51).add(0.03))
  const b = x.mul(x.mul(2.43).add(0.59)).add(0.14)
  return clamp(a.div(b), 0.0, 1.0)
})

/** Accurate sRGB OETF (linear [0, 1] -> display sRGB [0, 1]). */
export const linearToSrgb = Fn(([col]: [any]) => {
  const c = clamp(col, 0.0, 1.0)
  const lo = c.mul(12.92)
  const hi = pow(c, vec3(1.0 / 2.4)).mul(1.055).sub(0.055)
  return mix(lo, hi, smoothstep(0.0031308, 0.0031309, c))
})

/** Screen-space hash in [0, 1) for film grain and dithering. */
export const hash12 = Fn(([p]: [any]) => {
  const h = dot(p, vec2(127.1, 311.7))
  return fract(sin(h).mul(43758.5453123))
})

/**
 * Triangular PDF 8-bit anti-banding dither (adds ±1/255 LSB).
 * Eliminates dark fog / hallway gradient banding in horror & atmospheric scenes.
 */
export const triangularDither = Fn(([uvNode, timeNode]: [any, any]) => {
  const seed = uvNode.mul(vec2(1920.0, 1080.0)).add(fract(timeNode.mul(13.37)).mul(97.0))
  const r1 = hash12(seed)
  const r2 = hash12(seed.add(vec2(17.13, 31.7)))
  return r1.add(r2).sub(1.0).div(255.0)
})

/** Subtle animated cinematic film grain (returns signed offset around 0). */
export const filmGrain = Fn(([uvNode, timeNode, amount]: [any, any, any]) => {
  const seed = uvNode.mul(vec2(1280.0, 720.0)).add(fract(timeNode.mul(24.0)).mul(vec2(137.0, 293.0)))
  const n = hash12(seed).sub(0.5)
  return n.mul(amount)
})

/** Smooth radial vignette multiplier in [1 - strength, 1]. */
export const vignette = Fn(([uvNode, strength, softness]: [any, any, any]) => {
  const d = length(sub(uvNode, vec2(0.5, 0.5)))
  const v = smoothstep(float(0.85), max(float(0.1), float(0.85).sub(softness)), d)
  return mix(float(1.0).sub(strength), float(1.0), v)
})

/**
 * WFE signature optical split-tone & micro-contrast curve:
 * cool shadow floor, warm tungsten highlights, gentle S-curve micro-contrast
 * that preserves near-black detail in dark corridors and interiors.
 */
export const wfeOpticalGrade = Fn(([col, warmth, contrast]: [any, any, any]) => {
  const luma = dot(col, vec3(0.2126, 0.7152, 0.0722))
  // Deep cool-slate shadows / warm tungsten-amber highlights (WFE optical signature)
  const shadowTint = vec3(0.95, 0.99, 1.05)
  const highTint = mix(vec3(1.0, 1.0, 1.0), vec3(1.05, 1.01, 0.94), warmth)
  const graded = col.mul(mix(shadowTint, highTint, smoothstep(0.14, 0.78, luma)))
  // Gentle S-curve micro-contrast around mid-grey
  const contrasted = mix(graded, graded.mul(graded).mul(float(3.0).sub(graded.mul(2.0))), contrast)
  return clamp(contrasted, 0.0, 1.0)
})

/**
 * Default WFE signature WebGPU post-processing grade node.
 * Takes HDR linear color, optional AO & Bloom (with subtle warm optical halation),
 * applies ACES filmic + WFE optical split-tone + vignette + fine analog grain + sRGB + triangular dither.
 */
export function buildDefaultGradeNode(ctx: {
  color: any
  bloom: any
  ao: any
  uv: any
  time: any
  bloomStrength: any
  aoStrength: any
  exposure: any
  vignetteStrength: any
  grainStrength: any
  warmth: any
  contrast: any
}): any {
  return Fn(() => {
    const aoFactor = mix(float(1.0), clamp(ctx.ao, 0.0, 1.0), ctx.aoStrength)
    // Subtle warm-tinted halation on bright bloom peaks gives WFE its crisp analog-lens signature
    const halationBloom = ctx.bloom.rgb.mul(vec3(1.04, 0.99, 0.94))
    const hdr = add(mul(ctx.color.rgb, aoFactor), mul(halationBloom, ctx.bloomStrength)).mul(ctx.exposure)
    const mapped = acesFilm(hdr)
    const graded = wfeOpticalGrade(mapped, ctx.warmth, ctx.contrast)
    const vig = vignette(ctx.uv, ctx.vignetteStrength, float(0.55))
    const gr = filmGrain(ctx.uv, ctx.time, ctx.grainStrength)
    const srgb = linearToSrgb(clamp(graded.mul(vig).add(gr), 0.0, 1.0))
    const dithered = clamp(srgb.add(triangularDither(ctx.uv, ctx.time)), 0.0, 1.0)
    return vec4(dithered, float(1.0))
  })()
}
