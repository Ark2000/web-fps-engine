# Automatic exposure and bloom

`RenderPipeline` keeps manual exposure by default. Opt in with `autoExposure: true` or pass a settings object. The pipeline reads light from the current scene, so moving the camera, opening a door and switching a lamp all use the same adaptation path.

```js
import { RenderPipeline } from 'web-fps-engine'

const pipeline = new RenderPipeline(engine, {
  scene,
  camera,
  exposure: 1.14,
  autoExposure: {
    key: 0.03,
    response: 0.48,
    centerWeight: 0.22,
    foregroundDistance: 0.82,
    minMultiplier: 0.62,
    maxMultiplier: 3.45,
    darkHalfLife: 1.45,
    brightHalfLife: 0.27,
    highlightLimit: 0.46,
    deadBand: 0.055,
    meterHz: 10,
  },
  bloom: {
    mode: 'fast', exposureAware: true, threshold: 0.72, smoothWidth: 0.4,
    strength: 0.195, radius: 0.6, levels: 3, resolutionScale: 0.25,
  },
})
engine.add(pipeline)

function applySettings(s) {
  pipeline.uniforms.exposure.value = 1.14 * s.brightness
  pipeline.autoExposure.setEnabled(s.autoExposure !== false)
  pipeline.autoExposure.setReducedFlash(!!s.reducedFlash)
  pipeline.uniforms.bloomStrength.value = s.bloom === false ? 0 : s.reducedFlash ? 0.1092 : 0.195
}
```

The example uses the Echo Lab calibration. For a new environment, measure a well-lit neutral view before choosing `key`. The player controls the manual gain throughout adaptation. `pipeline.effectiveExposure` equals `pipeline.uniforms.exposure.value * pipeline.autoExposure.multiplier`. The template manages its own render order and calls `pipeline.render(dt, elapsed)` after reflections. Choose one owner for rendering and disposal.

## Linear light and display output

The scene pass holds linear RGB in Three.js working space. A small draw samples that completed pass before lens distortion, AO, bloom, exposure, night vision, film grain or tone mapping. Render menus, crosshairs, captions and fades separately. Bright content drawn directly into the scene participates in metering.

A custom `gradeNode` receives the effective gain in `ctx.exposure`. Add the scene-linear bloom signal multiplied by `ctx.bloomStrength` to the lit scene, apply the gain once, then map to display RGB. The built-in grade uses `acesFilm` and `linearToSrgb`. The pipeline disables Three.js output conversion so FXAA receives display sRGB. Keep the renderer at `NoToneMapping` and return a final sRGB vec4 from custom grades.

`Caps.hdrFormat` describes backend capabilities. The selected scene attachment follows the renderer's output buffer type. In the Three.js r187 test on Windows and Chrome 159, WebGPU advertised `R11F_G11F_B10F` support and allocated an `rgba16float` scene texture. WebGL2 allocated `RGBA16F`. The WebGPU canvas used `bgra8unorm` and the WebGL2 canvas exposed eight bits per channel. Both paths produced SDR sRGB. Native HDR display output would require a separate presentation path.

## Meter and timing

The meter draws one 32 × 18 RGBA8 target at up to 10 Hz by default. Each pixel packs two staggered 16-bit log-luminance samples. The GPU computes Rec. 709 luminance from scene-linear RGB, with zero reserved for excluded samples. The logarithmic range covers −20 to +16 stops relative to luminance 1. The transfer returns 2,304 packed bytes, with at most one asynchronous read in flight. WebGPU may pad the staging rows internally. The render loop continues during transfer.

The controller discards invalid and black samples. Coverage below 5% holds the current exposure. It averages the middle 70% in log space, so individual bright emitters have little effect. The 75th–95th percentile band limits gain in scenes with broad highlights. A dead band filters small target changes. Adaptation follows an exponential curve in stops with separate bright and dark half-lives.

| Option | Engine default | Meaning |
| --- | ---: | --- |
| `key` | 0.12 | Linear scene luminance for neutral gain before highlight protection |
| `response` | 0.6 | Fraction of the change in stops to compensate, from 0 to 1 |
| `centerWeight` | 0 | Concentration of samples around the optical axis, from 0 to 0.6 |
| `foregroundDistance` | 0 | Exclude nearer geometry in the lower half of the frame, in view-space units. Zero disables depth rejection |
| `minMultiplier`, `maxMultiplier` | 0.4, 4 | Adaptive gain bounds, independent of brightness |
| `darkHalfLife`, `brightHalfLife` | 1.4, 0.23 | Seconds to cover half the remaining EV change after lights go out or come on |
| `highlightLimit` | 0.85 | Upper-band linear luminance where highlight protection starts to reduce gain |
| `deadBand` | 0.05 | Minimum change in target EV |
| `meterHz` | 10 | Maximum measurement frequency, from 1 to 30 Hz |
| `reducedFlash` | false | Cap the adaptive target at 1.6× and scale the bright half-life by 0.55 |

When automatic exposure starts enabled, `bloom.exposureAware` defaults to true. Fast bloom uses four bilinear samples, a smooth luminance knee and peak compression. Exposure affects extraction while the glow stays in scene-linear units. Cinema bloom scales its threshold and width by inverse exposure. Zero bloom strength removes the glow. Fast bloom skips subsequent pyramid passes until re-enabled after the output texture has been initialized.

## Pauses, cuts and diagnostics

- Call `setPaused(true)` on menu entry or focus loss and `setPaused(false)` when the world resumes. The template also watches visibility, device recovery and camera hand-offs. A transition invalidates queued results and holds gain until fresh measurements arrive.
- Use `invalidate()` to forget a target after a cut while holding gain. Use `reset(1)` to start a test with neutral gain and clear the sample history. Reset preserves the current pause and lock modes.
- `lock()` holds the last gain. `lock(1)` gives equal-exposure comparisons. `unlock()` restarts metering at the held gain. `setEnabled(false)` clears the lock and returns to manual gain immediately.
- Use rendered seconds for `dt`. Repeated draws with the same explicit `elapsed` share the same exposure. An omitted clock advances once per render call. A delta above 0.25 s, a reversed clock or an elapsed gap above 0.35 s invalidates the previous target. The engine caps ordinary frame deltas at 0.1 s by default.
- An asynchronous read changes the target, leaving the displayed gain intact until the next frame. On read failure the controller approaches manual gain and waits two rendered seconds before retrying. Rebuilding or disposing the graph invalidates pending results and releases the meter resources.
- `snapshot()` reports `enabled`, `paused`, `locked`, `reducedFlash`, `pending`, `error`, `samples`, `multiplier`, `target`, `ev`, `coverage`, `luminance`, `highlights`, `p90`, `p99` and `peak`. EV means log₂ of the adaptive multiplier. The peak is the highest sampled value. The count tracks accepted measurements since reset.

For a deterministic Echo Lab QA capture, stop the normal game loop, enter a live scene and let camera motion settle. The diagnostic driver provides `advance`. Yield to a new browser frame for each scene draw so Three.js refreshes its frame-scoped passes. Wait for pending readback only in tests.

```js
const p = qa.o.pipeline
const ae = p.autoExposure
async function step(dt = 1 / 20) {
  await new Promise(requestAnimationFrame)
  advance(dt)
  qa.render(dt, qa.now)
  while (ae.snapshot().pending) await new Promise(requestAnimationFrame)
  return { ...ae.snapshot(), gain: p.effectiveExposure, bloom: p.uniforms.bloomStrength.value }
}

const wasLocked = ae.snapshot().locked
ae.lock()
try {
  // Render both variants at the same qa.now and brightness.
  qa.render(1 / 60, qa.now)
} finally {
  if (!wasLocked) ae.unlock()
}
```

Run `npm test` for the framework suite. The dedicated tests in `test/auto-exposure.test.mjs` exercise `AutoExposure`, `measureLuminance`, the render clock and stale asynchronous reads without a GPU.
