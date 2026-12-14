import * as T from 'three/webgpu'

// The four housings in the ceiling and their indirect light share the
// same coordinates. The origin for this distant probe is the centre aisle.
export const tubes = { x: 2.34, y: 3.128, z: [-3.12, 1.08], width: 1.69 }
const half = T.DataUtils.toHalfFloat
export function laboratoryProbe(width = 512) {
  const height = width / 2
  const data = new Uint16Array(width * height * 4)
  const eye = 1.47
  // Linear radiance, bottom row first. Store the narrow lights in HDR, so
  // polished brass gets a sharp glint and worn steel sees a diffuse band.
  for (let j = 0, index = 0; j < height; j++) {
    const elevation = ((j + 0.5) / height - 0.5) * Math.PI
    const y = Math.sin(elevation)
    const horizon = Math.cos(elevation)
    const top = (tubes.y - eye) / y
    for (let i = 0; i < width; i++) {
      const yaw = ((i + 0.5) / width - 0.5) * 2 * Math.PI
      const x = horizon * Math.cos(yaw)
      const z = horizon * Math.sin(yaw)
      let sky = y > 0 ? 0.042 + 0.057 * y : 0.024
      let tungsten = 0.015,
        glass = 0
      if (y > 0) {
        const dx = Math.abs(Math.abs(x * top) - tubes.x)
        const dz = Math.min(Math.abs(z * top - tubes.z[0]), Math.abs(z * top - tubes.z[1]))
        if (dx < tubes.width * 0.5 && dz < 0.084) glass = 11.3
        else if (dx < tubes.width && dz < 0.396) sky += 0.18
      }
      if (z < 0) {
        const dist = -5.3 / z
        const u = x * dist,
          v = y * dist + eye
        if (Math.abs(u + 4.884) < 1.55 && Math.abs(v - 1.904) < 0.84) glass += 1.36
        if (Math.abs(u - 0.2) < 0.33 && Math.abs(v - 2.97) < 0.158) tungsten += 12.1
      } else {
        const dist = 4.85 / z
        const u = x * dist,
          v = y * dist + eye
        if (Math.abs(u) < 1.22 && v > 0 && v < 2.58) tungsten += 0.64
      }
      if (x < 0 && Math.abs(z / x + 0.145) < 0.101 && Math.abs(y / x) < 0.075) tungsten += 3.65
      data[index++] = half(0.76 * sky + 0.57 * glass + tungsten)
      data[index++] = half(sky + 0.933 * glass + 0.572 * tungsten)
      data[index++] = half(sky + glass + 0.256 * tungsten)
      data[index++] = half(1)
    }
  }
  const env = new T.DataTexture(data, width, height, T.RGBAFormat, T.HalfFloatType)
  env.mapping = T.EquirectangularReflectionMapping
  env.colorSpace = T.LinearSRGBColorSpace
  env.minFilter = env.magFilter = T.LinearFilter
  env.needsUpdate = true
  return env
}

// Smooth falloff across the two thresholds keeps the darkroom and the safe
// room independent of the main breaker. Never brighten a blacked-out lab.
export function indirectLight(z, power) {
  const vestibule = T.MathUtils.smoothstep(z, -6.33, -4.91)
  const archive = T.MathUtils.smoothstep(z, 4.24, 5.84)
  return T.MathUtils.lerp(T.MathUtils.lerp(0.035, 0.514 * power, vestibule), 0.37, archive)
}

// Keep the lamp glass, halos and shafts on the same circuit as their
// illumination. Give them separate materials before static batching so
// emergency indicators and the archive lamp retain independent power.
export class BreakerLamps {
  glass = new Map()
  halos = []
  add(root) {
    root.traverse((o) => {
      const m = o.material
      if (!m) return
      if (m.transparent) this.halos.push([m, m.opacity])
      else if (m.isMeshBasicMaterial) {
        if (!this.glass.has(m)) {
          this.glass.set(
            m,
            new T.MeshStandardMaterial({
              color: 0x9daba6,
              roughness: 0.59,
              emissive: m.color,
            }),
          )
        }
        o.material = this.glass.get(m)
      }
    })
  }
  setPower(power) {
    const p = Math.max(0, power)
    for (const m of this.glass.values()) m.emissiveIntensity = p
    for (const [m, base] of this.halos) m.opacity = base * p
  }
}
