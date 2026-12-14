// Device animation is a presentation of a committed inventory transaction.
// Entering another demo, closing a panel or restoring a save can finish the
// motion instantly without ever re-running the rule or giving the item twice.
const unit = (t) => Math.min(1, Math.max(0, t))
export const ramp = (time, a, b) => {
  const t = unit((time - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export class DeviceMotion {
  constructor() {
    this.leverStroke = null
    this.latchedFrom = 0
    this.insert = 1
    this.trip = 1
    this.elapsed = 0
    this.panel = null
  }
  start(panel) {
    this.latchedFrom = this.leverStroke?.value ?? 0
    this.leverStroke = null
    this.panel = panel
    this.elapsed = 0
    this.trip = 1
  }
  cancel() {
    this.leverStroke = null
    this.insert = 1
    this.trip = 1
    this.panel = null
    this.elapsed = 0
  }
  advance(dt, focus) {
    if (focus === 'panel') {
      if (this.leverStroke && this.leverStroke.step(dt) === 0) this.leverStroke = null
      this.insert = unit(this.insert + dt / 0.387)
      this.trip = unit(this.trip + dt / 0.492)
    }
    if (!this.panel || this.panel !== focus) return null
    this.elapsed += dt
    if (this.elapsed < (this.panel === 'panel' ? 0.782 : 1.651)) return null
    const result = this.panel
    this.cancel()
    return result
  }
  get fuseOffset() {
    return 1 - ramp(this.insert, 0, 0.903)
  }
  pull(stroke) {
    if (this.panel) return
    this.leverStroke = stroke
    this.trip = 1
  }
  releasePull() {
    this.leverStroke?.release(true)
  }
  lever(power) {
    if (power)
      return this.panel === 'panel'
        ? this.latchedFrom + (1 - this.latchedFrom) * ramp(this.elapsed, 0, 0.209)
        : 1
    const t = this.trip
    // A rejected code releases the latch, followed by a spring rebound.
    return Math.max(
      this.leverStroke?.value ?? 0,
      ramp(t, 0, 0.27) * (1 - ramp(t, 0.31, 0.66)) * 0.86 -
        Math.sin((t - 0.66) * 24) * ramp(t, 0.6, 0.675) * (1 - ramp(t, 0.675, 1)) * 0.115,
    )
  }
  get eject() {
    if (this.panel !== 'radio') return 0
    return ramp(this.elapsed, 0.061, 0.387) * (1 - ramp(this.elapsed, 1.245, 1.633))
  }
  get take() {
    return this.panel === 'radio' ? ramp(this.elapsed, 1.016, 1.5) : 0
  }
}
