# web-fps-engine

An agent-native, cross-platform engine for immersive first-person exploration and puzzle games. Native runtime performance defines the reference. The web runtime provides portable, single-file delivery.

## AFTER CLOSING · Mall Benchmark v1.0

[Play, automate and measure the continuous mall](example/mall/README.md) from the source checkout. The new `web-fps-engine/runtime` entry takes a GPU device and an output surface. One scene compiler feeds native Dawn (D3D12, Vulkan or Metal) and browser WebGPU. Both hosts use the same WGSL shaders, game logic, spatial queries, Rapier simulation and replay clock.

```sh
npm ci
npm run mall:install
npm run mall -- play --profile nativeStandard
npm run mall -- build
npm run mall -- agent example/mall/tests/escape.jsonl --profile nativeStandard
npm run mall -- bench --profile nativeReference --repeat 3
npm run mall -- report
```

The existing Three.js and TSL browser API and its WebGL2 fallback remain available to existing games. The mall uses the direct GPU runtime and requires WebGPU in the browser.

## Highlights (`v0.3.0`)

- **WebGPU + TSL Native Rendering (`RenderPipeline`)**: built on `THREE.WebGPURenderer` & `THREE.RenderPipeline` with **`FastBloomNode`** (quarter-res Dual-Kawase TSL bloom cutting 12 passes down to 3–6 passes), half-resolution `GTAO`, `FXAA`, WFE's signature `wfeOpticalGrade`, **`PlanarReflection` + `planarReflectionNode`** (WebGPU-safe glossy marble floor reflections), **`LiveMonitor` + `PoseHistory` + `createMonitorMaterial`** (staggered CCTV & live cinema feeds), quantized `DynamicResolution`, WebGPU-native billboarded `ParticlePool`, and unified `ContextGuard`.
- **Declarative Scene, Spatial Distortion & Signal Graph (`web-fps-engine/scene`)**: `SceneBuilder`, `EntityBus`, plus **`SeamlessLoopSystem`** (non-Euclidean infinite corridors/loops), **`Escalator`** (instanced animated stepped conveyor), and **`ObservationWatcher`** (frustum + LOS unwatched-shift detector for mannequins & storefronts).
- **Lighting & Atmosphere (`web-fps-engine/lighting`)**: `LightStyle` rhythmic modulation patterns, `LightRig` (distance-sorted active light budget with linked emissive sync), `FlashlightRig`, and `Atmosphere` + pure-TSL `createSkyDome()`.
- **Grounded First-Person Motion & Cinematics (`web-fps-engine/motion`)**: `CameraRig`, `ViewModel`, and `SequencePlayer`.
- **Items, Physics Carry & Interaction (`web-fps-engine/items`)**: `Inventory`, `CarryController`, and `InteractionSystem`.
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
