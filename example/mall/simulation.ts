import RAPIER from '@dimforge/rapier3d-compat'
import { clamp, createRng, ease, mix } from '../../src/core/rng'
import { STRIDE, type Point } from '../../src/runtime/scene'
import type { Camera } from '../../src/runtime/renderer'
import { type Mall } from './layout'
import { cameraAt, COLLAPSE, LEVELS, SEED, TICK_HZ, type View } from './reference'

let ready: Promise<void> | undefined
export function initSimulation() {
  return (ready ??= RAPIER.init())
}

export function cameraInput(view: View, seconds: number, forecast?: Point): Camera {
  const glitch = Math.sin(seconds * 28.1) + Math.sin(seconds * 39.6) > 0.38 ? 1 : 0.075
  const power: [number, number, number, number] = {
    business: [1, 1, 0, 0],
    closing: [0.113, 0.125, 0, 0],
    emergency: [0.073, 0.033, 0.91, 0],
    blackout: [0.011, 0.001, 0, 0],
    malfunction: [0.07 + glitch * 0.32, glitch * 0.67, 0.47, 0],
  }[view.light] as [number, number, number, number]
  power[3] = +view.torch
  const day = view.light === 'business'
  return {
    eye: view.eye,
    look: view.look,
    fov: view.fov,
    seconds,
    power,
    forecast,
    fog: day ? [0.18, 0.224, 0.23, 0.0046] : [0.007 + power[2] * 0.075, 0.019 * power[0], 0.025 * power[0], 0.013],
  }
}

export interface Ride {
  height: number
  open: number
}
export class Mechanisms {
  private readonly home: number[]
  private readonly saved: [number, Float32Array][]
  constructor(private mall: Mall) {
    this.home = mall.animations.map((i) => mall.scene.data[i * STRIDE + 1])
    const moving = [...mall.escalators.flatMap((b) => b.steps), ...mall.lifts.flatMap((c) => c.parts.map(([id]) => id))]
    this.saved = moving.map((id) => [id, mall.scene.data.slice(id * STRIDE, (id + 1) * STRIDE)])
  }
  dispose() {
    for (const [id, original] of this.saved) this.mall.scene.data.set(original, id * STRIDE)
    this.mall.animations.forEach((id, i) => {
      this.mall.scene.data[id * STRIDE + 1] = this.home[i]
    })
  }
  update(seconds: number, lifts: (id: number) => Ride) {
    const data = this.mall.scene.data
    for (const bank of this.mall.escalators) {
      const delta = (((seconds * bank.speed) % 12) + 12) % 12
      for (let i = 0; i < bank.steps.length; i++) {
        const offset = bank.steps[i] * STRIDE
        const along = ((i * 12) / bank.steps.length + delta) % 12
        data[offset + 2] = -6 + along
        data[offset + 1] = bank.base + along / 2 - 0.105
      }
    }
    this.mall.lifts.forEach((cab, i) => {
      const { height, open } = lifts(i)
      for (const [id, local] of cab.parts) data[id * STRIDE + 1] = local + height
      const direction = Math.sign(cab.x)
      for (const side of [-1, 1]) {
        const off = (side < 0 ? cab.left : cab.right) * STRIDE
        data[off + 2] = cab.z - direction * side * (0.9 + 0.81 * open)
        data[off + 4] = 1.8 - 1.62 * open
      }
    })
    this.mall.animations.forEach((id, i) => {
      data[id * STRIDE + 1] = this.home[i] + 0.23 * Math.sin(seconds * 0.66 + i * 2.4)
    })
  }
}

interface Item {
  id: number
  body: RAPIER.RigidBody
  start: Float32Array
}

/** Real dynamic colliders are only allocated for released stock and items picked up by the player. */
export class Merchandise {
  private world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  private events = new RAPIER.EventQueue(true)
  private readonly items: Item[] = []
  private readonly byId = new Map<number, Item>()
  private readonly bins = new Map<number, number[]>()
  private tick = 0
  private startTime = Infinity
  private held?: Item
  private live = 0
  private pairs = 0
  private released = false
  get active() {
    return this.live
  }
  get contacts() {
    return this.pairs
  }
  get carrying() {
    return !!this.held
  }
  get collapsed() {
    return this.released
  }
  get count() {
    return this.items.length
  }
  constructor(
    private mall: Mall,
    private track?: (id: number) => void,
    interactive = false,
  ) {
    this.world.timestep = 1 / TICK_HZ
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(90, 0.25, 60).setTranslation(0, -6.25, 0))
    // The merchandising area uses the same shop fixtures as the player collision grid.
    for (const c of mall.world.colliders) {
      if (c.y >= 0 || c.y < -6 || Math.abs(c.x) > 29 || Math.abs(c.z) > 46) continue
      if (c.hw < 0.025 || c.hd < 0.025 || c.hh < 0.035) continue
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(c.hw, c.hh, c.hd)
          .setTranslation(c.x, c.y, c.z)
          .setRotation({ x: 0, y: Math.sign(c.sin) * Math.sqrt((1 - c.cos) / 2), z: 0, w: Math.sqrt((1 + c.cos) / 2) }),
      )
    }
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(5.29, 0.041, 0.62).setTranslation(0, -5.22, 26))
    const bodies = LEVELS[mall.tier].bodies
    for (const id of mall.specials.slice(0, bodies)) this.create(id)
    if (interactive)
      for (const id of mall.productIds) {
        const n = id * STRIDE,
          a = mall.scene.data
        const key = Math.floor(a[n] / 3) * 1024 + Math.floor(a[n + 2] / 3)
        let bin = this.bins.get(key)
        if (!bin) this.bins.set(key, (bin = []))
        bin.push(id)
      }
  }
  private create(id: number) {
    const a = this.mall.scene.data
    const start = a.slice(STRIDE * id, STRIDE * (id + 1))
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(start[0], start[1], start[2])
        .setEnabled(false)
        .setLinearDamping(0.12)
        .setAngularDamping(0.65),
    )
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(start[4] * 0.49, start[5] * 0.49, start[6] * 0.49)
        .setRestitution(0.23)
        .setFriction(0.57)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body,
    )
    const item = { id, body, start }
    this.items.push(item)
    this.byId.set(id, item)
    return item
  }

  collapse(time: number) {
    if (this.released) return
    this.released = true
    this.startTime = Math.min(this.startTime, time)
    const rng = createRng(SEED + 13)
    for (let i = 0; i < LEVELS[this.mall.tier].bodies; i++) {
      const { body, start } = this.items[i]
      if (body.isEnabled()) continue
      body.setEnabled(true)
      const dir = start[2] > 26 ? 1 : -1
      body.setLinvel({ x: rng.range(-1.3, 1.3), y: rng.range(0.28, 2.5), z: dir * rng.range(1.1, 4.5) }, true)
      body.setAngvel({ x: rng.range(-8, 8), y: rng.range(-3, 3), z: rng.range(-9, 9) }, true)
      this.live++
    }
  }

  candidate(view: View) {
    if (view.eye[1] > -1 || view.eye[1] < -6) return -1
    const a = this.mall.scene.data
    const [x, y, z] = view.eye
    const dx = view.look[0] - x,
      dy = view.look[1] - y,
      dz = view.look[2] - z
    const length = Math.hypot(dx, dy, dz)
    let best = -1,
      score = Infinity
    const check = (id: number) => {
      const n = id * STRIDE,
        px = a[n] - x,
        py = a[n + 1] - y,
        pz = a[n + 2] - z
      const along = (px * dx + py * dy + pz * dz) / length
      if (along < 0.1 || along > 2.5) return
      const miss = px * px + py * py + pz * pz - along * along
      if (
        miss < 0.034 &&
        miss + along * 0.037 < score &&
        this.mall.world.lineOfSight({ x, y, z }, { x: x + px, y: y + py, z: z + pz })
      ) {
        best = id
        score = miss + along * 0.037
      }
    }
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        this.bins.get((Math.floor(x / 3) + i) * 1024 + Math.floor(z / 3) + j)?.forEach(check)
      }
    // Released stock can have left its original cell.
    for (const item of this.items) if (item.body.isEnabled()) check(item.id)
    return best
  }
  pick(view: View, time: number): boolean {
    if (this.held) {
      this.held.body.setGravityScale(1, true)
      this.held = undefined
      return true
    }
    const best = this.candidate(view)
    if (best < 0) return false
    const item = this.byId.get(best) ?? this.create(best)
    this.held = item
    item.body.setEnabled(true)
    item.body.setGravityScale(0, true)
    this.startTime = Math.min(time, this.startTime)
    this.track?.(best)
    return true
  }

  advance(time: number, look?: View) {
    if (time < this.startTime) return
    const target = Math.floor((time - this.startTime) * TICK_HZ + 1e-6)
    while (this.tick < target) {
      if (this.held && look) {
        const b = this.held.body,
          p = b.translation()
        const [x, y, z] = look.eye,
          dx = look.look[0] - x,
          dy = look.look[1] - y,
          dz = look.look[2] - z
        const reach = 1.08 / Math.hypot(dx, dy, dz)
        b.setLinvel(
          { x: 12 * (x + dx * reach - p.x), y: 12 * (y + dy * reach - p.y - 0.13), z: 12 * (z + dz * reach - p.z) },
          true,
        )
        b.setAngvel({ x: 0, y: 0, z: 0 }, true)
      }
      this.world.step(this.events)
      this.events.drainCollisionEvents((_a, _b, start) => {
        this.pairs += start ? 1 : -1
      })
      this.tick++
    }
    const a = this.mall.scene.data
    this.live = 0
    for (const { id, body } of this.items) {
      if (!body.isEnabled()) continue
      if (!body.isSleeping()) this.live++
      const n = id * STRIDE,
        p = body.translation(),
        q = body.rotation()
      a[n] = p.x
      a[n + 1] = p.y
      a[n + 2] = p.z
      a[n + 8] = q.x
      a[n + 9] = q.y
      a[n + 10] = q.z
      a[n + 11] = q.w
    }
  }
  dispose() {
    for (const item of this.items) this.mall.scene.data.set(item.start, item.id * STRIDE)
    this.events.free()
    this.world.free()
  }
}

export class Replay {
  private motion: Mechanisms
  readonly stock: Merchandise
  physicsMs = 0
  private last = -1
  constructor(readonly mall: Mall) {
    this.motion = new Mechanisms(mall)
    this.stock = new Merchandise(mall)
  }
  frame(time: number) {
    if (time < this.last) throw new RangeError('Replay time must be monotonic. Create a new replay to rewind.')
    this.last = time
    const view = cameraAt(time)
    this.motion.update(time, (id) =>
      id === 0
        ? { height: view.lift, open: 1 - ease((time - 102.4) / 0.6) + ease((time - 117) / 0.6) }
        : { height: mix(-12, 24, 0.5 + 0.5 * Math.sin(time * 0.139 + id * 1.3)), open: 0 },
    )
    this.physicsMs = 0
    if (time >= COLLAPSE && (time < 140 || !this.stock.collapsed || this.stock.active > 0)) {
      const physicsStart = performance.now()
      this.stock.collapse(COLLAPSE)
      this.stock.advance(Math.min(140, time))
      this.physicsMs = performance.now() - physicsStart
    }
    return cameraInput(view, time, cameraAt(clamp(time + 1.8, 0, 160)).eye)
  }
  dispose() {
    this.stock.dispose()
    this.motion.dispose()
  }
}
