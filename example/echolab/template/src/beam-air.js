import { If, vec2, vec3, float, uniform, dot, smoothstep, sin } from 'three/tsl'

// Integrate in world metres up to the first surface. The illumination
// follows the lamp's camera-local axis while the haze stays in the room.
// Quadrature bins are closer together near the eye, where falloff is fastest.
export function integrateBeam(center, viewDistance, fx, camera, time, mobile = false) {
  const world = uniform(camera.matrixWorld)
  const light = float(0).toVar()
  If(fx.beam.greaterThan(0.001), () => {
    const ray = vec3(center.mul(vec2(1, -1)).mul(fx.extent), -1)
    const limit = viewDistance.sub(0.18).clamp(0, 12)
    // Keep density structure continuous as the view pans across a wall.
    const wave = vec3(1.55, 2.93, -1.27)
    const start = dot(world[3].xyz, wave).sub(time.mul(0.19))
    const step = dot(world[0].xyz.mul(ray.x).add(world[1].xyz.mul(ray.y)).sub(world[2].xyz), wave)
    let previous = 0
    for (const end of mobile ? [0.25, 1] : [0.064, 0.184, 0.38, 0.65, 1]) {
      const z = limit.mul(0.5 * (previous + end)).add(0.18)
      const v = ray.mul(z).sub(fx.origin)
      const axial = dot(v, fx.axis)
      const a2 = axial.mul(axial)
      const radial = dot(v, v).sub(a2).max(0).div(a2.add(0.076))
      const core = radial.mul(32).add(1).reciprocal()
      const halo = radial.mul(8.2).add(1).reciprocal()
      const profile = core.mul(core).mul(0.61).add(halo.mul(0.39))
      const cone = smoothstep(0.06, 0.57, axial).mul(smoothstep(0.26, 1.55, radial).oneMinus())
      const density = sin(start.add(step.mul(z))).mul(0.097).add(1)
      const energy = profile.mul(cone).mul(density).div(a2.mul(0.173).add(1))
      light.addAssign(energy.mul(end - previous))
      previous = end
    }
    light.mulAssign(fx.beam.mul(limit).mul(0.0088))
  })
  return light
}
