import { MathUtils, Quaternion, Vector3, type Camera } from 'three/webgpu'
import { MASK_SOLID, type RayHit, type SpatialWorld, type Vec3Like } from '../world/SpatialWorld'

export interface ViewLightMountOptions {
  /** Unobstructed camera-local offset. Negative Z points forward. Positive Z is invalid. */
  offset?: Vec3Like
  /** Distance from the eye where the mount reaches the eye. Default 0.36 m. */
  retractAt?: number
  /** Clearance for the full offset. Default 1 m. */
  extendAt?: number
  /** Convergence range for the centre ray. Default 8 m. */
  range?: number
  /** Offset recovery rate per second. Default 16. */
  response?: number
  /** Optional horizontal floor when it has no collision box. */
  floorY?: number
  /** Defaults to MASK_SOLID. */
  mask?: number
}

/**
 * Places a virtual light in the free space around the eye, independently of
 * first-person meshes, their scale and their equip animation. World units
 * match SpatialWorld. The returned vectors are reused and in world space.
 */
export class ViewLightMount {
  readonly origin = new Vector3()
  readonly direction = new Vector3(0, 0, -1)
  /** Depth of the centre-ray hit, capped at range. */
  distance: number
  /** Fraction of retraction, from open space (0) to the eye (1). */
  near = 0
  private readonly eye = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly offset: Vector3
  private readonly retractAt: number
  private readonly extendAt: number
  private readonly range: number
  private readonly response: number
  private readonly floorY?: number
  private readonly mask: number
  private readonly neighbors = new Int32Array(64)
  private readonly hit: RayHit = { t: 0, x: 0, y: 0, z: 0, colliderId: -1 }
  private initialized = false

  constructor(options: ViewLightMountOptions = {}) {
    const { x, y, z } = options.offset ?? { x: -0.085, y: -0.072, z: -0.04 }
    this.offset = new Vector3(x, y, z)
    this.retractAt = options.retractAt ?? 0.36
    this.extendAt = options.extendAt ?? 1
    this.distance = this.range = options.range ?? 8
    this.response = options.response ?? 16
    this.floorY = options.floorY
    this.mask = options.mask ?? MASK_SOLID
    if (![x, y, z].every(Number.isFinite) || z > 0)
      throw new RangeError('wfe: offset must be finite and on or ahead of the eye plane')
    if (!(this.retractAt >= 0 && this.extendAt > this.retractAt && Number.isFinite(this.extendAt)))
      throw new RangeError('wfe: require finite 0 <= retractAt < extendAt')
    if (!(this.range > 0 && this.response > 0 && Number.isFinite(this.range) && Number.isFinite(this.response)))
      throw new RangeError('wfe: range and response must be finite and positive')
    if (this.floorY !== undefined && !Number.isFinite(this.floorY))
      throw new RangeError('wfe: floorY must be finite')
  }

  /** Discard recovery history before a cut or teleport. */
  reset(): void {
    this.initialized = false
  }

  /**
   * Update after the camera and moving colliders. Optional surfaceDepth is
   * an extra centre-ray hit (e.g. a protruding handle outside a walk box).
   */
  update(dt: number, camera: Camera, world: SpatialWorld, surfaceDepth = Infinity): this {
    const { eye, direction, rotation, hit, neighbors, offset, floorY } = this
    camera.getWorldPosition(eye)
    camera.getWorldQuaternion(rotation)
    direction.set(0, 0, -1).applyQuaternion(rotation)
    let depth = this.range
    if (world.raycast(eye, direction, depth, this.mask, hit)) depth = hit.t
    if (surfaceDepth >= 0) depth = Math.min(depth, surfaceDepth)
    if (floorY !== undefined && direction.y < -1e-6)
      depth = Math.min(depth, Math.max(0, (floorY - eye.y) / direction.y))
    this.distance = depth

    // The centre ray can miss a side wall, a moving leaf or the back of a
    // pillar. Bound the offset by the inscribed free sphere around the eye.
    const length = offset.length()
    const radius = Math.max(this.extendAt, length + this.retractAt)
    const count = world.query(eye.x, eye.z, radius, this.mask, neighbors)
    let gap = Math.min(depth, floorY === undefined ? Infinity : Math.max(0, eye.y - floorY))
    // A saturated broad phase cannot certify clearance. Stay at the eye.
    if (count === neighbors.length) gap = 0
    for (let i = 0; i < count && gap > 0; i++) {
      const box = world.colliders[neighbors[i]]
      const dx = eye.x - box.x, dz = eye.z - box.z
      const x = Math.max(0, Math.abs(dx * box.cos - dz * box.sin) - box.hw)
      const y = Math.max(0, Math.abs(eye.y - box.y) - box.hh)
      const z = Math.max(0, Math.abs(dz * box.cos + dx * box.sin) - box.hd)
      gap = Math.min(gap, Math.sqrt(x * x + y * y + z * z))
    }
    const open = MathUtils.smoothstep(gap, this.retractAt, this.extendAt)
    const target = 1 - open
    const weight = this.initialized ? 1 - Math.exp(-Math.max(0, dt) * this.response) : 1
    this.initialized = true
    this.near += (target - this.near) * weight
    // Recovery is damped. Intruding geometry always wins over inertia.
    if (length > 0) this.near = Math.max(this.near, 1 - Math.max(0, gap - this.retractAt) / length)
    this.origin.copy(offset).multiplyScalar(1 - this.near).applyQuaternion(rotation).add(eye)
    return this
  }
}
