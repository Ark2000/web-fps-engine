# web-fps-engine

**WebGPU-first** (`three/webgpu` + `three/tsl`, with automatic WebGL2 fallback) first-person puzzle & exploration game engine built for single-file offline HTML delivery and AI-assisted game authoring — featuring its own **Analog-Tactile WebGPU** visual, physical, and acoustic identity.

## Highlights (`v0.2.0`)

- **WebGPU + TSL Native Rendering (`RenderPipeline`)**: built on `THREE.WebGPURenderer` & `THREE.RenderPipeline` with native TSL `Bloom`, half-resolution `GTAO`, `FXAA`, WFE's signature `wfeOpticalGrade` (cool shadow floor, warm tungsten halation, ACES filmic curve, subtle analog grain & triangular anti-banding dither), customizable `gradeNode(ctx)`, quantized `DynamicResolution`, WebGPU-native billboarded `ParticlePool`, and unified `ContextGuard` device/context loss recovery.
- **Declarative Scene & Signal Graph (`web-fps-engine/scene`)**: `SceneBuilder` (rooms with doorways, world-meter UVs, PVS-lite zones with atmosphere/reverb blending, `once`/`multiple`/`look` triggers, surface queries) and `EntityBus` (deterministic clock-driven entity I/O with `@tag`, wildcards, delays, and save serialization).
- **Lighting & Atmosphere (`web-fps-engine/lighting`)**: `LightStyle` rhythmic modulation patterns, `LightRig` (distance-sorted active light budget with linked emissive sync), `FlashlightRig` (inertially lagged beam, procedural cookie, battery drain/flicker), and `Atmosphere` + pure-TSL `createSkyDome()`.
- **Grounded First-Person Motion & Cinematics (`web-fps-engine/motion`)**: `CameraRig` (stride cadence with footstep callbacks, lateral lean, damped crouch, landing compression, impulse/trauma springs, zoom & focus pull), `ViewModel` (look sway, equip/holster/use springs), and `SequencePlayer` (Catmull-Rom spline camera & timed entity/audio/caption choreography).
- **Items, Physics Carry & Interaction (`web-fps-engine/items`)**: `Inventory` (stackable/key items, equipment, document archive, SaveStore serialization), `CarryController` (weight-damped carry/rotate/throw with wall pull-back), and `InteractionSystem` (crosshair hover, lock/key resolution, hold-to-use progress).
- **Built-in Procedural Resource Libraries (`web-fps-engine/library`)** — zero external asset files required:
  - **12 TSL PBR Materials (`createMaterialLibrary`)**: `concrete`, `concrete_grime`, `plaster_aged`, `ceramic_tile`, `rusted_steel`, `brushed_metal`, `hazard_stripe`, `aged_wood`, `asphalt_wet`, `industrial_glass`, `emissive_tube`, `cardboard_paper` — all sharing WFE's world-space micro-grain & floor-height damp/grime weathering (`applyWfeSignature`) and acoustic surface tags.
  - **20 Procedural Analog-Mechanical SFX & Foley Presets (`SoundLibrary` / `generateSfxSamples`)**: body-weighted surface footsteps (`concrete`, `metal`, `wood`, `tile`, `gravel`, `water`), magnetic-relay `ui_interact`, detent double-thud `ui_locked`, `ui_pickup`, `ui_flashlight`, doors, `spark_arc`, seamless `transformer_hum` & `room_tone` loops.
  - **Modular Interactive Prefabs (`PrefabKit`)**: `createDoor`, `createLightFixture`, `createSwitch`, and 10 props (`crate`, `barrel`, `cabinet`, `table`, `chair`, `pipe`, `vent`, `fusebox`, `keycard`, `clipboard`) auto-wired to colliders, materials, audio, and `EntityBus`.
- **Streamed Offline Single-File Pipeline & Silent QA CLI (`wfe`)**: `wfe build` (exact `three -> three/webgpu` deduplication, inert asset blocks, HarfBuzz font subsetting), `wfe pack`, `wfe qa <bench|compare|offline|contextloss>` with WebGPU + WebGL2 instrumentation in a 100% silent headless sandbox.

## Installation from Game Repositories

```json
{
  "dependencies": {
    "three": "0.187.0",
    "web-fps-engine": "github:Ark2000/web-fps-engine#v0.2.0"
  }
}
```
