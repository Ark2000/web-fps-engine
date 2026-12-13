export interface Footprint {
  x: number
  y: number
  z: number
  halfWidth: number
  halfDepth: number
  height: number
  yaw: number
}

export interface FloorAtlas {
  width: number
  height: number
  layers: number
  pixels: Uint8Array<ArrayBuffer>
}

/** Bake a distance falloff around oriented walls, planters, vehicle underbodies and display bases.
 * One slice per storey avoids bleeding across ceilings. CPU-only and deterministic. */
export function bakeGrounding(
  items: Footprint[],
  min: number[],
  max: number[],
  stride: number,
  texels = 4,
): FloorAtlas {
  const width = Math.ceil((max[0] - min[0]) * texels)
  const height = Math.ceil((max[2] - min[2]) * texels)
  const layers = Math.ceil((max[1] - min[1]) / stride)
  const pixels = new Uint8Array(width * height * layers).fill(255)
  for (const item of items) {
    const { halfWidth: w, halfDepth: d, x, y, z, yaw, height: h } = item
    if (y < min[1] - 0.3 || y >= max[1] || Math.min(w, d) < 0.01) continue
    const floor = Math.floor((y - min[1] + 0.3) / stride)
    const bottom = y - min[1] - floor * stride
    if (bottom > 0.62 || floor < 0 || floor >= layers) continue
    const weight = Math.min(0.79, 0.46 + 0.09 * h) * Math.max(0.17, 1 - Math.max(0, bottom) * 1.35)
    const radius = Math.min(1.9, 0.37 + h * 0.39)
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw)
    const rx = Math.abs(cos) * w + Math.abs(sin) * d + radius,
      rz = Math.abs(sin) * w + Math.abs(cos) * d + radius
    const x0 = Math.max(0, Math.floor((x - rx - min[0]) * texels)),
      x1 = Math.min(width, Math.ceil((x + rx - min[0]) * texels))
    const z0 = Math.max(0, Math.floor((z - rz - min[2]) * texels)),
      z1 = Math.min(height, Math.ceil((z + rz - min[2]) * texels))
    for (let iz = z0; iz < z1; iz++)
      for (let ix = x0; ix < x1; ix++) {
        const dx = (ix + 0.5) / texels + min[0] - x,
          dz = (iz + 0.5) / texels + min[2] - z
        const a = Math.max(0, Math.abs(cos * dx - sin * dz) - w)
        const b = Math.max(0, Math.abs(sin * dx + cos * dz) - d)
        const occlusion = weight * (1 - Math.min(1, Math.sqrt(a * a + b * b) / radius)) ** 2
        const j = (floor * height + iz) * width + ix
        pixels[j] = Math.min(pixels[j], Math.round(255 * (1 - occlusion)))
      }
  }
  return { width, height, layers, pixels }
}
