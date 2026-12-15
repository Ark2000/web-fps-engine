import type { Vec3Like } from '../world/SpatialWorld'

export interface LoopTriggerSpec {
  id: string
  /** Axis-aligned trigger box `[minX, minY, minZ]`..`[maxX, maxY, maxZ]`. */
  min: [number, number, number]
  max: [number, number, number]
  /** Relative offset applied seamlessly to the player position when triggered. */
  offset: [number, number, number]
  /** Optional minimum travel direction dot check (`[dx, dy, dz]`) so walking backwards doesn't misfire. */
  direction?: [number, number, number]
  /** Cooldown in seconds before this seam can fire again (default 0.35). */
  cooldown?: number
  /** Maximum times this loop fires (0 / undefined = infinite). */
  maxLoops?: number
  /** Callback invoked on every seamless shift with the cumulative loop count. */
  onLoop?: (count: number, playerPos: Vec3Like) => void
}

/**
 * Seamless non-Euclidean spatial distortion controller.
 * Shifts player coordinates by an exact architectural repeat vector when crossing an invisible seam,
 * creating lengthening corridors, endless aisles, impossible floors, and false exits with zero visual pop.
 */
export class SeamlessLoopSystem {
  private readonly zones: Array<{
    spec: LoopTriggerSpec
    count: number
    cooldownLeft: number
    enabled: boolean
  }> = []

  add(spec: LoopTriggerSpec): this {
    this.zones.push({ spec, count: 0, cooldownLeft: 0, enabled: true })
    return this
  }

  setEnabled(id: string, enabled: boolean): void {
    const z = this.zones.find((item) => item.spec.id === id)
    if (z) z.enabled = enabled
  }

  getCount(id: string): number {
    return this.zones.find((item) => item.spec.id === id)?.count ?? 0
  }

  reset(id?: string): void {
    for (const z of this.zones) {
      if (!id || z.spec.id === id) {
        z.count = 0
        z.cooldownLeft = 0
      }
    }
  }

  /**
   * Evaluate seams against `playerPos` (mutated in-place on shift) and optional movement `velocity`.
   * Returns the triggered zone id, or `null` if no shift occurred.
   */
  update(dt: number, playerPos: Vec3Like, velocity?: Vec3Like): string | null {
    const step = Math.max(0, dt)
    for (const z of this.zones) {
      if (z.cooldownLeft > 0) z.cooldownLeft = Math.max(0, z.cooldownLeft - step)
      if (!z.enabled || z.cooldownLeft > 0) continue
      const s = z.spec
      if (s.maxLoops && z.count >= s.maxLoops) continue

      if (
        playerPos.x >= s.min[0] &&
        playerPos.x <= s.max[0] &&
        playerPos.y >= s.min[1] &&
        playerPos.y <= s.max[1] &&
        playerPos.z >= s.min[2] &&
        playerPos.z <= s.max[2]
      ) {
        if (s.direction && velocity) {
          const d = velocity.x * s.direction[0] + velocity.y * s.direction[1] + velocity.z * s.direction[2]
          if (d <= 0.01) continue
        }
        playerPos.x += s.offset[0]
        playerPos.y += s.offset[1]
        playerPos.z += s.offset[2]
        z.count++
        z.cooldownLeft = s.cooldown ?? 0.35
        s.onLoop?.(z.count, playerPos)
        return s.id
      }
    }
    return null
  }
}
