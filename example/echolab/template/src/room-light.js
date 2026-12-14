import { Color } from 'three/webgpu'
import { float, max, min, positionWorld, renderGroup, select, smoothstep, uniform } from 'three/tsl'
import { SLIDE } from './door.js'

// Use the same inner jambs and front/back faces as the visible frame.
// Rays must clear *both* edges of its 338 mm reveal, even at grazing angles.
export const archiveFrame = {
  z: 4.85,
  halfDepth: 0.169,
  post: 1.252,
  postWidth: 0.127,
  lintel: 2.574,
  lintelHeight: 0.13,
}
export const aperture = {
  left: -archiveFrame.post + archiveFrame.postWidth / 2,
  right: archiveFrame.post - archiveFrame.postWidth / 2,
  top: archiveFrame.lintel - archiveFrame.lintelHeight / 2,
  front: archiveFrame.z - archiveFrame.halfDepth,
  back: archiveFrame.z + archiveFrame.halfDepth,
}

// Build the shadow of the openings in world space. Modulate the incident
// light before both BRDF terms, including in the reflected camera and on
// moving items. Static emitters need no per-frame depth cube for the wall.
export function blockPartitions(lab) {
  const edge = uniform(0)
    .setGroup(renderGroup)
    .onRenderUpdate(() => lab.live.door.position.x + SLIDE.halfWidth)
  const gates = [
    { ...aperture },
    { front: SLIDE.depth - 0.09, back: -5.285, left: max(edge, -1.303), right: 1.7, top: 2.595, glass: true },
    { front: -10.595, back: -10.51, left: -1.29, right: 1.29, top: 2.6 },
  ]
  for (const light of [...lab.bulbs, lab.duty, lab.red, lab.hall, lab.beacon]) {
    const { x, y, z } = light.position
    let weight
    for (const gate of gates) {
      if (z + light.distance < gate.front || z - light.distance > gate.back) continue
      const sign = z > (gate.front + gate.back) / 2 ? -1 : 1
      const dz = positionWorld.z.sub(z).mul(sign)
      const at = (plane) => {
        const distance = (plane - z) * sign
        const t = float(distance).div(max(dz, 0.0001))
        const u = positionWorld.x.sub(x).mul(t).add(x)
        const v = positionWorld.y.sub(y).mul(t).add(y)
        let clearance = min(min(u.sub(gate.left), float(gate.right).sub(u)), float(gate.top).sub(v))
        if (gate.glass) {
          // The adjacent listening booth has a real window in the north wall.
          const window = min(float(1.5515).sub(u.add(4.884).abs()), float(0.84).sub(v.sub(1.904).abs()))
          clearance = max(clearance, window)
        }
        return select(dz.lessThan(distance), float(1), smoothstep(0, 0.041, clearance))
      }
      const visible = min(at(gate.front), at(gate.back))
      weight = weight ? weight.mul(visible) : visible
    }
    if (!weight) continue
    const radiance = new Color()
    light.colorNode = uniform(radiance)
      .setGroup(renderGroup)
      .onRenderUpdate(() => radiance.copy(light.color).multiplyScalar(light.intensity))
      .mul(weight)
  }
}
