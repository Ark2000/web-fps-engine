import * as T from 'three/webgpu'
import { PlanarReflection } from 'web-fps-engine'
import {
  Fn,
  vec2,
  float,
  uniform,
  cameraPosition,
  positionWorld,
  screenUV,
  texture,
  clamp,
  smoothstep,
  pow,
  uv,
} from 'three/tsl'
import { V, M } from './art.js'

// The framework mirrors both forward and up. Under that convention the
// reflected view has a reversed X axis. Displacement is tied to the floor UV,
// so the finish stays on the tiles as the operator turns.
export function wetFloor(lab, quality) {
  const reflection = new PlanarReflection({
    resolutionScale: quality === 'low' ? 0.235 : 0.378,
    updateEvery: 1,
  })
  const strength = uniform(0.62)
  const m = new T.MeshStandardNodeMaterial()
  m.color.setHex(0xc5cbc7)
  m.map = M.ground.map
  m.roughness = 0.329
  m.metalness = 0.31
  m.bumpMap = M.ground.bumpMap
  m.bumpScale = 0.024
  m.emissiveNode = Fn(() => {
    const coord = uv()
    const tile = texture(m.map, coord).r
    const micro = texture(m.map, coord.mul(vec2(1.31, 2.51))).g
    const f = smoothstep(0.067, 0.187, texture(m.map, coord.mul(0.26)).r.add(tile.mul(0.26)))
    const v = cameraPosition.sub(positionWorld).normalize()
    const facing = pow(float(1).sub(clamp(v.y, 0, 1)), float(2.5))
    const d = vec2(tile.sub(0.138).mul(0.074), micro.sub(0.13).mul(0.167))
    const at = vec2(float(1).sub(screenUV.x), screenUV.y).add(d)
    const r = texture(reflection.texture, clamp(at, 0.002, 0.998)).rgb
    return r.mul(strength).mul(facing.mul(0.78).add(0.172)).mul(f.mul(0.79).add(0.12))
  })()
  lab.static.traverse((o) => {
    if (o.material === M.ground) {
      o.material = m
      reflection.exclude(o)
    }
  })
  let tick = 0
  const prev = new T.Quaternion()
  const last = V()
  return {
    reflection,
    strength,
    render(o, force = false) {
      if (!reflection.enabled) return
      // At rest retain the previous wet-floor pass for a second frame.
      // Camera rotation and traversal always invalidate it immediately.
      const c = o.camera
      const moving = prev.angleTo(c.quaternion) > 0.006 || last.distanceToSquared(c.position) > 0.002
      if (!force && !moving && ++tick % 2 === 0) return
      prev.copy(c.quaternion)
      last.copy(c.position)
      reflection.resize(o.pipeline.renderWidth, o.pipeline.renderHeight)
      reflection.render(o.engine.renderer, lab.scene, o.camera)
    },
  }
}
