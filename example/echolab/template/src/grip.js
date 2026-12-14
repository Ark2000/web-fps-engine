import { SLIDE, DRAWER, drawerFront, doorCenter, doorFace } from './door.js'
import { projectTrack } from 'web-fps-engine'
export const isRail = (id) => id === 'door' || id === 'passage' || id === 'drawer'

const slide = { x: -1, y: 0, z: 0 }
const draw = { x: 1, y: 0, z: 0 }
export function projectedRail(id, camera, contact) {
  if (id === 'drawer') return projectTrack(camera, contact, draw)
  return projectTrack(camera, contact, slide, { axisX: -doorFace(camera.position.z), axisY: 0 })
}

// For unlocked mouse and direct touch, only seize the part under the finger.
// A touch away from actual hardware remains available to turn or walk.
export function pickRail(eye, ray, progress, touch, visible) {
  const front = drawerFront(progress.drawer) + DRAWER.grip
  const d = ray.x < -1e-4 ? (front - eye.x) / ray.x : -1
  if (d > 0 && d <= 2.36) {
    const y = eye.y + ray.y * d,
      z = eye.z + ray.z * d
    if (
      Math.abs(y - 0.764) < (touch ? 0.13 : 0.108) &&
      Math.abs(z - DRAWER.z) < 0.48 &&
      visible({ x: front, y, z })
    )
      return 'drawer'
  }
  const face = doorFace(eye.z)
  if (ray.z * face > -1e-4) return null
  const center = doorCenter(progress.door)
  const at = (offset, range) => {
    const z = SLIDE.depth + face * offset
    const t = (z - eye.z) / ray.z
    if (t < 0 || t > range) return null
    const x = eye.x + ray.x * t
    if (x < SLIDE.minX || x > SLIDE.maxX) return null
    return { x, y: eye.y + ray.y * t, z }
  }
  const wheel = at(0.291, 2.55)
  const u = center + face * SLIDE.wheel
  if (wheel && u > -1.233 && Math.hypot(wheel.x - u, wheel.y - 1.048) < 0.36 && visible(wheel)) return 'door'
  const pull = at(0.23, 2.25)
  if (
    pull &&
    Math.abs(pull.x - center - SLIDE.pull) < 0.105 &&
    Math.abs(pull.y - 1.165) < 0.29 &&
    visible(pull)
  )
    return 'passage'
  if (touch) return null
  const leaf = at(0.14, 2.25)
  if (leaf && Math.abs(leaf.x - center) < 1.56 && leaf.y > 0.39 && leaf.y < 2.14 && visible(leaf))
    return 'passage'
  return null
}
