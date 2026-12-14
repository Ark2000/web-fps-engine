import { MASK_SIGHT, type SpatialWorld, type Vec3Like } from '../../world/SpatialWorld'

export interface SightCheckOptions {
  fovCos?: number
  range: number
  mask?: number
}

export interface HearingEvent {
  x: number
  y: number
  z: number
  loudness: number
  time: number
}

/**
 * Reusable sight & hearing perception helper built on SpatialWorld.lineOfSight.
 */
export class Senses {
  readonly world: SpatialWorld
  lastHeard: HearingEvent | null = null

  constructor(world: SpatialWorld) {
    this.world = world
  }

  canSee(from: Vec3Like, forwardYaw: number, target: Vec3Like, opts: SightCheckOptions): boolean {
    const dx = target.x - from.x
    const dy = target.y - from.y
    const dz = target.z - from.z
    const dist = Math.hypot(dx, dy, dz)
    if (dist > opts.range || dist < 1e-4) return false
    if (opts.fovCos !== undefined) {
      const fx = Math.sin(forwardYaw)
      const fz = Math.cos(forwardYaw)
      const dot = (dx * fx + dz * fz) / Math.max(1e-4, Math.hypot(dx, dz))
      if (dot < opts.fovCos) return false
    }
    return this.world.lineOfSight(from, target, opts.mask ?? MASK_SIGHT)
  }

  hear(
    listener: Vec3Like,
    source: Vec3Like,
    openRange: number,
    wallRange: number,
    now: number,
    mask = MASK_SIGHT,
  ): boolean {
    const dist = Math.hypot(source.x - listener.x, source.y - listener.y, source.z - listener.z)
    if (dist > openRange) return false
    const clear = this.world.lineOfSight(listener, source, mask)
    if (!clear && dist > wallRange) return false
    this.lastHeard = {
      x: source.x,
      y: source.y,
      z: source.z,
      loudness: 1 - dist / Math.max(0.01, clear ? openRange : wallRange),
      time: now,
    }
    return true
  }
}
