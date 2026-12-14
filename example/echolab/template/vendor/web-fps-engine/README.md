# web-fps-engine

**WebGPU-first** (`three/webgpu` + `three/tsl`, with automatic WebGL2 fallback) first-person puzzle & exploration game engine built for single-file offline HTML delivery and AI-assisted game authoring — featuring its own **Analog-Tactile WebGPU** visual, physical, and acoustic identity.

## Highlights (`v0.3.0`)

- **WebGPU + TSL Native Rendering (`RenderPipeline`)**: built on `THREE.WebGPURenderer` & `THREE.RenderPipeline` with **`FastBloomNode`** (quarter-res Dual-Kawase TSL bloom cutting 12 passes down to 3–6 passes), half-resolution `GTAO`, `FXAA`, WFE's signature `wfeOpticalGrade`, **`PlanarReflection` + `planarReflectionNode`** (WebGPU-safe glossy marble floor reflections), **`LiveMonitor` + `PoseHistory` + `createMonitorMaterial`** (staggered CCTV & live cinema feeds), quantized `DynamicResolution`, WebGPU-native billboarded `ParticlePool`, and unified `ContextGuard`.
- **Declarative Scene, Spatial Distortion & Signal Graph (`web-fps-engine/scene`)**: `SceneBuilder`, `EntityBus`, plus **`SeamlessLoopSystem`** (non-Euclidean infinite corridors/loops), **`Escalator`** (instanced animated stepped conveyor), and **`ObservationWatcher`** (frustum + LOS unwatched-shift detector for mannequins & storefronts).
- **Lighting & Atmosphere (`web-fps-engine/lighting`)**: `LightStyle` rhythmic modulation patterns, `LightRig` (distance-sorted active light budget with linked emissive sync), `FlashlightRig`, and `Atmosphere` + pure-TSL `createSkyDome()`.
- **Grounded First-Person Motion & Cinematics (`web-fps-engine/motion`)**: `BodyCamera`, `CameraRig`, `ViewModel`, and `SequencePlayer`.
- **[Canvas system UI](./docs/SYSTEM-UI.md)** (`web-fps-engine/ui`) draws game menus, settings and HUDs with one 2D canvas, shared input handling and no Three.js runtime dependency.
- **Items, Physics Carry & Interaction (`web-fps-engine/items`)**: `Inventory`, `CarryController`, and `InteractionSystem`. See [physical interaction](./docs/PHYSICAL-INTERACTION.md) for projected rails, dial and lever gestures, and grip input.
- **Built-in Procedural Resource Libraries (`web-fps-engine/library`)** — zero external asset files required:
  - **18 TSL PBR Materials (`createMaterialLibrary`)**: 12 industrial/architectural materials + 6 commercial mall materials (`polished_marble`, `terrazzo_floor`, `shutter_metal`, `mall_wood`, `cinema_carpet`, `parking_concrete`) — all sharing WFE's world-space micro-grain & floor-edge weathering (`applyWfeSignature`).
  - **26 Procedural Analog-Mechanical & Mall SFX Presets (`SoundLibrary` / `generateSfxSamples`)**: footsteps, magnetic-relay UI, doors, arcs, loops + `pa_chime`, `mall_muzak`, `escalator_hum`, `hvac_drone`, `shutter_slam`, `ride_melody`.
  - **Modular Interactive Prefabs (`PrefabKit`)**: doors, light fixtures, switches, and 10 props auto-wired to colliders, materials, audio, and `EntityBus`.
- **Streamed Offline Single-File Pipeline & Silent QA CLI (`wfe`)**: `wfe build`, `wfe pack`, `wfe qa <bench|compare|offline|contextloss>`.

## Installation from Game Repositories

```json
{
  "dependencies": {
    "three": "0.187.0",
    "web-fps-engine": "github:Ark2000/web-fps-engine#v0.2.0"
  }
}
```

## Body camera preset

The local body-camera development branch adds an opt-in controller for a slow first-person inspection walk. Install this checkout as a file dependency, or use the vendored checkout in Echo Lab. The example release pin above predates these exports.

```ts
import { BodyCamera, BODY_CAMERA, CameraRig, FirstPersonController, bodyCameraInput } from 'web-fps-engine'
import type { Input, SpatialWorld } from 'web-fps-engine'
import type { PerspectiveCamera } from 'three/webgpu'

export function explorer(world: SpatialWorld, camera: PerspectiveCamera, input: Input) {
  const player = new FirstPersonController(world, BODY_CAMERA)
  const rig = new CameraRig(camera)
  const view = new BodyCamera(player, rig)
  const stick = { x: 0, y: 0 }
  const look = { dx: 0, dy: 0 }
  const pan = { dx: 0, dy: 0 }
  let rates = bodyCameraInput(innerWidth, innerHeight)

  function resize(w: number, h: number) {
    rates = bodyCameraInput(w, h)
    input.touch?.setStick(rates.radius, rates.deadzone)
    player.tune.fov = player.tune.sprintFov = rates.fov
    player.tune.zoomFov = rates.fov * 0.67
  }
  resize(innerWidth, innerHeight)

  function tick(dt: number) {
    input.update(dt)
    input.move(stick)
    input.lookRadians(look, rates, 1, undefined, pan)
    view.update(dt, {
      forward: stick.y, right: stick.x, lookDx: look.dx, lookDy: look.dy,
      sprint: input.down('sprint'), crouch: input.down('crouch'), zoom: input.down('zoom'),
    }, { pan })
    input.endFrame()
  }
  return { tick, resize, player, view, rig }
}
```

Set up movement and action bindings on `Input` before calling `explorer`. Pass seconds to `tick`. The preset updates the controller and rig once. Do not also advance them from another system. For seamless portals call `view.advance(dt, move, { stress, holdBreath })`, shift the feet, then call `view.pose(dt)`. Apply scripted shots after this step and calculate interactions from the final camera matrix. Keep `rig.onFootstep` as the single source of ground contacts for audio. `rig.tune.motionScale = 0` suppresses additive movement while preserving aim, height changes and footfalls.

On focus loss, release the input and call `view.stop()`. After a teleport, restore the player pose, call `view.reset()` and `view.pose(0)`, then reset the arms and lamp with `ViewModel.reset()` and `FlashlightRig.resetAim()`. The optional fourth and fifth arguments to `FlashlightRig.update` take a world-space emitter and convergence distance. Custom grades can call `ctx.sampleAt(uv)` to apply the same lens coordinates to HDR colour, depth, bloom and ambient occlusion.

Run `npm ci`, `npm run typecheck` and `npm test`. The motion tests cover seven frame rates, contact and recovery, moving geometry, teleports, comfort settings and cinematic transitions.
