# Echo Lab 07

The browser, Android and Windows editions share the game in [template/src](template/src).
The template builds against the engine at the [repository root](../..).
Packaged templates carry a copy of it under `vendor/web-fps-engine`.

Run these commands from this directory with Node.js 26 and npm.

## Browser

```sh
npm ci --prefix template
npm test --prefix template
npm run build --prefix template
```

Open `template/build/EchoLab.html` locally. See the [game guide](template/README.md)
for controls and the [Android Vulkan build](#android-vulkan)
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

## Android Vulkan

The standalone arm64 APK runs the shared game in V8 via Node.js Mobile,
uses Skia for 2D assets and HUD, AAudio for stereo sound, and submits
native Vulkan commands to an Android SurfaceView. It has a separate
save directory. Use JSON export and import to move existing saves.
Android 9+, a Vulkan 1.1 GPU and an arm64 device are required.

On Windows install JDK 17, SDK platform 35, Build Tools 35.0.1, NDK r27d,
Python with LIEF, and Node.js 26. Set ANDROID_NDK_HOME to the
NDK directory and configure ANDROID_HOME, JAVA_HOME, WFE_KEYSTORE and
WFE_STORE_PASSWORD as described in the root README. From the project root:

```sh
npm ci
npm ci --prefix example/echolab/template
npm ci --prefix example/echolab/native
npm ci --prefix example/echolab/android
npm run build --prefix example/echolab/android
npm test --prefix example/echolab/android
```

The output is `tmp/EchoLab-Native.apk`. For 120 Hz, allow the device's
high refresh mode for EchoLab Vulkan and select **medium** at 100%.
The renderer uses full-size swapchain images with a depth attachment
that stays on tile memory when supported. **low** uses 67% per axis,
**high** uses 93.2% with effects and **ultra** uses full resolution
with finer reflections and post-processing. The Vulkan shaders implement
their own lighting, shadow, exposure and post-processing approximations.
The native build doesn't load an HTML file or start a web server.

### Reproduce the browser edition benchmark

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
