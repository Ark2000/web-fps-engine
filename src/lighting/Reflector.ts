import { DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace, type Node, type SpotLight } from 'three/webgpu'
import { Fn, dot, lightPosition, lightTargetPosition, positionWorld, normalWorld, texture } from 'three/tsl'

export interface ReflectorOptions {
  /** Soft lower bound on the cookie's throw in world units. Default 0.48. */
  minimumThrow?: number
  /** Distance where profile intensity halves before Three's range cutoff. Default 4.6. */
  halfDistance?: number
}

/** A deterministic lens with a slightly decentered hotspot, corona and broad spill.
 * Encode linear energy as sRGB to preserve precision in the low-energy skirt. */
export function createReflectorCookie(): DataTexture {
  const size = 256
  const bytes = new Uint8Array(size * size * 4)
  const encode = (v: number) =>
    Math.round(255 * Math.min(1, v < 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (2 * x + 1) / size - 1
      const v = (2 * y + 1) / size - 1
      const a = Math.atan2(v, u)
      const r = Math.hypot(u, v)
      const ribs = Math.sin(9 * a + r * 4) * 0.025 + Math.sin(17 * a - 0.4) * 0.035 + Math.cos(29 * a) * 0.012
      const d = r * (1 + Math.sin(5 * a) * 0.018 + Math.cos(3 * a) * 0.014)
      const core = 0.487 * Math.exp(-97 * ((u + 0.003) ** 2 + (v - 0.002) ** 2))
      const corona = 0.303 * Math.exp(-21 * d * d)
      const spill = 0.21 * Math.exp(-4.9 * d * d) * (1 + Math.min(1, d * 8) * ribs)
      const glass = 0.014 * Math.exp(-550 * (d - 0.31) ** 2) + 0.012 * Math.exp(-330 * (d - 0.54) ** 2)
      const skirt = (spill + glass) * Math.max(0, 1 - r ** 4)
      const i = (y * size + x) * 4
      bytes[i] = encode(core + corona + skirt)
      bytes[i + 1] = encode(core * 1.02 + corona * 0.99 + skirt * 0.91)
      bytes[i + 2] = encode(core * 1.07 + corona * 0.96 + skirt * 0.79)
      bytes[i + 3] = 255
    }
  }
  const cookie = new DataTexture(bytes, size, size, RGBAFormat)
  cookie.colorSpace = SRGBColorSpace
  cookie.magFilter = cookie.minFilter = LinearFilter
  cookie.needsUpdate = true
  return cookie
}

export function installReflector(spot: SpotLight, options: ReflectorOptions): DataTexture {
  const { minimumThrow = 0.48, halfDistance = 4.6 } = options
  if (!(Number.isFinite(minimumThrow) && minimumThrow >= 0 && Number.isFinite(halfDistance) && halfDistance > 0))
    throw new RangeError('wfe: require finite minimumThrow >= 0 and halfDistance > 0')
  const cookie = createReflectorCookie()
  // Broaden the projected lens per receiver. Shadow tests and light vectors
  // use the actual source, even at a discontinuity in the depth buffer.
  const colorNode = Fn(([uv]: [Node<'vec3'>]) => {
    const start = lightPosition(spot)
    const delta = positionWorld.sub(start)
    const axis = lightTargetPosition(spot).sub(start).normalize()
    const axial = dot(delta, axis).max(0.0001)
    const scale = axial.div(axial.mul(axial).add(minimumThrow * minimumThrow).sqrt())
    const lens = texture(cookie, uv.xy.sub(0.5).mul(scale).add(0.5)).rgb
    const d2 = dot(delta, delta)
    // A finite reflector illuminates more of a grazing receiver. Within
    // one throw, trade part of the normal-incidence peak for that wrap.
    const facing = dot(normalWorld, delta.normalize().negate()).clamp(0, 1)
    const near = d2.add(0.0001 + minimumThrow ** 2).reciprocal().mul(minimumThrow ** 2)
    const wrap = facing.mul(-0.95).add(0.56).mul(near).add(1)
    return lens.mul(wrap).div(d2.mul(1 / (halfDistance * halfDistance)).add(1))
  })
  // The WebGPU renderer and its WebGL2 fallback accept a projected color
  // function on SpotLight. The upstream declaration still omits this hook.
  Object.assign(spot, { colorNode })
  return cookie
}
