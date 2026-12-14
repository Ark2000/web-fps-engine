# web-fps-engine

**WebGPU-first** (`three/webgpu` + `three/tsl`, with automatic WebGL2 fallback) first-person puzzle & exploration game engine built for single-file offline HTML delivery and AI-assisted game authoring — featuring its own **Analog-Tactile WebGPU** visual, physical, and acoustic identity.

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

## Android APK export

Run with Node 20+, JDK 17, SDK Platform 35 and Android Build Tools 35+. Set
`JAVA_HOME` and `ANDROID_HOME`. The exporter runs SDK tools directly.
Use a private signing keystore outside the project. Set `WFE_KEYSTORE` to its
path and `WFE_STORE_PASSWORD` to its password in the build environment.
Set `WFE_KEY_ALIAS` for multi-key stores and `WFE_KEY_PASSWORD` if distinct.
Keep the signing key and application ID for updates and increase the version code.

```sh
wfe android --id com.example.game --name Game --version 1.0 --version-code 1 --out Game.apk
wfe android --id site.k2krark2k.echolab --name EchoLab --version 1.0.0 --version-code 1 --icon example/echolab/icon.xml --in build/EchoLab.html --out EchoLab.apk
```

Without `--in`, the command runs the production HTML build using the current
project or `--config`. Supply a self-contained touch-enabled HTML game for
`--in`. The optional icon accepts PNG or Android vector XML. The signed APK
targets API 35, requires Android 8+ and OpenGL ES 3, and runs landscape in
the installed system WebView. Keep WebView current. The game selects WebGPU
or WebGL 2 according to device capabilities. The shell has no Internet
permission and serves the bundled page at a stable local HTTPS origin for
DOM storage. Test saves, touch input and rendering on the target device.
Set `WFE_ANDROID_TEST=1` with a test keystore to include the SDK integration test.
