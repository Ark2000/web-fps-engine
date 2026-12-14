/**
 * CarryController — Source-style `+use` pick up / carry / rotate / drop / throw.
 *
 * Two back-ends:
 *  - `PhysicsWorld` rigid bodies: the controller computes a wall-safe hold target and hands it to
 *    `physics.step(dt, actors, carry.holdTarget)`; drop/throw go through `physics.release()`.
 *  - Plain `THREE.Object3D`s registered with `register()`: spring-followed kinematically, and after release they
 *    fall/slide with a tiny built-in ballistic integrator against `SpatialWorld` raycasts.
 *
 * Both keep held items from clipping through walls: the hold distance is pulled back to the first wall hit along
 * the view ray, and a line-of-sight check from the eye pulls the object back if it ends up behind geometry.
 */
import * as THREE from 'three/webgpu'
import type { HoldTarget, PhysicsWorld, RigidBody } from '../plugins/physics/PhysicsWorld'
import { MASK_SOLID, type RayHit, type SpatialWorld } from '../world/SpatialWorld'

export interface CarryableOptions {
  id?: string
  /** Bounding radius (m, default from the object's bounding sphere, min 0.08). */
  radius?: number
  /** kg — heavier objects follow more lazily and throw slower (default 2). */
  mass?: number
  /** Override hold distance for this object. */
  holdDistance?: number
}

export interface Carryable {
  id: string
  object: THREE.Object3D
  radius: number
  mass: number
  holdDistance?: number
  velocity: THREE.Vector3
  /** Loose (released, still settling). */
  loose: boolean
  enabled: boolean
}

export type Held = { kind: 'object'; item: Carryable } | { kind: 'body'; body: RigidBody }

export interface CarryControllerOptions {
  world?: SpatialWorld
  physics?: PhysicsWorld
  /** Pick-up reach (m, default 2.2). */
  reach?: number
  /** Default hold distance from the eye (m, default 1.25). */
  holdDistance?: number
  /** Minimum hold distance when pulled back by walls (default 0.45). */
  minDistance?: number
  /** Distance between object and target that auto-drops (default 0.85). */
  breakDistance?: number
  /** Seconds the stretch may last before dropping (default 0.18). */
  breakTime?: number
  /** Follow stiffness for plain objects (1/s, default 16). */
  stiffness?: number
  /** Throw speed for a 1 kg object (m/s, default 8). */
  throwSpeed?: number
  /** Gravity for loose plain objects (default 9.8). */
  gravity?: number
  /** Collision mask for wall pull-back (default MASK_SOLID). */
  mask?: number
  onPickup?: (h: Held) => void
  onDrop?: (h: Held, thrown: boolean) => void
  onImpact?: (item: Carryable, speed: number) => void
}

const _target = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _tmp = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _axis = new THREE.Vector3()
const _hit: RayHit = { t: 0, colliderId: -1, x: 0, y: 0, z: 0 }
const _sphere = new THREE.Sphere()
const _box = new THREE.Box3()
const _down = { x: 0, y: -1, z: 0 }

let carrySeq = 0

export class CarryController {
  readonly world: SpatialWorld | null
  readonly physics: PhysicsWorld | null
  readonly items: Carryable[] = []
  /** Pass to `physics.step(dt, actors, carry.holdTarget)` while holding a body. */
  readonly holdTarget: HoldTarget = { target: new THREE.Vector3(), strain: 0 }
  reach: number
  holdDistance: number
  minDistance: number
  breakDistance: number
  breakTime: number
  stiffness: number
  throwSpeed: number
  gravity: number
  mask: number
  onPickup: CarryControllerOptions['onPickup']
  onDrop: CarryControllerOptions['onDrop']
  onImpact: CarryControllerOptions['onImpact']
  held: Held | null = null
  /** Current (wall-limited) hold distance. */
  distance = 0

  /** Held object's rotation relative to the view yaw (kept while carrying, like Source). */
  private readonly relQuat = new THREE.Quaternion()
  private readonly viewYawQuat = new THREE.Quaternion()
  private stretch = 0
  private readonly lastEye = new THREE.Vector3()
  private readonly lastDir = new THREE.Vector3(0, 0, -1)

  constructor(o: CarryControllerOptions = {}) {
    this.world = o.world ?? o.physics?.spatial ?? null
    this.physics = o.physics ?? null
    this.reach = o.reach ?? 2.2
    this.holdDistance = o.holdDistance ?? 1.25
    this.minDistance = o.minDistance ?? 0.45
    this.breakDistance = o.breakDistance ?? 0.85
    this.breakTime = o.breakTime ?? 0.18
    this.stiffness = o.stiffness ?? 16
    this.throwSpeed = o.throwSpeed ?? 8
    this.gravity = o.gravity ?? 9.8
    this.mask = o.mask ?? MASK_SOLID
    this.onPickup = o.onPickup
    this.onDrop = o.onDrop
    this.onImpact = o.onImpact
  }

  get isHolding(): boolean {
    return this.held !== null
  }

  /** Register a plain (non-physics) object as carryable. */
  register(object: THREE.Object3D, o: CarryableOptions = {}): Carryable {
    let radius = o.radius
    if (radius === undefined) {
      _box.setFromObject(object)
      radius = _box.isEmpty() ? 0.15 : _box.getBoundingSphere(_sphere).radius
    }
    const c: Carryable = {
      id: o.id ?? `carry_${++carrySeq}`,
      object,
      radius: Math.max(0.08, radius),
      mass: o.mass ?? 2,
      holdDistance: o.holdDistance,
      velocity: new THREE.Vector3(),
      loose: false,
      enabled: true,
    }
    this.items.push(c)
    return c
  }

  unregister(c: Carryable): void {
    if (this.held?.kind === 'object' && this.held.item === c) this.held = null
    const i = this.items.indexOf(c)
    if (i >= 0) this.items.splice(i, 1)
  }

  /** Ray-pick the nearest carryable (physics bodies first) within reach. */
  pick(eye: THREE.Vector3, dir: THREE.Vector3): Held | null {
    let wall = this.reach
    if (this.world && this.world.raycast(eye, dir, this.reach, this.mask, _hit)) wall = _hit.t
    let best: Held | null = null
    let bestT = wall + 0.25
    if (this.physics) {
      const b = this.physics.pick(eye, dir, Math.min(this.reach, bestT))
      if (b && b.carry) {
        best = { kind: 'body', body: b }
        bestT = _tmp.copy(b.pos).sub(eye).dot(dir)
      }
    }
    for (let i = 0; i < this.items.length; i++) {
      const c = this.items[i]
      if (!c.enabled) continue
      _tmp.copy(c.object.position).sub(eye)
      const t = _tmp.dot(dir)
      if (t < 0.1 || t > bestT) continue
      const miss = _tmp.addScaledVector(dir, -t).length()
      if (miss < Math.max(0.12, c.radius)) {
        bestT = t
        best = { kind: 'object', item: c }
      }
    }
    return best
  }

  /** `+use` press: pick up what's under the crosshair, or drop what's held. Returns true if something changed. */
  use(eye: THREE.Vector3, dir: THREE.Vector3, viewYaw = 0): boolean {
    if (this.held) {
      this.drop()
      return true
    }
    const h = this.pick(eye, dir)
    if (!h) return false
    this.pickup(h, eye, viewYaw)
    return true
  }

  pickup(h: Held, eye?: THREE.Vector3, viewYaw = 0): void {
    if (this.held) this.drop()
    this.held = h
    this.stretch = 0
    this.viewYawQuat.setFromAxisAngle(_axis.set(0, 1, 0), viewYaw)
    const q = h.kind === 'body' ? h.body.q : h.item.object.quaternion
    this.relQuat.copy(this.viewYawQuat).invert().multiply(q)
    if (h.kind === 'body') this.physics?.grab(h.body)
    else {
      h.item.loose = false
      h.item.velocity.set(0, 0, 0)
    }
    const p = h.kind === 'body' ? h.body.pos : h.item.object.position
    this.distance = eye ? Math.max(this.minDistance, Math.min(this.holdDistance, p.distanceTo(eye))) : this.holdDistance
    this.onPickup?.(h)
  }

  /** Soft drop (keeps a little of the carry velocity). */
  drop(): void {
    this.release(false)
  }

  /** Throw along the last view direction. */
  throw(strength = 1): void {
    this.release(true, strength)
  }

  /** Rotate the held object (radians) around the view up / right axes. */
  rotate(yaw: number, pitch = 0): void {
    if (!this.held) return
    if (yaw) this.relQuat.premultiply(_q.setFromAxisAngle(_axis.set(0, 1, 0), yaw))
    if (pitch) this.relQuat.premultiply(_q.setFromAxisAngle(_axis.set(1, 0, 0), pitch))
  }

  /**
   * Per frame. `eye` = camera world position, `dir` = unit view direction, `viewYaw` = player yaw (radians).
   * Zero allocations.
   */
  update(dt: number, eye: THREE.Vector3, dir: THREE.Vector3, viewYaw = 0): void {
    this.lastEye.copy(eye)
    this.lastDir.copy(dir)
    const h = this.held
    if (h) {
      const radius = h.kind === 'body' ? Math.min(0.45, h.body.radius) : h.item.radius
      const want = h.kind === 'object' && h.item.holdDistance !== undefined ? h.item.holdDistance : this.holdDistance
      let dist = want
      // Wall pull-back: never place the target inside/behind a wall.
      if (this.world && this.world.raycast(eye, dir, want + radius, this.mask, _hit)) {
        dist = Math.max(this.minDistance, _hit.t - radius - 0.02)
      }
      this.distance = dist
      _target.copy(eye).addScaledVector(dir, dist)

      this.viewYawQuat.setFromAxisAngle(_axis.set(0, 1, 0), viewYaw)
      const pos = h.kind === 'body' ? h.body.pos : h.item.object.position
      if (h.kind === 'body') {
        this.holdTarget.target.copy(_target)
        const qd = h.body.q
        qd.slerp(_q.copy(this.viewYawQuat).multiply(this.relQuat), 1 - Math.exp(-10 * dt))
      } else {
        const obj = h.item.object
        const k = 1 - Math.exp(-(this.stiffness / Math.sqrt(Math.max(0.25, h.item.mass))) * dt)
        _tmp.copy(obj.position)
        obj.position.lerp(_target, k)
        h.item.velocity.copy(obj.position).sub(_tmp).divideScalar(Math.max(dt, 1e-4))
        obj.quaternion.slerp(_q.copy(this.viewYawQuat).multiply(this.relQuat), 1 - Math.exp(-12 * dt))
        // LOS guard: if geometry is between eye and object, pull it back onto the ray.
        if (this.world && !this.world.lineOfSight(eye, obj.position, this.mask, radius * 0.5)) {
          obj.position.copy(_target)
          h.item.velocity.set(0, 0, 0)
        }
      }
      // Auto-drop when stretched too far for too long (snagged behind geometry).
      const strain = pos.distanceTo(_target)
      this.stretch = strain > this.breakDistance ? this.stretch + dt : 0
      if (this.stretch > this.breakTime) this.drop()
    }
    this.updateLoose(dt)
  }

  private release(thrown: boolean, strength = 1): void {
    const h = this.held
    if (!h) return
    this.held = null
    if (h.kind === 'body') {
      if (thrown) {
        const speed = (this.throwSpeed * strength) / Math.sqrt(Math.max(0.5, h.body.mass))
        this.physics?.release(_tmp.copy(this.lastDir).multiplyScalar(speed))
      } else this.physics?.release()
    } else {
      const c = h.item
      if (thrown) {
        const speed = (this.throwSpeed * strength) / Math.sqrt(Math.max(0.5, c.mass))
        c.velocity.copy(this.lastDir).multiplyScalar(speed)
      } else if (c.velocity.length() > 2.5) c.velocity.setLength(2.5)
      c.loose = true
    }
    this.onDrop?.(h, thrown)
  }

  /** Minimal ballistic settle for released plain objects. */
  private updateLoose(dt: number): void {
    const step = Math.min(dt, 1 / 30)
    for (let i = 0; i < this.items.length; i++) {
      const c = this.items[i]
      if (!c.loose) continue
      const v = c.velocity
      const p = c.object.position
      v.y -= this.gravity * step
      const speed = v.length()
      if (speed > 1e-4 && this.world) {
        _dir.copy(v).divideScalar(speed)
        const travel = speed * step
        if (this.world.raycast(p, _dir, travel + c.radius, this.mask, _hit)) {
          const impact = speed
          p.addScaledVector(_dir, Math.max(0, _hit.t - c.radius))
          // Floor-ish hit when moving mostly downward: settle; otherwise bounce off the wall horizontally.
          if (_dir.y < -0.6) {
            v.y = -v.y * 0.25
            v.x *= 0.6
            v.z *= 0.6
          } else {
            v.x *= -0.3
            v.z *= -0.3
          }
          if (impact > 1.5) this.onImpact?.(c, impact)
        } else p.addScaledVector(v, step)
      } else p.addScaledVector(v, step)

      // Rest detection against the floor below.
      if (this.world) {
        const onFloor = this.world.raycast(p, _down, c.radius + 0.03, this.mask, _hit)
        if (onFloor && Math.abs(v.y) < 0.6 && v.x * v.x + v.z * v.z < 0.04) {
          p.y = _hit.y + c.radius
          v.set(0, 0, 0)
          c.loose = false
        }
      } else if (p.y <= c.radius) {
        p.y = c.radius
        v.set(0, 0, 0)
        c.loose = false
      }
      if (p.y < -50) {
        c.loose = false
        v.set(0, 0, 0)
      }
    }
  }
}
