import { MASK_SOLID } from 'web-fps-engine'
import { Vector3 } from 'three/webgpu'
import { SLIDE, doorFace } from './door.js'
import { hardwareClearance } from './hardware-clearance.js'

const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
// Distances in metres from the optical centre to the bottom edge at
// each tool's origin. The hidden end crosses that edge at every FOV.
// Leave lateral room for the open lid on narrow portrait screens.
const frame = {
  torch: { half: 0.217, overlap: 0.009, side: 0.59, width: 0.064, radius: 0.176 },
  lighter: { half: 0.191, overlap: 0.027, side: 0.55, width: 0.085, radius: 0.104 },
  lantern: { half: 0.318, overlap: 0.118, side: 0.51, width: 0.115, radius: 0.173 },
}
// The bottom plane in camera space is y - z * tan = 0. The barrel
// converges toward the crosshair, so lowering it also raises its far rim.
// Project the 162 mm reflector and its 45 mm radius onto that plane.
// Two evaluations account for the increased tilt at the end of the stroke.
export const STOW = 0.92
function barrelDrop(pos, tan, space) {
  const ahead = Math.max(0.125, space.beam) / space.scale + pos.z
  let drop = 0.055 + 0.17 * tan
  for (let i = 0; i < 2; i++) {
    const up = drop - pos.y
    const axial = ahead > 0 ? (up + tan * ahead) / Math.hypot(pos.x, up, ahead) : tan
    const radial = Math.sqrt(Math.max(0, 1 + tan * tan - axial * axial))
    drop = pos.y - tan * pos.z + 0.162 * axial + 0.045 * radial + 0.006
  }
  return drop / STOW
}

// Keep WFE's grip inertia and rotation. Map its spring travel to the
// visible portion of each housing, including the torch's forward lens.
function frameOrigin(pos, id, camera, near, low, space) {
  const { half, overlap, side, width } = frame[id]
  const tan = Math.tan((camera.fov * Math.PI) / 360)
  const narrow = clamp((0.98 - camera.aspect) / 0.55)
  const compact = id === 'lantern' ? 0.115 : 0.077
  const span = half * clamp((tan / 0.59) ** 0.29, 0.87, 1.24) * (1 + compact * narrow)
  const horizontal = span * camera.aspect
  const depth = span / tan
  const x = Math.min(horizontal * side, span * 1.25, Math.max(0.15 * horizontal, horizontal - width))
  const rise = id === 'lantern' ? narrow * 0.015 : 0
  pos.x = Math.max(-horizontal + width * 0.91, pos.x * (0.54 - 0.33 * narrow) - x * (1 - 0.1 * near))
  pos.y =
    Math.min((pos.y + low * 0.38) * 0.71, 0.006) -
    span +
    overlap +
    rise -
    near * (id === 'torch' ? 0.013 : 0.003)
  pos.z -= depth + low * 0.05
  if (low > 0) {
    const drop =
      id === 'torch'
        ? barrelDrop(pos, tan, space)
        : id === 'lantern'
          ? 0.276 + 0.062 * tan + rise
          : 0.139 + 0.017 * tan
    pos.y -= low * drop
  }
}
export function frameTool(pivot, id, camera, near, swing, low = 0, space) {
  frameOrigin(pivot.position, id, camera, near, low, space)
  if (id !== 'torch') {
    const rot = pivot.rotation
    rot.x = rot.x * 0.45 + (id === 'lantern' ? 0.08 : 0.04)
    rot.y = rot.y * 0.55 + (id === 'lantern' ? 0.24 : 0.18)
    rot.z = rot.z * 0.42 + (id === 'lantern' ? swing - 0.037 : -0.067)
  }
}
// How far can the entire projected lamp move along one axis before
// it touches a wall? The world-space radius scales with the same factor
// as the centre. A ray grazing a corner can miss the outer reflector.
function axisLimit(delta, half, motion, radius) {
  const gap = Math.abs(delta) - half
  if (gap <= 0) return 0
  const approach = radius - Math.sign(delta) * motion
  return approach <= 0 ? Infinity : (gap - Math.min(gap * 0.25, 0.026)) / approach
}

// Project the housing, its outer rim and the beam into the
// same collision world used for walking. Distances below are measured down
// the view axis, so a grazing hit cannot move the light through the wall.
export class CarryClearance {
  constructor() {
    this.direction = new Vector3()
    this.rays = [new Vector3(0, 0, -1), new Vector3(-0.315, -0.233, -1), new Vector3(-0.66, -0.488, -1)]
    for (const v of this.rays) v.normalize()
    this.hit = {}
    this.neighbors = new Int32Array(64)
    this.reset()
  }
  reset() {
    this.scale = 1
    this.near = 0
    this.beam = 6.5
  }
  update(dt, lab) {
    const cam = lab.camera
    // The bearing of the lamp changes in portrait. Probe the cone
    // from the eye to the housing and beyond the upper rim of the emitter.
    const tangent = Math.tan((cam.fov * Math.PI) / 360)
    const left = Math.min(0.88, 0.84 * tangent * cam.aspect)
    this.rays[1].set(-left * 0.55, -tangent * 0.41, -1).normalize()
    this.rays[2].set(-left, -tangent * 0.9, -1).normalize()
    let room = 6.5,
      beam = 6.5
    const hit = this.hit
    const panel = (this.switchTarget ??= lab.targets.find((target) => target.id === 'lights'))
    for (const ray of this.rays) {
      const dir = this.direction.copy(ray).applyQuaternion(cam.quaternion)
      const max = ray === this.rays[0] ? 6.5 : 1.16
      const obstacle = lab.world.raycast(cam.position, dir, max, MASK_SOLID, hit)
      let d = obstacle ? hit.t : Infinity
      // The projecting wheel and the lock are deliberately outside the
      // walking collider. Account for that hardware when raising the lamp.
      if (obstacle && hit.colliderId === lab.doorBody) {
        const dx = hit.x - lab.live.door.position.x - doorFace(cam.position.z) * SLIDE.wheel
        if (dx * dx + (hit.y - 1.048) ** 2 < 0.145) d -= 0.221 / Math.max(0.6, Math.abs(dir.z))
      }
      // The floor has no walking collider. The switch projects out from
      // its wall, so use the actual interaction anchor as the front plane.
      if (dir.y < -0.001) d = Math.min(d, -cam.position.y / dir.y)
      if (panel && dir.z < -0.1) {
        const reach = (panel.z + 0.036 - cam.position.z) / dir.z
        if (
          reach > 0 &&
          reach < d &&
          Math.abs(cam.position.x + reach * dir.x - panel.x) < panel.r &&
          Math.abs(cam.position.y + reach * dir.y - panel.y) < panel.r + 0.055
        )
          d = reach
      }
      if (d > max) continue
      const depth = -ray.z * Math.max(0.072, d)
      if (ray === this.rays[0]) beam = depth
      room = Math.min(room, depth)
    }
    // Leave room for the near plane on wide lenses, where the same
    // screen-space silhouette sits closer to the camera.
    const minimum = Math.max(0.117, tangent * 0.17)
    const scale = clamp((room - 0.029) / 0.97, minimum, 1)
    // Retreat as soon as geometry intrudes. Unfold more slowly once clear.
    this.scale = Math.min(scale, this.scale + (1 - this.scale) * (1 - Math.exp(-dt * 6.24)))
    this.near += (clamp(1 - room / 1.04) - this.near) * (1 - Math.exp(-dt * 12))
    this.beam = beam
  }
  fit({ camera, world, live }, position, id) {
    const radius = frame[id].radius
    const eye = camera.position
    const v = this.direction.copy(position).applyQuaternion(camera.quaternion)
    let scale = Math.min(
      this.scale,
      axisLimit(eye.y, 0, v.y, radius),
      hardwareClearance(eye, live, v, radius),
    )
    const count = world.query(eye.x, eye.z, (v.length() + radius) * scale + 0.03, MASK_SOLID, this.neighbors)
    for (let i = 0; i < count; i++) {
      const c = world.colliders[this.neighbors[i]]
      const x = eye.x - c.x
      const z = eye.z - c.z
      // Test in the obstacle's local frame. Remaining separated on any
      // one axis keeps the whole eye-to-model cone out of that box.
      const limit = Math.max(
        axisLimit(x * c.cos - z * c.sin, c.hw, v.x * c.cos - v.z * c.sin, radius),
        axisLimit(eye.y - c.y, c.hh, v.y, radius),
        axisLimit(z * c.cos + x * c.sin, c.hd, v.z * c.cos + v.x * c.sin, radius),
      )
      if (limit > 0) scale = Math.min(scale, limit)
    }
    this.scale = scale
  }
}

// Only the visual weights lag a selection. The kit owns all costs, battery
// and on/off decisions. Reversals start at the exact current light mixture.
export class LampMix {
  constructor() {
    this.level = new Vector3()
    this.start = new Vector3()
    this.end = new Vector3()
    this.reset()
  }
  reset() {
    this.mode = null
    this.level.set(0, 0, 0)
    this.phase = 1
  }
  update(dt, mode) {
    if (this.mode !== mode) {
      this.start.copy(this.level)
      this.end.set(+(mode === 'torch'), +(mode === 'lantern'), +(mode === 'lighter'))
      this.duration = this.end.lengthSq() === 0 ? 0.112 : this.level.lengthSq() ? 0.284 : 0.18
      this.phase = this.mode === null ? 1 : 0
      this.mode = mode
    }
    this.phase = Math.min(1, this.phase + dt / this.duration)
    const f = this.phase
    return this.level.lerpVectors(this.start, this.end, f * f * (3 - 2 * f))
  }
}
