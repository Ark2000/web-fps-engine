import * as THREE from 'three/webgpu'
import type { InstanceHandle, InstancePool } from '../../render/InstancePool'
import { MASK_PHYSICS, SpatialWorld } from '../../world/SpatialWorld'

const V = THREE.Vector3
const G = 9.8

// Preallocated scratch objects 鈥?zero per-step allocations
const tmp = new V()
const rVec = new V()
const nVec = new V()
const vp = new V()
const rn = new V()
const jVec = new V()
const scaleOne = new V(1, 1, 1)
const m3 = new THREE.Matrix3()
const rot = new THREE.Matrix3()
const tmp4 = new THREE.Matrix4()
const qd = new THREE.Quaternion()

export function boxPoints(w: number, h: number, d: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = []
  for (const x of [-w / 2, w / 2]) {
    for (const y of [-h / 2, h / 2]) {
      for (const z of [-d / 2, d / 2]) out.push(new V(x, y, z))
    }
  }
  return out
}

export function cylPoints(rad: number, h: number, k = 10): THREE.Vector3[] {
  const out: THREE.Vector3[] = []
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2
    for (const y of [-h / 2, h / 2]) {
      out.push(new V(Math.cos(a) * rad, y, Math.sin(a) * rad))
    }
  }
  return out
}

export interface PhysicsActor {
  x: number
  z: number
  vx: number
  vz: number
  r: number
  top: number
  player?: boolean
}

export interface HoldTarget {
  target: THREE.Vector3
  strain?: number
}

export interface BodyOptions {
  size: [number, number, number]
  mass?: number
  points?: THREE.Vector3[]
  kind?: string
  label?: string
  breakable?: boolean
  shelf?: { open: boolean } | null
  bounce?: number
  friction?: number
  pool?: InstancePool
  handle?: InstanceHandle
  scale?: THREE.Vector3
}

export interface RigidBody {
  mesh: THREE.Object3D | null
  pool: InstancePool | null
  handle: InstanceHandle
  scale: THREE.Vector3
  points: THREE.Vector3[]
  pos: THREE.Vector3
  q: THREE.Quaternion
  v: THREE.Vector3
  w: THREE.Vector3
  invMass: number
  mass: number
  invI: THREE.Vector3
  radius: number
  flat: number
  half: number
  kind: string
  label?: string
  breakable: boolean
  carry: boolean
  sleeping: boolean
  idle: number
  heard: number
  thrown: boolean
  gone: boolean
  shelf: { open: boolean } | null
  e: number
  mu: number
}

/**
 * DOM-free sequential-impulse rigid-body solver for clutter & throwable props.
 * Upgrades Signal's original solver:
 *  - Broadphase backed by SpatialWorld.query with preallocated Int32Array (zero Set/Map allocs)
 *  - Optional InstancePool target (260 clutter props in ~5 draw calls instead of 260)
 *  - Wall-safe shove (no kicking props through walls into the void)
 */
export class PhysicsWorld {
  readonly spatial: SpatialWorld
  readonly bodies: RigidBody[] = []
  readonly dynamic: { min: [number, number, number]; max: [number, number, number] }[] = []
  held: RigidBody | null = null
  time = 0
  onImpact: ((b: RigidBody, speed: number, actor?: PhysicsActor) => void) | null = null
  onBreak: ((b: RigidBody) => void) | null = null

  private readonly queryBuf = new Int32Array(256)
  private readonly push = new Float64Array(6)

  constructor(spatial?: SpatialWorld) {
    this.spatial = spatial ?? new SpatialWorld({ cell: 2 })
  }

  solid(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
    return this.spatial.addAABB(x0, y0, z0, x1, y1, z1, MASK_PHYSICS)
  }

  add(
    target: THREE.Object3D | { position: THREE.Vector3; quaternion: THREE.Quaternion },
    o: BodyOptions,
  ): RigidBody {
    const [w, h, d] = o.size
    const mass = o.mass ?? 1
    const isObj = 'isObject3D' in target && (target as THREE.Object3D).isObject3D
    const b: RigidBody = {
      mesh: isObj ? (target as THREE.Object3D) : null,
      pool: o.pool ?? null,
      handle: o.handle ?? -1,
      scale: o.scale ? o.scale.clone() : scaleOne.clone(),
      points: o.points ?? boxPoints(w, h, d),
      pos: target.position.clone(),
      q: target.quaternion.clone(),
      v: new V(),
      w: new V(),
      invMass: 1 / mass,
      mass,
      invI: new V(
        12 / (mass * (h * h + d * d)),
        12 / (mass * (w * w + d * d)),
        12 / (mass * (w * w + h * h)),
      ),
      radius: Math.hypot(w, h, d) * 0.5,
      flat: Math.max(w, d) * 0.5,
      half: h * 0.5,
      kind: o.kind ?? 'wood',
      label: o.label,
      breakable: !!o.breakable,
      carry: mass <= 9,
      sleeping: true,
      idle: 0,
      heard: 0,
      thrown: false,
      gone: false,
      shelf: o.shelf ?? null,
      e: o.bounce ?? 0.22,
      mu: o.friction ?? 0.55,
    }
    this.bodies.push(b)
    this.syncVisual(b)
    return b
  }

  private syncVisual(b: RigidBody): void {
    if (b.pool && b.handle >= 0) {
      b.pool.setTRS(b.handle, b.pos, b.q, b.scale)
    } else if (b.mesh) {
      b.mesh.position.copy(b.pos)
      b.mesh.quaternion.copy(b.q)
    }
  }

  wake(b: RigidBody): void {
    if (b.gone) return
    if (b.shelf) {
      if (!b.shelf.open) return
      b.shelf = null
    }
    b.sleeping = false
    b.idle = 0
  }

  step(dt: number, actors: readonly PhysicsActor[] = [], hold: HoldTarget | null = null): void {
    this.time += dt
    const steps = dt > 1 / 45 ? 3 : 2
    const h = dt / steps
    const list = this.bodies
    const nBodies = list.length

    for (let i = 0; i < nBodies; i++) {
      const b = list[i]
      if (b.gone) continue
      for (let a = 0; a < actors.length; a++) this.shove(b, actors[a])
    }

    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < nBodies; i++) {
        const b = list[i]
        if (b.gone || b.sleeping) continue
        this.integrate(b, h, b === this.held ? hold : null)
        this.collide(b, h)
      }
      this.pairs()
    }

    for (let i = 0; i < nBodies; i++) {
      const b = list[i]
      if (b.gone) continue
      const wasAwake = !b.sleeping
      if (wasAwake && b !== this.held) {
        const still = b.v.lengthSq() < 0.02 && b.w.lengthSq() < 0.2
        b.idle = still ? b.idle + dt : 0
        if (b.idle > 0.45 || b.pos.y < -2) {
          b.sleeping = true
          b.thrown = false
          b.v.set(0, 0, 0)
          b.w.set(0, 0, 0)
          if (b.pos.y < -2) {
            b.gone = true
            if (b.pool && b.handle >= 0) b.pool.setVisible(b.handle, false)
            else if (b.mesh) b.mesh.visible = false
          }
        }
      }
      if (wasAwake || b === this.held) {
        this.syncVisual(b)
      }
    }
  }

  private integrate(b: RigidBody, h: number, hold: HoldTarget | null): void {
    if (hold) {
      tmp.copy(hold.target).sub(b.pos)
      const far = tmp.length()
      tmp.multiplyScalar(16)
      if (tmp.length() > 9) tmp.setLength(9)
      b.v.lerp(tmp, 1 - Math.exp(-h * 34))
      b.w.multiplyScalar(Math.exp(-h * 9))
      hold.strain = far
    } else {
      b.v.y -= G * h
      b.v.multiplyScalar(Math.exp(-h * 0.05))
      b.w.multiplyScalar(Math.exp(-h * 0.35))
    }
    const prevX = b.pos.x
    const prevY = b.pos.y
    const prevZ = b.pos.z
    b.pos.addScaledVector(b.v, h)
    // Prevent thin-wall tunneling: if body center crosses a static solid, clamp back.
    if (
      !this.spatial.lineOfSight(
        { x: prevX, y: prevY, z: prevZ },
        b.pos,
        MASK_PHYSICS,
        0.01,
      )
    ) {
      b.pos.x = prevX
      b.pos.z = prevZ
      b.v.x *= -b.e
      b.v.z *= -b.e
    }
    qd.set(b.w.x * h * 0.5, b.w.y * h * 0.5, b.w.z * h * 0.5, 0).multiply(b.q)
    b.q.x += qd.x
    b.q.y += qd.y
    b.q.z += qd.z
    b.q.w += qd.w
    b.q.normalize()
  }

  private inertia(b: RigidBody, v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.copy(v).applyMatrix3(m3.copy(rot).transpose())
    out.set(out.x * b.invI.x, out.y * b.invI.y, out.z * b.invI.z)
    return out.applyMatrix3(rot)
  }

  private impulse(b: RigidBody, rr: THREE.Vector3, normal: THREE.Vector3): number {
    vp.copy(b.w).cross(rr).add(b.v)
    const vn = vp.dot(normal)
    if (vn >= 0) return 0
    rn.copy(rr).cross(normal)
    this.inertia(b, rn, tmp)
    const k = b.invMass + tmp.cross(rr).dot(normal)
    const e = -vn > 1.1 ? b.e : 0
    const j = (-(1 + e) * vn) / k
    jVec.copy(normal).multiplyScalar(j)
    b.v.addScaledVector(jVec, b.invMass)
    b.w.add(this.inertia(b, rn.copy(rr).cross(jVec), tmp))

    vp.copy(b.w).cross(rr).add(b.v)
    const vt = vp.addScaledVector(normal, -vp.dot(normal))
    const slide = vt.length()
    if (slide > 1e-4) {
      vt.multiplyScalar(1 / slide)
      rn.copy(rr).cross(vt)
      this.inertia(b, rn, tmp)
      const kt = b.invMass + tmp.cross(rr).dot(vt)
      const jt = Math.min(slide / kt, b.mu * j)
      jVec.copy(vt).multiplyScalar(-jt)
      b.v.addScaledVector(jVec, b.invMass)
      b.w.add(this.inertia(b, rn.copy(rr).cross(jVec), tmp))
    }
    return -vn
  }

  private testBox(
    b: RigidBody,
    cx: number,
    cy: number,
    cz: number,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    pass: number,
    state: { hit: number; touching: number },
  ): void {
    if (cx <= minX || cx >= maxX || cy <= minY || cy >= maxY || cz <= minZ || cz >= maxZ) return
    const d0 = cx - minX
    const d1 = maxX - cx
    const d2 = cy - minY
    const d3 = maxY - cy
    const d4 = cz - minZ
    const d5 = maxZ - cz
    let f = 0
    let best = d0
    if (d1 < best) { best = d1; f = 1 }
    if (d2 < best) { best = d2; f = 2 }
    if (d3 < best) { best = d3; f = 3 }
    if (d4 < best) { best = d4; f = 4 }
    if (d5 < best) { best = d5; f = 5 }

    const axis = f >> 1
    const sign = f & 1 ? 1 : -1
    if (pass === 0 && axis === 1 && sign > 0) state.touching++
    nVec.set(0, 0, 0).setComponent(axis, sign)
    const imp = this.impulse(b, rVec, nVec)
    if (imp > state.hit) state.hit = imp
    const slot = axis * 2 + (sign > 0 ? 0 : 1)
    if (pass === 0 && best > this.push[slot]) this.push[slot] = best
  }

  private collide(b: RigidBody, h: number): void {
    rot.setFromMatrix4(tmp4.makeRotationFromQuaternion(b.q))
    const nSolids = this.spatial.query(b.pos.x, b.pos.z, b.radius + 0.12, MASK_PHYSICS, this.queryBuf)
    const state = { hit: 0, touching: 0 }
    this.push.fill(0)
    const pts = b.points
    const colliders = this.spatial.colliders

    for (let pass = 0; pass < 2; pass++) {
      for (let pi = 0; pi < pts.length; pi++) {
        rVec.copy(pts[pi]).applyMatrix3(rot)
        const cx = b.pos.x + rVec.x
        const cy = b.pos.y + rVec.y
        const cz = b.pos.z + rVec.z
        if (cy < 0.002) {
          if (pass === 0) state.touching++
          if (cy < 0) {
            nVec.set(0, 1, 0)
            const imp = this.impulse(b, rVec, nVec)
            if (imp > state.hit) state.hit = imp
            if (pass === 0 && -cy > this.push[2]) this.push[2] = -cy
          }
        }
        for (let si = 0; si < nSolids; si++) {
          const c = colliders[this.queryBuf[si]]
          this.testBox(b, cx, cy, cz, c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ, pass, state)
        }
        for (let di = 0; di < this.dynamic.length; di++) {
          const s = this.dynamic[di]
          this.testBox(b, cx, cy, cz, s.min[0], s.min[1], s.min[2], s.max[0], s.max[1], s.max[2], pass, state)
        }
      }
    }

    if (state.touching > 0) {
      b.w.multiplyScalar(Math.exp(-h * 2.5))
      if (state.touching >= 3 && b.v.lengthSq() < 0.09) {
        b.w.multiplyScalar(Math.exp(-h * 14))
        b.v.multiplyScalar(Math.exp(-h * 8))
      }
    }
    b.pos.x += (this.push[0] - this.push[1]) * 0.8
    b.pos.y += (this.push[2] - this.push[3]) * 0.8
    b.pos.z += (this.push[4] - this.push[5]) * 0.8

    if (state.hit > 1.15 && this.time - b.heard > 0.09) {
      b.heard = this.time
      if (b.breakable && state.hit > 4.2) {
        this.shatter(b)
        return
      }
      this.onImpact?.(b, state.hit)
    }
  }

  shatter(b: RigidBody): void {
    b.gone = true
    if (b.pool && b.handle >= 0) b.pool.setVisible(b.handle, false)
    else if (b.mesh) b.mesh.visible = false
    if (this.held === b) this.held = null
    this.onBreak?.(b)
  }

  private pairs(): void {
    const list = this.bodies
    const n = list.length
    for (let i = 0; i < n; i++) {
      const a = list[i]
      if (a.gone || a.sleeping) continue
      const ra = Math.min(a.flat, a.half * 1.4) + 0.01
      for (let j = 0; j < n; j++) {
        if (i === j) continue
        const b = list[j]
        if (b.gone || (j < i && !b.sleeping)) continue
        const rb = Math.min(b.flat, b.half * 1.4) + 0.01
        const dx = a.pos.x - b.pos.x
        const dy = a.pos.y - b.pos.y
        const dz = a.pos.z - b.pos.z
        const sumR = ra + rb
        const d2 = dx * dx + dy * dy + dz * dz
        if (d2 >= sumR * sumR || d2 < 1e-10) continue
        const d = Math.sqrt(d2)
        const gap = sumR - d
        tmp.set(dx / d, dy / d, dz / d)
        const wa = a.invMass
        const wb = b.sleeping && b.shelf && !b.shelf.open ? 0 : b.invMass
        const total = wa + wb
        a.pos.addScaledVector(tmp, (gap * wa) / total)
        b.pos.addScaledVector(tmp, (-gap * wb) / total)
        const rel = vp.copy(a.v).sub(b.v).dot(tmp)
        if (rel < 0) {
          const jn = (-1.2 * rel) / total
          a.v.addScaledVector(tmp, jn * wa)
          b.v.addScaledVector(tmp, -jn * wb)
        }
        if (wb > 0) this.wake(b)
      }
    }
  }

  private shove(b: RigidBody, a: PhysicsActor): void {
    if (b === this.held) return
    const dx = b.pos.x - a.x
    const dz = b.pos.z - a.z
    const reach = a.r + b.flat * 0.85
    if (dx * dx + dz * dz > reach * reach || b.pos.y - b.half > a.top) return
    if (b.shelf && !b.shelf.open) return
    const d = Math.hypot(dx, dz) || 1e-4
    const nx = dx / d
    const nz = dz / d
    const closing = a.vx * nx + a.vz * nz
    // Wall-safe positional nudge: never shove a prop across a static wall.
    const nextX = b.pos.x + nx * (reach - d)
    const nextZ = b.pos.z + nz * (reach - d)
    if (
      this.spatial.lineOfSight(
        b.pos,
        { x: nextX, y: b.pos.y, z: nextZ },
        MASK_PHYSICS,
        0.01,
      )
    ) {
      b.pos.x = nextX
      b.pos.z = nextZ
    }
    const lack = Math.min(4.5, closing * 1.2) - (b.v.x * nx + b.v.z * nz)
    if (closing <= 0.05 || lack <= 0) return
    this.wake(b)
    rVec.set(-nx * b.flat * 0.8, b.half * 0.35, -nz * b.flat * 0.8)
    rot.setFromMatrix4(tmp4.makeRotationFromQuaternion(b.q))
    jVec.set(nx, 0.1, nz).multiplyScalar(b.mass * lack * (b.mass > 4 ? 0.35 : 1))
    b.v.addScaledVector(jVec, b.invMass)
    b.w.add(this.inertia(b, rn.copy(rVec).cross(jVec), tmp))
    if (closing > 1.2 && this.time - b.heard > 0.25) {
      b.heard = this.time
      this.onImpact?.(b, closing * 0.8, a)
    }
  }

  pick(origin: THREE.Vector3, dir: THREE.Vector3, reach = 2.3): RigidBody | null {
    let best: RigidBody | null = null
    let bt = reach
    const list = this.bodies
    for (let i = 0; i < list.length; i++) {
      const b = list[i]
      if (b.gone || (b.shelf && !b.shelf.open)) continue
      tmp.copy(b.pos).sub(origin)
      const t = tmp.dot(dir)
      if (t < 0.1 || t > bt) continue
      const miss = tmp.addScaledVector(dir, -t).length()
      const rad = Math.max(0.09, Math.min(b.radius, 0.3))
      if (miss < rad) {
        bt = t
        best = b
      }
    }
    return best
  }

  grab(b: RigidBody): void {
    this.held = b
    b.sleeping = false
    b.idle = 0
    if (b.shelf) b.shelf = null
  }

  release(v?: THREE.Vector3): void {
    const b = this.held
    if (!b) return
    this.held = null
    if (v) {
      b.v.copy(v)
      b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6)
      b.thrown = true
    } else if (b.v.length() > 3) {
      b.v.setLength(3)
    }
  }
}
