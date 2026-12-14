import * as THREE from 'three/webgpu'
import type { SpatialWorld, Vec3Like } from '../world/SpatialWorld'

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

export interface EscalatorSpec {
  id: string
  /** Bottom landing center `[x, y, z]`. */
  start: [number, number, number]
  /** Top landing center `[x, y, z]`. */
  end: [number, number, number]
  /** Tread width in meters (default 1.35). */
  width?: number
  /** Belt speed in m/s; positive = start->end (up), negative = end->start (down). Default 0.72. */
  speed?: number
  /** Number of visible instanced steps (default 26). */
  stepCount?: number
  /** Step material (optional; creates a metallic ribbed fallback if omitted). */
  stepMaterial?: THREE.Material
  /** Balustrade/frame material (optional). */
  frameMaterial?: THREE.Material
  /** Optional glass side panel material. */
  glassMaterial?: THREE.Material
}

/**
 * Working instanced mall escalator: animated cycling steps, height query for FirstPersonController,
 * smooth player transport along the incline, and optional speed/direction reversal.
 */
export class Escalator {
  readonly id: string
  readonly group: THREE.Group
  readonly steps: THREE.InstancedMesh
  readonly start: THREE.Vector3
  readonly end: THREE.Vector3
  readonly width: number
  speed: number
  running = true

  private readonly dir = new THREE.Vector3()
  private readonly right = new THREE.Vector3()
  private readonly horizDir = new THREE.Vector3()
  private readonly length: number
  private readonly horizLen: number
  private readonly stepCount: number
  private phase = 0
  private readonly dummy = new THREE.Object3D()

  constructor(spec: EscalatorSpec) {
    this.id = spec.id
    this.start = new THREE.Vector3(...spec.start)
    this.end = new THREE.Vector3(...spec.end)
    this.width = spec.width ?? 1.35
    this.speed = spec.speed ?? 0.72
    this.stepCount = Math.max(8, spec.stepCount ?? 26)

    this.dir.subVectors(this.end, this.start)
    this.length = Math.max(0.01, this.dir.length())
    this.dir.divideScalar(this.length)

    this.horizDir.set(this.end.x - this.start.x, 0, this.end.z - this.start.z)
    this.horizLen = Math.max(0.01, this.horizDir.length())
    this.horizDir.divideScalar(this.horizLen)
    this.right.set(-this.horizDir.z, 0, this.horizDir.x)

    this.group = new THREE.Group()
    this.group.name = `escalator:${spec.id}`

    const stepMat =
      spec.stepMaterial ??
      new THREE.MeshStandardNodeMaterial({ color: 0x5c6166, roughness: 0.42, metalness: 0.72 })
    const frameMat =
      spec.frameMaterial ??
      new THREE.MeshStandardNodeMaterial({ color: 0x393d42, roughness: 0.35, metalness: 0.78 })
    const glassMat =
      spec.glassMaterial ??
      new THREE.MeshStandardNodeMaterial({
        color: 0xaad2dc,
        roughness: 0.1,
        metalness: 0.08,
        transparent: true,
        opacity: 0.32,
      })

    // Instanced moving treads
    const treadDepth = Math.max(0.32, (this.horizLen / this.stepCount) * 1.05)
    const treadHeight = Math.max(0.16, Math.abs(this.end.y - this.start.y) / this.stepCount)
    const stepGeo = new THREE.BoxGeometry(this.width - 0.14, treadHeight, treadDepth)
    this.steps = new THREE.InstancedMesh(stepGeo, stepMat, this.stepCount)
    this.steps.castShadow = false
    this.steps.receiveShadow = true
    this.group.add(this.steps)

    // Side trusses + glass balustrades + black rubber handrails
    const mid = new THREE.Vector3().addVectors(this.start, this.end).multiplyScalar(0.5)
    const yaw = Math.atan2(this.horizDir.x, this.horizDir.z)
    const slope = Math.atan2(this.end.y - this.start.y, this.horizLen)

    const sideContainer = new THREE.Group()
    sideContainer.position.copy(mid)
    sideContainer.rotation.order = 'YXZ'
    sideContainer.rotation.y = yaw
    sideContainer.rotation.x = -slope
    this.group.add(sideContainer)

    const railMat = new THREE.MeshStandardNodeMaterial({ color: 0x181a1d, roughness: 0.32, metalness: 0.05 })
    const halfW = this.width * 0.5
    for (const sign of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.58, this.length + 0.6), frameMat)
      skirt.position.set(sign * (halfW + 0.02), -0.05, 0)
      sideContainer.add(skirt)

      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.88, this.length + 0.4), glassMat)
      glass.position.set(sign * (halfW + 0.02), 0.62, 0)
      sideContainer.add(glass)

      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.06, this.length + 0.5), railMat)
      rail.position.set(sign * (halfW + 0.02), 1.08, 0)
      sideContainer.add(rail)
    }

    // Bottom under-carriage deck
    const belly = new THREE.Mesh(new THREE.BoxGeometry(this.width + 0.18, 0.24, this.length + 0.4), frameMat)
    belly.position.set(0, -0.34, 0)
    sideContainer.add(belly)

    this.syncSteps()
  }

  /** Advance animated steps and transport `playerPos` if standing on the escalator. Returns true if riding. */
  update(dt: number, playerPos?: Vec3Like): boolean {
    const stepDt = Math.max(0, dt)
    if (this.running) {
      this.phase = ((this.phase + (this.speed / this.length) * stepDt) % 1 + 1) % 1
      this.syncSteps()
    }
    if (!playerPos) return false
    const t = this.projectParam(playerPos.x, playerPos.z, playerPos.y)
    if (t === null) return false

    const floorY = THREE.MathUtils.lerp(this.start.y, this.end.y, t)
    if (this.running) {
      const ds = this.speed * stepDt
      playerPos.x += this.dir.x * ds
      playerPos.z += this.dir.z * ds
      const t2 = THREE.MathUtils.clamp(t + ds / this.length, 0, 1)
      playerPos.y = THREE.MathUtils.lerp(this.start.y, this.end.y, t2)
    } else {
      playerPos.y = floorY
    }
    return true
  }

  /** Height query compatible with `FirstPersonController` (`heightAt(x, z, curY)`). */
  heightAt(x: number, z: number, currentY: number): number | null {
    const t = this.projectParam(x, z, currentY)
    if (t === null) return null
    return THREE.MathUtils.lerp(this.start.y, this.end.y, t)
  }

  private projectParam(x: number, z: number, y: number): number | null {
    const dx = x - this.start.x
    const dz = z - this.start.z
    const along = dx * this.horizDir.x + dz * this.horizDir.z
    if (along < -0.15 || along > this.horizLen + 0.15) return null
    const lateral = Math.abs(dx * this.right.x + dz * this.right.z)
    if (lateral > this.width * 0.52) return null
    const t = THREE.MathUtils.clamp(along / this.horizLen, 0, 1)
    const surfY = THREE.MathUtils.lerp(this.start.y, this.end.y, t)
    if (Math.abs(y - surfY) > 1.35) return null
    return t
  }

  private syncSteps(): void {
    const yaw = Math.atan2(this.horizDir.x, this.horizDir.z)
    for (let i = 0; i < this.stepCount; i++) {
      const t = (i / this.stepCount + this.phase) % 1
      this.dummy.position.lerpVectors(this.start, this.end, t)
      this.dummy.position.y -= 0.08
      this.dummy.rotation.set(0, yaw, 0)
      this.dummy.updateMatrix()
      this.steps.setMatrixAt(i, this.dummy.matrix)
    }
    this.steps.instanceMatrix.needsUpdate = true
  }
}

export interface WatchedEntitySpec {
  id: string
  /** World position of the entity (can be mutated when it shifts). */
  position: THREE.Vector3
  /** Bounding radius for frustum margin (default 0.55). */
  radius?: number
  /** Eye-height offset for LOS raycast (default 1.35). */
  eyeOffset?: number
  /** Minimum unwatched seconds before `onUnwatched` fires (default 0.45). */
  unwatchedDelay?: number
  /** Maximum distance from camera where the entity can react (default 32). */
  maxDistance?: number
  /** Minimum distance so it never teleports directly inside the player (default 2.4). */
  minDistance?: number
  /** Callback fired once each time the entity transitions from watched -> unwatched for `unwatchedDelay`. */
  onUnwatched?: (id: string, state: WatchedEntityState) => void
}

export interface WatchedEntityState {
  id: string
  watched: boolean
  everWatched: boolean
  unwatchedSeconds: number
  shiftCount: number
}

/**
 * Tracks whether entities (such as mannequins or shuttered storefronts) are inside the player's
 * view cone + line of sight, firing shifts strictly while unobserved.
 */
export class ObservationWatcher {
  private readonly entries = new Map<
    string,
    { spec: WatchedEntitySpec; state: WatchedEntityState; armed: boolean }
  >()
  private readonly fwd = new THREE.Vector3()
  private readonly to = new THREE.Vector3()

  register(spec: WatchedEntitySpec): WatchedEntityState {
    const state: WatchedEntityState = {
      id: spec.id,
      watched: false,
      everWatched: false,
      unwatchedSeconds: 0,
      shiftCount: 0,
    }
    this.entries.set(spec.id, { spec, state, armed: false })
    return state
  }

  unregister(id: string): void {
    this.entries.delete(id)
  }

  getState(id: string): WatchedEntityState | undefined {
    return this.entries.get(id)?.state
  }

  update(dt: number, camera: THREE.PerspectiveCamera, world?: SpatialWorld): void {
    const step = Math.max(0, dt)
    camera.getWorldDirection(this.fwd)
    const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.5)
    const horizHalf = Math.atan(Math.tan(halfFovRad) * camera.aspect)
    const cosLimit = Math.cos(Math.max(halfFovRad, horizHalf) + 0.14)

    for (const entry of this.entries.values()) {
      const { spec, state } = entry
      const eyeY = spec.eyeOffset ?? 1.35
      this.to.set(
        spec.position.x - camera.position.x,
        spec.position.y + eyeY - camera.position.y,
        spec.position.z - camera.position.z,
      )
      const dist = this.to.length()
      const maxD = spec.maxDistance ?? 32
      const minD = spec.minDistance ?? 2.4

      let visible = false
      if (dist > 0.01 && dist <= maxD) {
        const inv = 1 / dist
        const dotFwd = (this.to.x * this.fwd.x + this.to.y * this.fwd.y + this.to.z * this.fwd.z) * inv
        const angPad = Math.min(0.35, (spec.radius ?? 0.55) * inv)
        if (dotFwd >= cosLimit - angPad) {
          visible = world
            ? world.lineOfSight(
                camera.position,
                { x: spec.position.x, y: spec.position.y + eyeY, z: spec.position.z },
              )
            : true
        }
      }

      state.watched = visible
      if (visible) {
        state.everWatched = true
        state.unwatchedSeconds = 0
        entry.armed = true
      } else {
        state.unwatchedSeconds += step
        if (
          entry.armed &&
          dist >= minD &&
          dist <= maxD &&
          state.unwatchedSeconds >= (spec.unwatchedDelay ?? 0.45)
        ) {
          entry.armed = false
          state.shiftCount++
          spec.onUnwatched?.(spec.id, state)
        }
      }
    }
  }
}
