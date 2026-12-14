# web-fps-engine

**WebGPU-first** (`three/webgpu` + `three/tsl`, with automatic WebGL2 fallback) first-person puzzle & exploration game engine built for single-file offline HTML delivery and AI-assisted game authoring — featuring its own **Analog-Tactile WebGPU** visual, physical, and acoustic identity.

## Highlights (`v0.3.0`)

- **WebGPU + TSL Native Rendering (`RenderPipeline`)**: built on `THREE.WebGPURenderer` & `THREE.RenderPipeline` with **`FastBloomNode`** (quarter-res Dual-Kawase TSL bloom cutting 12 passes down to 3–6 passes), half-resolution `GTAO`, `FXAA`, WFE's signature `wfeOpticalGrade`, **`PlanarReflection` + `planarReflectionNode`** (WebGPU-safe glossy marble floor reflections), **`LiveMonitor` + `PoseHistory` + `createMonitorMaterial`** (staggered CCTV & live cinema feeds), quantized `DynamicResolution`, WebGPU-native billboarded `ParticlePool`, and unified `ContextGuard`.
- **Declarative Scene, Spatial Distortion & Signal Graph (`web-fps-engine/scene`)**: `SceneBuilder`, `EntityBus`, plus **`SeamlessLoopSystem`** (non-Euclidean infinite corridors/loops), **`Escalator`** (instanced animated stepped conveyor), and **`ObservationWatcher`** (frustum + LOS unwatched-shift detector for mannequins & storefronts).
- **Lighting & Atmosphere (`web-fps-engine/lighting`)**: `LightStyle` rhythmic modulation patterns, `LightRig` (distance-sorted active light budget with linked emissive sync), `FlashlightRig`, and `Atmosphere` + pure-TSL `createSkyDome()`.
- **Grounded First-Person Motion & Cinematics (`web-fps-engine/motion`)**: `CameraRig`, `ViewModel`, and `SequencePlayer`.
- **Items, Physics Carry & Interaction (`web-fps-engine/items`)**: `Inventory`, `CarryController`, and `InteractionSystem`.
- **Built-in Procedural Resource Libraries (`web-fps-engine/library`)** — zero external asset files required:
  - **12 TSL PBR Materials (`createMaterialLibrary`)**: industrial/architectural materials, all sharing WFE's world-space micro-grain & floor-edge weathering (`applyWfeSignature`).
  - **21 Procedural Analog-Mechanical SFX Presets (`SoundLibrary` / `generateSfxSamples`)**: footsteps, magnetic-relay UI, doors, arcs and loops including `hvac_drone`.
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

### Native Android Vulkan

[Build the standalone EchoLab APK](example/echolab/README.md#android-vulkan)
for Android arm64. This target uses an Android Activity, native Vulkan
swapchain, AAudio and an embedded V8 runtime. Use this build for EchoLab
distribution. The generic HTML exporters below are separate web editions.

### Android WebGPU and Vulkan

The default WebView launcher requests the fastest display mode at the current
resolution. On devices with an older WebView, build a separate Chrome edition
to use Android Chrome's WebGPU implementation (Dawn with Vulkan on supported
hardware). Chrome selects the driver and refresh rate. Three.js falls back to
WebGL 2 when WebGPU initialization fails.

```sh
wfe android --runtime chrome --id com.example.game.gpu --name GameGPU --in build/game.html --out GameGPU.apk
```

The Chrome launcher needs INTERNET permission for a temporary loopback socket.
It serves only the packaged HTML on 127.0.0.1 with a random launch path, for
up to 60 seconds. Launch the APK again to reload after that window. Chrome
stores saves separately from WebView. Export existing saves before switching
editions. If Chrome cannot launch, the APK opens its embedded WebView.

EchoLab's browser **medium** profile targets up to 2,592,000 scene pixels
(2400 × 1080 on a fullscreen 20:9 display), with no dynamic scaling. Tap to
enter fullscreen. On WebGPU, **medium** and **low** reuse GPU render
bundles and draw directly to the canvas. They use simplified lighting without
dynamic shadow maps, reflections, bump mapping or a full-screen post pass.
**ultra** selects the Three.js pipeline with reflections, exposure, lens controls
and bloom. The HUD reuses unchanged frames. The performance overlay reports the active browser API, frame
intervals and scene dimensions. P99 covers up to 600 recent gameplay frames.
For a 120 Hz test, check the 8.33 ms frame budget while turning and moving
through rooms after warm-up. Use actual display measurements for presentation
timing. The desktop regression test covers both backends and all four presets.

```sh
cd example/echolab/template
npm run build:qa
node scripts/android-profile.mjs
```
