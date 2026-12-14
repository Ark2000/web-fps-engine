# First-person lighting

Use `ViewLightMount` to place world lights independently of animated equipment. Both `web-fps-engine` and `web-fps-engine/lighting` export the mount, `FlashlightRig`, `createReflectorCookie` and their option types. Import `SpatialWorld` and collision masks from the package root. Supply the same world units to the camera, light ranges and collision boxes. The examples use metres and seconds.

## Share the mount across a torch, lantern and lighter

Create the mount once. This example assumes a scene with an identity transform at its root and a world with a floor at Y = 0. Use the camera that presents the frame, including any close-up or camera transition.

```js
import { PointLight } from 'three/webgpu'
import { FlashlightRig, ViewLightMount } from 'web-fps-engine/lighting'

const mount = new ViewLightMount({
  offset: { x: -0.085, y: -0.075, z: -0.035 },
  retractAt: 0.43,
  extendAt: 1.15,
  floorY: 0,
})
const torch = new FlashlightRig({
  camera, intensity: 8, distance: 16,
  angle: 54, penumbra: 0.36, maxLagAngle: 0.054,
  reflector: { minimumThrow: 0.275, halfDistance: 5.18 },
  castShadow: true, shadowNear: 0.008,
  shadowBias: -0.000016, shadowNormalBias: 0.006,
}).addTo(scene)
const flame = new PointLight(0xffac56, 0, 5.3, 0.35)
flame.castShadow = true
flame.shadow.camera.near = 0.009
flame.shadow.camera.updateProjectionMatrix()
scene.add(flame)

function updateLighting(dt, elapsed, moving, mode, surfaceDepth) {
  mount.update(dt, camera, world, surfaceDepth)
  torch.setOn(mode === 'torch')
  torch.update(dt, elapsed, moving, mount.origin, mount.distance)
  flame.position.copy(mount.origin)
  flame.distance = mode === 'lantern' ? 5.3 : 2.65
  flame.intensity = mode === 'lantern' ? 5.6 : mode === 'lighter' ? 2.8 : 0
}
```

The values above are starting points. The torch has a directional beam, the lantern fills nearby space with warm light, and the lighter uses the same point light over a shorter range. Choose radiance for the materials and exposure in your scene. For switches, interpolate the lamp intensities and the point light range across a short interval. Keep the mount running while the model is lowered or out of frame. Fade to zero when hiding or turning off the lights. A night-vision effect can use its own display pass with the lamps off.

Update moving colliders and the camera before calling `updateLighting`, then render the scene. After a cut or teleport call both `mount.reset()` and `torch.resetAim()` before the next update. At teardown call `torch.dispose()`, `flame.removeFromParent()` and `flame.dispose()`.

## Geometry and occlusion

The mount casts one centre ray through the collision world and queries nearby boxes, including yaw-rotated boxes. It limits the offset to free space around the eye. This also protects a peripheral lamp when its centre ray misses a frame or a closing door. The mount retracts to the eye for close obstructions and damps its return to the open position. If its 64-entry neighbour buffer fills, it conservatively stays at the eye.

| Input | Default | Meaning |
| --- | --- | --- |
| `offset` | `(-0.085, -0.072, -0.04)` | Finite camera-local coordinates. Z must be zero or negative. |
| `retractAt` | 0.36 | Nonnegative clearance for full retraction. |
| `extendAt` | 1 | Clearance for full extension. Must exceed `retractAt`. |
| `response` | 16 | Positive recovery rate per second. |
| `range` | 8 | Positive upper bound for the aim distance. |
| `mask` | `MASK_SOLID` | Include the boxes that can obstruct the source. |
| `floorY` | omitted | Optional finite horizontal floor height. |

`mount.update(dt, camera, world, surfaceDepth?)` returns the same mount. The optional nonnegative `surfaceDepth` shortens the centre ray when a visual surface extends past the walk collider. Measure it from the eye along the camera direction. For significant trim, handles and dynamic panels, include matching collision proxies. Give a protruding surface enough clearance to keep the eye outside the geometry. The query sees active boxes matching the mask and the optional floor. It does not traverse render meshes.

The reusable world-space vectors `origin` and `direction` hold the chosen source and the centre-ray direction. `distance` is the centre-ray depth capped at `range`. `near` is the amount of retraction from 0 to 1. Copy vectors to store a previous sample. The actual shadows come from the rendering backend. Enable renderer shadow maps, mark occluders as shadow casters and mark surfaces as receivers. If shadow updates are manual, invalidate them when the source, any relevant occluder or the light range changes.

## Beam profile and compatibility

The default flashlight retains its existing behaviour, including inverse-square decay, unlimited aim lag, optional `cookie: true` and the original `createFlashlightCookie()` texture. To enable a finite reflector, pass `reflector: {}`. This takes precedence over the legacy cookie, changes the default decay to zero, and applies a distance curve in the projected colour. Explicit `decay` still takes effect.

* `minimumThrow` defaults to 0.48. A finite value of zero or greater controls close-range expansion. A receiver at axial distance `z` samples the lens using an effective distance of `sqrt(z² + minimumThrow²)`. The actual source and shadow camera stay in free space. The spotlight angle and penumbra still bound the beam. Widen the angle if it clips the desired spill.
* `halfDistance` defaults to 4.6 and must be finite and positive. The distance factor is `1 / (1 + (distance / halfDistance)²)` before the range cutoff. Near-field angular response softens the head-on peak.
* `maxLagAngle` optionally limits tracking error in radians from zero through π. The limit applies before hand sway and convergence. Set it to zero with `sway: 0` for immediate tracking.
* `shadowNear` covers both the projection and the shadow map. Use a value smaller than the nearest illuminated surface and below the light range. A very small value reduces far-depth precision. Test shadow bias at both limits.

`createReflectorCookie()` returns a new deterministic 256 × 256 sRGB lens texture with a hotspot, a surrounding corona and soft spill. Dispose it when using it independently. The rig owns and disposes any texture it creates. The projected colour uses Three.js TSL in the WebGPU renderer and its WebGL2 fallback. Use shadows for the shared projection on both paths.

## Keep the equipment visually connected

Use the visible lens and wick anchors for the model's glow and local housing light. Restrict those local lights to the equipment materials. Check the resulting scene with the model hidden, lowered and scaled down near a wall. The room lighting should remain stable for an unchanged camera.

For a custom TSL point-light colour, update dynamic radiance in the render uniform group. This avoids retaining the first object-specific intensity on static geometry.

```js
import { Color } from 'three/webgpu'
import { uniform, renderGroup } from 'three/tsl'

const tint = new Color()
const radiance = uniform(tint)
  .setGroup(renderGroup)
  .onRenderUpdate(() => tint.copy(flame.color).multiplyScalar(flame.intensity))
flame.colorNode = radiance
```

Keep any atmospheric scattering tied to the actual light axis and integrate only as far as the first visible surface. Compare a matte wall, a grazing metal edge, and both sides of an open and closed door at fixed exposure. Test changing equipment after a dark scene has already rendered on both GPU paths.
