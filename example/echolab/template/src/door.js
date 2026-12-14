// Door travel and contact anchors are in world metres. The positive side is
// the lab. A single transform drives both faces, collision and the glove.
export const SLIDE = {
  center: 0.2,
  depth: -5.4,
  travel: 2.786,
  wheel: -0.633,
  wheelRadius: 0.267,
  pull: 1.432,
  minX: -1.295,
  maxX: 1.673,
  halfWidth: 1.564,
  guard: 0.313,
}
export const doorCenter = (value) => SLIDE.center - value * SLIDE.travel
export const doorLimit = (x) =>
  Math.max(0, Math.min(1, (SLIDE.center + SLIDE.halfWidth + SLIDE.guard - x) / SLIDE.travel))
export const doorFace = (z) => (z > SLIDE.depth ? 1 : -1)
export function doorContact(out, opening, face, grip, angle = -0.468) {
  const center = doorCenter(opening)
  const rimX = center + face * (SLIDE.wheel + Math.cos(angle) * SLIDE.wheelRadius)
  const rimY = 1.048 + Math.sin(angle) * SLIDE.wheelRadius
  const pullX = center + SLIDE.pull
  out.x = Math.max(SLIDE.minX + 0.036, Math.min(SLIDE.maxX - 0.043, rimX + (pullX - rimX) * grip))
  out.y = rimY + (1.165 - rimY) * grip
  out.z = SLIDE.depth + face * (0.304 - 0.078 * grip)
  return out
}

// A short release lets the hand transfer from the rim to the recessed pull
// as the wheel slides under the jamb. This is tied to elapsed time so the
// fingers will settle even when the player stops dragging during the transfer.
export class DoorGrip {
  constructor(face, opening, spindle, point) {
    this.face = face
    this.last = opening
    const local = point ? point.x - doorCenter(opening) : SLIDE.pull
    if (!spindle && local < SLIDE.pull - 0.2) {
      // A re-grab on steel uses a flat palm at the actual contact rather
      // than teleporting the hand sideways to a distant recessed pull.
      this.surface = { x: Math.max(-1.42, local), y: Math.max(0.62, Math.min(1.78, point.y)) }
    }
    this.transfer = this.surface || (spindle && (face === 1 ? opening < 0.253 : opening < 0.546)) ? 0 : 1
    this.toPull = this.transfer > 0
    this.release = 0
  }
  advance(dt, opening, out) {
    const center = doorCenter(opening)
    const surface = this.surface
    const threshold = this.face === 1 ? 0.187 : 0.385
    const nearJamb = surface ? center + surface.x < SLIDE.minX + 0.48 : opening > threshold
    // Reverse only after useful travel in the opposite direction. A few
    // pixels of tremor by the jamb must not make the fingers chatter.
    if (nearJamb && opening >= this.last) this.toPull = true
    if (opening < this.last && opening < threshold - 0.096) this.toPull = false
    this.last = opening
    this.transfer = Math.min(1, Math.max(0, this.transfer + (this.toPull ? dt : -dt) / 0.263))
    const t = this.transfer
    this.release = Math.sin(t * Math.PI)
    const blend = t * t * (3 - 2 * t)
    if (!surface) return doorContact(out, opening, this.face, blend)
    out.x = Math.min(
      SLIDE.maxX - 0.043,
      Math.max(SLIDE.minX + 0.036, center + surface.x + (SLIDE.pull - surface.x) * blend),
    )
    out.y = surface.y + (1.165 - surface.y) * blend
    out.z = SLIDE.depth + this.face * (0.146 + 0.08 * blend)
    return out
  }
}

export const DRAWER = {
  x: -5.419,
  z: 0.556,
  travel: 0.528,
  halfWidth: 0.57,
  lip: 0.048,
  grip: 0.105,
  guard: 0.275,
}
export const drawerFront = (value) => DRAWER.x + DRAWER.travel * value
export function drawerLimit(x, z) {
  const d = Math.max(0, Math.abs(z - DRAWER.z) - DRAWER.halfWidth)
  if (d >= DRAWER.guard) return 1
  const edge = x - Math.sqrt(DRAWER.guard ** 2 - d ** 2)
  return Math.max(0, Math.min(1, (edge - DRAWER.x - DRAWER.lip) / DRAWER.travel))
}
