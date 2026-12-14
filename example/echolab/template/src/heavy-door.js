import { LinearTravel, clamp, damp } from 'web-fps-engine'
import { SLIDE } from './door.js'

// The handle commands a destination. The leaf has its own velocity in m/s.
export class HeavyDoor extends LinearTravel {
  constructor(position = 0) {
    super({ metres: SLIDE.travel, pixels: 312, loudSpeed: 1.55 }, position)
    this.cooldown = 0
  }
  move(pixels) {
    // Reversing the handle applies the brake immediately, even after a fast flick.
    if (this.held && Number.isFinite(pixels) && pixels * (this.target - this.value) < 0)
      this.target = this.value
    super.move(pixels)
  }
  release(cancel = false, manual = false) {
    if (!this.held) return
    super.release(cancel, manual)
    if (cancel) this.velocity = 0
    if (!cancel && manual) {
      // Drop queued pointer travel. Coast only as far as momentum warrants.
      const stop = this.velocity * Math.abs(this.velocity) / (2 * 5.2)
      this.target = clamp(this.value + stop / this.metres)
    }
  }
  step(dt, lo = 0, hi = 1) {
    this.sound = null
    if (!(dt > 0 && Number.isFinite(dt))) return this.value
    const from = this.value
    const lower = Math.min(lo, from), upper = Math.max(hi, from)
    const goal = clamp(this.target, lower, upper)
    const hit = goal !== this.target
    this.target = goal
    const count = Math.ceil(dt * 240), h = dt / count
    let v = this.velocity
    for (let i = 0; i < count; i++) {
      const distance = (goal - this.value) * this.metres
      const desired = Math.sign(distance) * Math.min(1.55, Math.sqrt(2 * 5.2 * Math.abs(distance)))
      const rate = v * (desired - v) < 0 ? 5.2 : 3.4
      const next = v + clamp(desired - v, -rate * h, rate * h)
      const delta = (v + next) * .5 * h
      v = next
      if (Math.abs(distance) <= Math.abs(delta) && delta * distance >= 0 && Math.abs(v) < .05) {
        this.value = goal
        v = 0
        break
      }
      this.value = clamp(this.value + delta / this.metres, lower, upper)
      if ((this.value === lower && v < 0) || (this.value === upper && v > 0)) {
        v = 0
        break
      }
    }
    this.velocity = v
    if (this.value === goal) this.coasting = false
    this.speed = damp(this.speed, Math.abs(this.value - from) * this.metres / dt, 19, dt)
    this.level = clamp(this.speed / this.loudSpeed)
    this.cooldown -= dt
    const stop = from !== this.value && (this.value === 0 || this.value === 1)
    if (hit && !this.blocked) this.sound = { kind: 'blocked', level: this.level }
    else if (stop) this.sound = { kind: 'stop', level: Math.max(.32, this.level) }
    else if (this.level > .05 && this.cooldown <= 0) {
      this.sound = { kind: 'slide', level: this.level }
      this.cooldown = .34
    }
    this.blocked = hit || (this.held && this.blocked && ((goal === lo && lo > 0) || (goal === hi && hi < 1)))
    return this.value
  }
}
