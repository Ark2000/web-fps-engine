import { clamp, ease, mix, wrapAngle } from '../../src/core/rng'
import { STRIDE, type Point } from '../../src/runtime/scene'
import type { Mall } from './layout'
import { levelName, LIGHTING, STOREY, type Lighting, type View } from './reference'
import { cameraInput, Mechanisms, Merchandise, type Ride } from './simulation'
import { Guide } from './guide'

export type Panel = 'walk' | 'lift' | 'code' | 'end'
export interface PlayerInput {
  forward: number
  strafe: number
  sprint: boolean
  turn: number
  pitch: number
}
export const STILL: PlayerInput = { forward: 0, strafe: 0, sprint: false, turn: 0, pitch: 0 }
type RideSession = {
  cab: number
  start: number
  duration: number
  from: number
  to: number
  origin: Point
  heading: number
  action: 'call' | 'choose' | 'travel'
}
export type Cue = 'chime' | 'relay' | 'slam' | 'wrong' | 'step' | 'fall' | 'item'

export class Game {
  readonly position = { x: 15, y: 0, z: 9.1 }
  yaw = Math.PI
  pitch = -0.07
  panel: Panel = 'walk'
  time = 0
  physicsMs = 0
  stage = 0
  torch = true
  selection = -1
  code = ''
  digit = 0
  notice = ''
  noticeUntil = 0
  lightOverride?: Lighting
  onCue?: (cue: Cue) => void
  private readonly motion: Mechanisms
  private readonly guide: Guide
  readonly stock: Merchandise
  private ride?: RideSession
  private transition = -100
  private distance = 0
  private lastFoot = 0
  private readonly cabs: Ride[]
  private readonly originalLamps: number[]
  private readonly props: [number, Float32Array][]
  private sighting = false
  constructor(
    readonly mall: Mall,
    track?: (id: number) => void,
  ) {
    this.stock = new Merchandise(mall, track, true)
    this.motion = new Mechanisms(mall)
    this.guide = new Guide(mall.world)
    this.cabs = mall.lifts.map((_, i) => ({ height: i === 0 ? 0 : -12 + i * 6, open: i === 0 ? 1 : 0 }))
    this.originalLamps = mall.markers.map((x) => mall.scene.data[STRIDE * x.lamp + 12])
    this.props = [...mall.credential, ...mall.watcher].map((id) => [
      id,
      mall.scene.data.slice(id * STRIDE, (id + 1) * STRIDE),
    ])
    mall.world.heightAt = (x, z, y) => this.heightAt(x, z, y)
    this.motion.update(0, (i) => this.cabs[i])
  }

  get floor() {
    return clamp(Math.round(this.position.y / STOREY), -2, 4)
  }
  get walking() {
    return this.panel === 'walk' && !this.ride
  }
  get objective() {
    return ['RESET THE ATRIUM RELAY', 'TAKE THE SECURITY CARD', 'UNLOCK THE STAFF EXIT', 'OUTSIDE'][this.stage]
  }
  get lighting(): Lighting {
    if (this.lightOverride) return this.lightOverride
    const dt = this.time - this.transition
    if (this.stage === 0) return 'closing'
    if (this.stage === 1) return dt < 1.4 ? 'malfunction' : 'emergency'
    if (this.stage === 2) return dt < 1.24 ? 'malfunction' : dt < 6 ? 'blackout' : 'closing'
    return 'business'
  }
  get target(): { point: Point; label: string } {
    const marker = this.mall.markers[Math.min(this.stage, 2)]
    const floor = Math.round((marker.position[1] - 1.3) / STOREY)
    if (this.floor !== floor) {
      const sign = this.position.x < 0 ? -1 : 1
      return { point: [sign * 45, this.floor * 6 + 1.65, 0], label: 'LIFT TO ' + levelName(floor) }
    }
    return { point: marker.position, label: ['RELAY', 'CARD', 'EXIT'][this.stage] ?? 'EXIT' }
  }
  get view(): View {
    const { x, y, z } = this.position
    const bob = 0.023 * Math.sin(this.distance * 3.6)
    const eye: Point = [x, y + 1.66 + bob, z]
    return {
      eye,
      look: [
        x + Math.sin(this.yaw) * Math.cos(this.pitch),
        eye[1] + Math.sin(this.pitch),
        z - Math.cos(this.yaw) * Math.cos(this.pitch),
      ],
      fov: 69,
      torch: this.torch,
      light: this.lighting,
      lift: this.cabs[0].height,
    }
  }
  get guidance() {
    const target = this.target
    const [x, , z] = target.point
    const p = this.position
    const approach = {
      x,
      y: this.floor * STOREY,
      z: z + (target.label.startsWith('LIFT') ? 0 : this.stage === 1 ? 1.35 : -1.35),
    }
    const via = this.walking && !this.marker() ? this.guide.waypoint(p, approach) : undefined
    const aim = via ?? { x, y: p.y, z }
    return {
      x: aim.x,
      z: aim.z,
      bearing: wrapAngle(Math.atan2(aim.x - p.x, p.z - aim.z) - this.yaw),
      distance: Math.hypot(aim.x - p.x, aim.z - p.z),
    }
  }
  private marker() {
    const p = this.position,
      target = this.mall.markers[this.stage]
    if (!target) return false
    const [x, y, z] = target.position
    const dx = x - p.x,
      dz = z - p.z
    return (
      Math.hypot(dx, y - p.y - 1.4, dz) < 2.4 &&
      this.mall.world.lineOfSight(this.positionAtEye(), { x, y, z }) &&
      Math.sin(this.yaw) * dx - Math.cos(this.yaw) * dz > 0.29 * Math.hypot(dx, dz)
    )
  }
  private positionAtEye() {
    const [x, y, z] = this.view.eye
    return { x, y, z }
  }
  private lift() {
    const p = this.position
    return this.mall.lifts.findIndex(
      (c) => Math.abs(c.z - p.z) < 1.67 && Math.abs(p.x - c.x) < 4.6 && Math.abs(p.x) > 44.05,
    )
  }
  get prompt() {
    if (this.panel === 'end') return 'SHIFT COMPLETE'
    if (this.panel === 'code') return 'ENTER PIN'
    if (this.panel === 'lift') return 'SELECT FLOOR'
    if (this.ride) return this.ride.action === 'call' ? 'CALLING LIFT' : 'IN TRANSIT'
    if (this.stock.carrying) return '[E]  DROP ITEM'
    if (this.marker()) return '[E]  ' + this.objective
    if (this.lift() >= 0) return '[E]  CALL LIFT'
    if (this.floor === -1 && this.stock.candidate(this.view) >= 0) return '[E]  HANDLE ITEM'
    return ''
  }

  /** Missing floor rectangles are impassable except for the actual belt or a boarded car. */
  private heightAt(x: number, z: number, previous: number) {
    const ax = Math.abs(x),
      az = Math.abs(z)
    if (ax >= 30 && ax < 36 && az <= 6) {
      for (const bank of this.mall.escalators) {
        if (Math.abs(x - bank.x) > 1.12) continue
        const y = bank.base + 0.5 * (z + 6)
        if (Math.abs(y - previous) < 0.46) return y
      }
      return Infinity
    }
    const y = Math.round(previous / 6) * 6 || 0
    if (ax < 44 && az < 18 && y > 0 && !(ax >= 30 && ax < 36 && az >= 6)) return Infinity
    if (ax >= 40.5 && ax < 44.24 && az < 6.1) return Infinity
    return y
  }
  private drive(dt: number, input: PlayerInput) {
    this.yaw = wrapAngle(this.yaw + input.turn)
    this.pitch = clamp(this.pitch + input.pitch, -1.47, 1.47)
    const p = this.position
    const factor = ((input.sprint ? 6.4 : 3.35) * dt) / Math.max(1, Math.hypot(input.forward, input.strafe))
    const dx = (Math.sin(this.yaw) * input.forward + Math.cos(this.yaw) * input.strafe) * factor
    let dz = (Math.sin(this.yaw) * input.strafe - Math.cos(this.yaw) * input.forward) * factor
    for (const bank of this.mall.escalators) {
      if (Math.abs(p.x - bank.x) > 1.12 || Math.abs(p.z) > 6) continue
      if (Math.abs(p.y - bank.base - 0.5 * (p.z + 6)) < 0.18) {
        dz += bank.speed * dt
        break
      }
    }
    const x = p.x,
      z = p.z
    this.mall.world.move(p, dx, dz, 0.25)
    this.distance += Math.hypot(p.x - x, p.z - z)
    if (this.distance - this.lastFoot > 1.68) {
      this.lastFoot = this.distance
      this.onCue?.('step')
    }
  }

  private call(cab: number) {
    const { x, y, z } = this.position
    const el = this.cabs[cab]
    this.ride = {
      cab,
      start: this.time,
      duration: Math.abs(y - el.height) / 5 + 1.4,
      from: el.height,
      to: y,
      origin: [x, y, z],
      heading: this.yaw,
      action: 'call',
    }
    this.selection = this.stage === 1 ? -1 : 0
    this.onCue?.('chime')
  }
  private animateRide() {
    const r = this.ride!
    const cab = this.cabs[r.cab],
      { x, z } = this.mall.lifts[r.cab],
      side = Math.sign(x)
    const u = this.time - r.start,
      t = u / r.duration
    const p = this.position
    if (r.action === 'call') {
      cab.height = mix(r.from, r.to, ease(u / (r.duration - 1.24)))
      cab.open = ease((u - r.duration + 1.27) / 0.39)
      const w = ease((u - r.duration + 0.88) / 0.88)
      p.x = mix(r.origin[0], x, w)
      p.z = mix(r.origin[2], z, w)
      this.yaw = r.heading + wrapAngle((-side * Math.PI) / 2 - r.heading) * w
      this.pitch *= 1 - w
      if (t >= 1) {
        this.panel = 'lift'
        r.action = 'choose'
        this.onCue?.('chime')
      }
    }
    if (r.action === 'travel') {
      cab.open = 1 - ease(u / 0.4) + ease((u - r.duration + 1.31) / 0.38)
      p.y = cab.height = mix(r.from, r.to, ease((u - 0.45) / (r.duration - 1.81)))
      const w = ease((u - r.duration + 0.89) / 0.89)
      p.x = x + side * 3.5 * w
      p.z = z
      this.yaw = (-side * Math.PI) / 2 + Math.PI * ease((t - 0.63) * 3)
      if (t >= 1) {
        this.ride = undefined
        this.onCue?.('chime')
      }
    }
  }
  private next() {
    const lamp = this.mall.markers[this.stage].lamp
    this.mall.scene.data[lamp * STRIDE + 12] = this.mall.m.cyan
    this.transition = this.time
    this.stage++
    this.onCue?.(this.stage === 1 ? 'relay' : this.stage === 2 ? 'fall' : 'chime')
    if (this.stage === 2) {
      this.stock.collapse(this.time)
      // The card leaves its slot and the stockroom mannequin appears at the end of the aisle.
      const data = this.mall.scene.data
      for (const id of this.mall.credential) data[id * STRIDE + 2] -= 0.5
      for (const id of this.mall.watcher) {
        data[id * STRIDE] += 4
        data[id * STRIDE + 2] -= 27.7
      }
      this.sighting = true
    }
    if (this.stage === 3) this.panel = 'end'
  }
  private say(msg: string) {
    this.notice = msg
    this.noticeUntil = this.time + 3.7
  }
  private enter(digit: number) {
    this.code += String(digit)
    if (this.code.length === 4) {
      if (this.code === '8022') this.next()
      else {
        this.code = ''
        this.say('DENIED   /   READ THE RECEIPT BACKWARDS')
        this.onCue?.('wrong')
      }
    }
  }

  press(key: string) {
    if (this.panel === 'end') return
    if (this.panel === 'lift') {
      const r = this.ride!
      if (['ArrowUp', 'KeyW', 'ArrowRight'].includes(key)) this.selection = clamp(this.selection + 1, -2, 4)
      if (['ArrowDown', 'KeyS', 'ArrowLeft'].includes(key)) this.selection = clamp(this.selection - 1, -2, 4)
      if (['Escape', 'KeyE', 'Enter', 'Space'].includes(key)) {
        if (key === 'Escape') this.selection = this.floor
        r.from = this.position.y
        r.to = this.selection * 6
        r.duration = 2.1 + Math.abs(r.to - r.from) / 4.8
        r.start = this.time
        r.action = 'travel'
        this.panel = 'walk'
        this.onCue?.('relay')
      }
      return
    }
    if (this.panel === 'code') {
      if (key === 'Escape') {
        this.panel = 'walk'
        this.code = ''
      }
      if (key === 'Backspace') this.code = this.code.slice(0, -1)
      if (['ArrowUp', 'ArrowRight', 'KeyD'].includes(key)) this.digit = (this.digit + 1) % 10
      if (['ArrowDown', 'ArrowLeft', 'KeyA'].includes(key)) this.digit = (this.digit + 9) % 10
      if (['KeyE', 'Enter', 'Space'].includes(key)) this.enter(this.digit)
      if (/^Digit[0-9]$/.test(key)) this.enter(Number(key.slice(-1)))
      return
    }
    if (key === 'KeyF') this.torch = !this.torch
    if (key === 'KeyL') {
      this.lightOverride =
        this.lightOverride === undefined ? LIGHTING[0] : LIGHTING[LIGHTING.indexOf(this.lightOverride) + 1]
      this.say('LIGHTING   /   ' + (this.lightOverride ?? 'STORY').toUpperCase())
    }
    if (!this.walking || !['KeyE', 'Space', 'Enter'].includes(key)) return
    if (this.stock.carrying) {
      this.stock.pick(this.view, this.time)
      return
    }
    if (this.marker()) {
      if (this.stage === 2) {
        this.panel = 'code'
        this.code = ''
        return
      }
      this.next()
      this.say(this.stage === 1 ? 'EAST LIFT ONLINE   /   FIND SECURITY ON B1' : 'RECEIPT   /   CLOSING TIME 22:08')
      return
    }
    const cab = this.lift()
    if (cab >= 0) {
      this.call(cab)
      return
    }
    if (this.stock.pick(this.view, this.time)) this.onCue?.('item')
    else this.say('MOVE CLOSER   /   FACE THE INTERACTION')
  }

  step(dt: number, input: PlayerInput = STILL) {
    this.time += dt
    if (this.walking) this.drive(dt, input)
    if (this.ride) this.animateRide()
    if (this.sighting) {
      const age = this.time - this.transition
      const p = this.position
      if (age > 8 || (age > 1.2 && Math.hypot(p.x - 12, p.z - 24.3) < 2.1)) {
        this.sighting = false
        this.onCue?.('slam')
        for (const [id, data] of this.props)
          if (this.mall.watcher.includes(id)) this.mall.scene.data.set(data, id * STRIDE)
      }
    }
    this.cabs.forEach((cab, id) => {
      if (this.ride?.cab === id) return
      if (
        Math.abs(this.position.x - this.mall.lifts[id].x) < 7 &&
        Math.abs(this.position.z - this.mall.lifts[id].z) < 5
      )
        return
      cab.height = -12 + 36 * (Math.sin(this.time * 0.14 + id * 2) + 1) * 0.5
      cab.open = 0
    })
    this.motion.update(this.time, (id) => this.cabs[id])
    const physicsStart = performance.now()
    this.stock.advance(this.time, this.view)
    this.physicsMs = performance.now() - physicsStart
    return cameraInput(this.view, this.time)
  }
  observe() {
    const { position: p, target } = this
    const dx = target.point[0] - p.x,
      dz = target.point[2] - p.z
    return {
      position: { ...p },
      yaw: this.yaw,
      pitch: this.pitch,
      time: this.time,
      floor: levelName(this.floor),
      light: this.lighting,
      torch: this.torch,
      objective: this.objective,
      panel: this.panel,
      prompt: this.prompt,
      target,
      distance: Math.hypot(dx, dz),
      bearing: wrapAngle(Math.atan2(dx, -dz) - this.yaw),
      stage: this.stage,
      guidance: this.guidance,
      selection: this.selection,
      activeBodies: this.stock.active,
      contacts: this.stock.contacts,
      carrying: this.stock.carrying,
    }
  }
  dispose() {
    this.mall.world.heightAt = undefined
    this.originalLamps.forEach((mat, i) => {
      this.mall.scene.data[this.mall.markers[i].lamp * STRIDE + 12] = mat
    })
    for (const [id, data] of this.props) this.mall.scene.data.set(data, id * STRIDE)
    this.stock.dispose()
    this.motion.dispose()
  }
}
