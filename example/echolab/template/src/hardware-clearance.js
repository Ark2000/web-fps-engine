import { SLIDE, doorFace } from './door.js'

// Projecting hardware is outside the walking solids. Profiles are in each
// assembly's local metres: x, y, front face, radius (or half width, half height).
// Round parts use the closest point on the disc, including its curved edge.
const wheel = [
  [0, 1.048, 0.291 + 0.0258, SLIDE.wheelRadius + 0.0258],
  [0, 1.048, 0.291 + 0.075, 0.073],
  [0, 1.724, 0.204, 0.247],
]
const bow = [[0, 1.048, 0.291 + 0.155 + 1.2 * (0.047 + 0.026 + 0.008), 0.041]]
const pull = [
  [SLIDE.pull, 1.165, 0.253, 0.032, 0.213],
  [1.411, 1.328, 0.133, 0.033, 1.265],
  [-1.411, 1.328, 0.133, 0.033, 1.265],
]
const rail = { x: SLIDE.center, y: 0, z: SLIDE.depth }
const post = [[1.576, 1.346, 0.177 + 0.174, 0.069, 1.355]]
const gasket = [[-1.491, 1.34, 0.061 + 0.535, 0.023, 1.338]]
const toggle = [
  [0, 1.892, 0.052, 0.038, 1.675],
  [0, 1.698, 0.075, 0.148, 0.066],
  [0, 1.377, 0.111, 0.113, 0.184],
  [0, 1.456, 0.137, 0.032],
  [0, 1.319, 0.203, 0.037, 0.075],
]
const consoleFace = [
  [0, 0, 0.293, 0.792, 0.48],
  [-0.488, 0, 0.42, 0.16, 0.16],
  [0.038, -0.014, 0.351, 0.237, 0.142],
  [0.038, -0.268, 0.339, 0.256, 0.074],
  [0.23, 0.3, 0.356, 0.166, 0.072],
  [0.512, -0.247, 0.452, 0.105, 0.11],
  [0.751, 0, 0.328, 0.024, 0.112],
]

// Return the eye's correction along the surface normal, or the maximum
// travel of a camera-relative housing. Both use the same local profiles.
// Supplying the key before insertion reserves room for its bow on the E frame.
export function hardwareClearance(eye, live, travel, radius = 0, key = live.key?.visible) {
  let limit = Infinity,
    push = -Infinity
  const face = doorFace(eye.z)
  function project(origin, offset, parts, edge = Infinity) {
    const dx = eye.x - origin.x - offset
    const dy = eye.y - (origin.y ?? 0)
    const depth = face * (eye.z - (origin.z ?? SLIDE.depth))
    if (depth < 0 || depth > 2 || Math.abs(dx) > 2.4) return
    for (const [x, y, front, w, h] of parts) {
      let a = dx - x,
        b = dy - y
      if (h === undefined) {
        const t = 1 - w / Math.hypot(a, b)
        if (t > 0) {
          a *= t
          b *= t
        } else a = b = 0
      } else {
        a -= Math.max(-w, Math.min(w, a))
        b -= Math.max(-h, Math.min(h, b))
      }
      const z = depth - front
      if (!travel) {
        // A rounded shoulder with a tangent continuation limits the speed
        // of a lateral crossing. Leave the open passage clear beside posts.
        const d = Math.hypot(a, b)
        const relief = d < 0.12 ? 3.5 * d * d : 0.84 * (d - 0.06)
        const correction = 0.14 - z - relief
        const t = Math.min(1, Math.max(0, (edge - Math.abs(a)) / 0.05))
        push = Math.max(push, correction * t * t * (3 - 2 * t))
      } else {
        // The tangent plane through the nearest point separates the entire
        // scaled housing, including its far rim, from this convex projection.
        const c = face * Math.max(0, z)
        const gap = Math.hypot(a, b, c)
        const approach = radius * gap - a * travel.x - b * travel.y - c * travel.z
        if (approach > 0) limit = Math.min(limit, (gap * (gap - Math.min(0.012, 0.2 * gap))) / approach)
      }
    }
  }
  if (live.door) {
    const p = live.door.position
    const axle = face * SLIDE.wheel
    project(p, axle, wheel)
    if (face > 0 && key) project(p, axle, bow)
    project(p, 0, pull, 0.325)
    if (travel) project(rail, 0, gasket)
    if (face > 0) project(rail, 0, post, 0.19)
  }
  if (face > 0) {
    if (live.switch) project(live.switch.parent.position, 0, toggle)
    if (live.panel) project(live.panel.position, 0, consoleFace, 0.215)
  }
  if (travel) return limit
  if (push <= 0) return 0
  const t = Math.min(1, push / 0.026)
  return face * push * t * (2 - t)
}

// A fast sliding leaf can uncover the entire key in two frames. Yield to
// approaching metal immediately, then ease back relative to the walking rig.
// Camera blends already include part of the retreat, so store the resulting
// offset from the feet, not an additive correction to the previous image.
export function clearEye(eye, live, key, feetZ, previous, dt) {
  const push = hardwareClearance(eye, live, null, 0, key)
  const raw = eye.z - feetZ
  let offset = raw + push
  if (previous != null) {
    const face = doorFace(eye.z)
    const gap = (previous - offset) * face
    if (gap > 0) {
      const release = Math.min(2.04 * dt, (gap + 0.009) * (1 - Math.exp(-dt * 17)))
      if (gap > release) offset = previous - face * release
    }
  }
  if (offset === raw) return null
  eye.z = feetZ + offset
  return offset
}
