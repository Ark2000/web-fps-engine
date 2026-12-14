# Echo Lab 07

The browser and Windows editions share the game in [template/src](template/src).
The template pins its extended engine under [template/vendor/web-fps-engine](template/vendor/web-fps-engine)
so its camera, hand interactions, UI and lighting build together.

Run these commands from this directory with Node.js 26 and npm.

## Browser

```sh
npm ci --prefix template
npm test --prefix template
npm run build --prefix template
```

Open `template/build/EchoLab.html` locally. See the [game guide](template/README.md)
for controls and the [Android exporter](../../README.md#android-apk-export)
for APK packaging. Use `icon.xml` for the launcher icon.

## Windows x64

Install the template dependencies first, then run the following from this directory.

```powershell
npm.cmd ci --prefix native
npm.cmd run build --prefix native
npm.cmd test --prefix native
Set-Location native
node run.mjs --window
```

See [Windows build and validation](native/BUILD.md) for portable packaging,
rendering checks and benchmark procedures.

## Picture settings

All editions share **low**, **medium**, **high** and **ultra**. Desktop starts
at high, Android at medium. Changing presets resets picture overrides.
Adjust scene resolution, shadows, reflections, bump mapping, ambient occlusion,
volumetric light, chromatic aberration, exposure, bloom, grain, lens distortion
and vignette individually. Each device saves its own choices. On WebGPU,
enabling an effect that requires the full renderer switches pipelines while
retaining the rest of the selected values. Web builds expose a UI pixel ratio
limit. D3D12 keeps the HUD at window resolution and offers separate reflection
resolution and post-processing quality controls.

## Android 120 Hz profile

Use Android Chrome with WebGPU, select **medium** in EchoLab and enable 120 Hz
in the phone's display settings. If the system has per-app refresh controls,
allow high refresh for Chrome. Tap a title action to request landscape
fullscreen. The WebGPU direct pass renders the current geometry and lighting
into the full-resolution canvas and reuses visibility bundles. It simplifies
lighting and omits dynamic shadow maps and full-screen post-processing.
**low** scales each dimension to 67%. **high** uses full effects at 93.2% on Android.
**ultra** restores full resolution, shadows, bump maps, floor reflections
and the original Three.js post-processing pipeline. The two editions use separate save
origins. Reopen the game from the APK after closing Chrome.

From the repository root, after configuring the Android SDK and signing key
as described in the root README, build the APK with

```sh
npm run build --prefix example/echolab/template
node dist/cli/index.js android --runtime chrome --id site.k2krark2k.echolab.vk --name "EchoLab GPU" --version-code 5 --version 1.4 --icon example/echolab/icon.xml --in example/echolab/template/build/EchoLab.html --out EchoLab-GPU.apk
```

### Reproduce the phone benchmark

From the template directory, use a USB-connected test phone and a fresh
Chrome tab. The harness uses QA save slots. The visible run moves the player
and turns the camera twice for 30 seconds, first without a light and then
with a flashlight. Use Android SurfaceFlinger presentation timestamps for
display pacing. JavaScript submission times include CPU scheduling jitter.
The separate 15-second offscreen run advances game logic and waits for GPU
completion every eight frames. Its result measures rendering capacity.

```sh
npm run build:qa
adb -s SERIAL reverse tcp:18767 tcp:18767
node scripts/android-benchmark.mjs
```

Open http://127.0.0.1:18767/ on that phone and tap the game once after the
ready message. Keep the tab in the foreground until the offscreen report.
Stop the server and run `adb -s SERIAL reverse --remove tcp:18767` when done.
