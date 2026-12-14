# AFTER CLOSING · Mall Benchmark v1.0

**Native-first performance. Cross-platform architecture. Web-compatible deployment.**

The last receipt at Jinhai Plaza was printed at 22:08. Restore the atrium relay, recover the staff card in the B1 supermarket and find the staff exit. This short, original first-person puzzle and its benchmark share a single continuous building. The separate [After Closing game repository](https://github.com/Ark2000/after-closing) has its own chapter structure.

## Run from a checkout

Use Node 22 or newer with npm. These commands run at the repository root. On Windows PowerShell, use `npm.cmd` if script policy blocks `npm.ps1`.

```sh
npm ci
npm run mall:install
npm run typecheck
npm test
npm run mall -- inspect
npm run mall -- play --profile nativeStandard
npm run mall -- build
```

The native host dependencies are isolated in [native/package.json](native/package.json). The browser build and CPU tests only need the root install. The build produces `example/mall/out/After Closing.html`, a single offline document containing the program, shaders, artwork, audio synthesizers and physics WASM. Open it locally in a hardware-accelerated WebGPU browser. The QA runner looks for installed Chrome or Edge. `--browser <executable>` or `WFE_CHROME` selects a specific Chromium executable.

From a Windows x64 checkout, `npm run mall -- portable` produces a zip containing the current Node executable, native modules, bundled application, Web edition, command launchers and notices. The packer fetches license text for the installed Node tag and bundled SDL version. `--notices dir` uses local `LICENSE.node` and `LICENSE.sdl2` instead. Extract the entire archive, then open `Play.cmd` for Standard or `Play High.cmd` for Reference. The packaged CLI is `.\node.exe run.mjs`. The native game works offline.

### Controls

| Action | Keyboard / mouse |
| --- | --- |
| Start or confirm | Enter or E |
| Walk, run | WASD, Shift |
| Look | Drag or arrow keys |
| Use, pick up, release | E |
| Call or board an elevator | Approach a landing and press E |
| Select a floor | Up / Down, then E |
| Keypad | 0–9 or Left / Right and E, Backspace to clear one digit |
| Flashlight, cycle lighting, mute | F, L, M |
| Performance overlay | P |
| Pause, return to title | Esc, then Q |
| Presented benchmark from title | B, Esc to interrupt, J on the results screen to save JSON |

On touch screens, drag on the left to walk and on the right to look. Use the on-screen buttons and tap a lift floor. The objective marker follows the avatar's clearance around shelves and railings. Try `?play&mute` to go directly to the first area or `?profile=webHigh` for High. The game starts after closing. L cycles through the five lighting states and back to the story.

## Architecture and workload

- [Shared runtime](../../src/runtime/index.ts) exports an indexed geometry bank, typed instance writer, cluster builder, residency manager, renderer and frame trace through `web-fps-engine/runtime`. A host owns the adapter, device, swapchain or offscreen target, input, sound output and memory counters.
- [Native](native/platform.mjs) uses Node/V8, Dawn's native GPU binding and SDL for presentation and audio. Windows defaults to D3D12, Linux to Vulkan and macOS to Metal where the binding and driver support it. `--backend vulkan` overrides the default. The renderer currently uses the common Dawn/WebGPU feature set with optional timestamp queries. Direct backend-specific bindless or vendor extensions remain future work.
- The [Windows timer lease](native/timer.mjs) requests a [1 ms period](https://learn.microsoft.com/en-us/windows/win32/api/timeapi/nf-timeapi-timebeginperiod) for the lifetime of the native host. Where Windows exposes the [process timer policy](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-setprocessinformation), the host asks it to honor timer requests for offscreen work and restores the prior bit at shutdown. The report records the request and policy in `platform.system.timer`. The requested period is a hint. Check the measured wait distribution to assess delivery.
- [Web](web.ts) uses a WebGPU canvas, a Blob worker and Web Audio. It consumes the same scene, WGSL, Rapier, puzzle code, time-sampled camera and 24 kHz spatial mix. Browser RSS, GC events and physical VRAM are marked unavailable where the host lacks counters.
- [Generator](mall.ts) writes stable handles in authoring order. Every Standard instance remains byte-identical at the start of High. Extreme extends that prefix. Selected shelf products become dynamic bodies on demand. Door, elevator and escalator motion is continuous.
- A coarse opaque depth pass and a max-depth hierarchy feed GPU culling, screen-size LOD with vertex transitions and indirect draws grouped by index topology. Local light selection uses a world-space cluster grid. A shadow atlas holds a cached local light and a moving flashlight. Glass accumulates optical depth independently of draw order. Linear HDR, probe lighting, contact occlusion, emissive surfaces, localized shafts, bloom, edge filtering and tone mapping share a single quality definition.
- High and Extreme reconstruct the screen-space reflection normal from three depth samples of the same 2 × 2 pixel group. Reflective coverage blends the screen-space hit with the underlying probe shading at thin silhouettes. Interior pixels keep full strength. Ray limits remain 10 and 18 steps respectively.
- Spatial pages contain up to 256 transforms. A worker prepares upcoming immutable pages from the compiled CPU scene. A bounded GPU cache evicts least-recently-used pages. Immediate demand can gather a page synchronously and is timed. The atlases and source scene are resident on the CPU at startup. This measures instance-page uploads and eviction. Separate disk or network texture streaming is outside v1.0.

The building spans 200 × 150 m with five above-ground floors, two basements, 146,596 m² of deck area, a 30 m atrium and a vaulted roof. It has 120 storefronts, 24 escalators and six lifts. The 34,880 individually addressable supermarket products use 160 mesh definitions and 768 label variants on 242 shelving units, with 144 ceiling fixtures and 60 carts. `inspect` recomputes all counts from the generated scene, including straight-line entrance clearance. The public API retains logical IDs independently of GPU slots.

| Input | Standard | High | Extreme |
| --- | ---: | ---: | ---: |
| Logical instances | 76,856 | 158,564 | 510,634 |
| Placed source triangles | 12,707,812 | 31,010,404 | 109,874,084 |
| Referenced mesh definitions | 311 | 811 | 2,011 |
| Material definitions | 85 | 205 | 505 |
| Referenced atlas regions | 842 | 842 | 1,610 |
| Placed lights | 502 | 1,000 | 3,000 |
| Animated transforms | 1,026 | 1,026 | 1,026 |
| B07 released bodies | 50 | 300 | 1,000 |
| Audio emitters | 32 | 64 | 128 |

Source triangles sum full-detail geometry across placed instances. Two packed textures hold the referenced artwork regions. The per-frame submitted triangle count includes structure depth, shadows, surfaces and post-processing. Draws, nonempty commands and switches are measured outputs.

### Renderer revision with early depth

This revision keeps the locked v1.0 workload. It draws solid indirect lists into full-resolution depth ahead of clustered lighting. The prepass and colour pass share invariant clip positions and identical LOD blending. A two-unit bias on the prepass lets the original strict depth test resolve coplanar surfaces. Masked materials keep their alpha test. An affected mesh topology and its lower LOD both skip the prepass. Treat mesh and material assignments as fixed when compiling a scene.

The GPU trace exposes `earlyDepth` time and `metrics.earlyDepthTriangles`. Submitted triangle totals and draw counts include this extra work. Each visible instance counts once. Compare the complete GPU span and frame intervals to the reference revision. Separate builds go into separate output directories.

## Benchmark protocol

```sh
npm run mall -- bench --profile nativeReference --repeat 3 --expect-gpu nvidia
npm run mall -- bench --profile nativeExtreme --repeat 3 --expect-gpu nvidia
node example/mall/isolated-web.mjs --profile webHigh --expect-gpu nvidia --out example/mall/out/reports
npm run mall -- bench --profile nativeStandard --repeat 3
node example/mall/isolated-web.mjs --profile webCompatible --out example/mall/out/reports
npm run mall -- report
```

`--expect-gpu` rejects an unexpected vendor or device. Native `--adapter` passes a selection string to Dawn. Use a dedicated output directory per build and machine with `--out path`. Each invocation writes the chosen profile's files at deterministic names, so reuse a directory only to replace that configuration. Keep applications that compete for CPU or GPU time idle. A profile takes about 16 minutes for three pairs. Each pair uses a fresh native process or Chromium session. Cold starts with a new device, atlas, pipeline set and application-level residency cache. The driver and OS caches are uncontrolled. Warm restarts the same route, physics and mixer on the same device and cache. `--cache warm` traverses the complete cold route first and saves only warm output. `--cache cold` runs a fresh capture each time.

**Throughput** renders into an RGBA8 offscreen target without presentation, frame cap or VSync. Two frames may overlap. Frame intervals follow consecutive frame starts, charge the final GPU drain and include stalls. Physics advances at fixed 60 Hz ticks from elapsed wall time. Audio mixes to memory without hardware pacing. **Presented mode** uses the actual window or browser refresh and includes the HUD. Its results are identified separately. A diagnostic run such as `bench --profile nativeStandard --smoke 16` accelerates the route into 16 seconds and skips scoring. It can stress physics catch-up. `--no-hiz` is a native diagnostic switch.

| Profile | Workload | Internal resolution | FPS goal | P99 ceiling | Memory goal |
| --- | --- | ---: | ---: | ---: | ---: |
| nativeReference | High | 1920 × 1080 | 120 | 10 ms | 3 GiB GPU |
| nativeExtreme | Extreme | 2560 × 1440 | 60 | 20 ms | 6 GiB GPU |
| nativeStandard | Standard | 1280 × 720 | 60 | 22 ms | — |
| webHigh | High | 1920 × 1080 | 60 | 20 ms | — |
| webCompatible | Standard | 1280 × 720 | 60 | 22 ms | — |
| mobileFlagship | Standard | 1280 × 720 | 60 | 22 ms | 1 GiB process |
| mobile | Standard | 1280 × 720 | 30 | 40 ms | 1 GiB process |

These are engineering goals. The native graphics memory check covers the renderer's tracked allocation payloads. The private driver heap, external output target, swapchain and physical residency are separate. Use platform profiling to assess the full memory budget.

| Seconds | Phase | Event |
| --- | --- | --- |
| 0–20 | B01 | Business-hours atrium panorama |
| 20–40 | B02 | Fast traversal of shopping galleries |
| 40–60 | B03 | Dense supermarket aisles |
| 60–80 | B04 | Overlapping glass and reflective displays |
| 80–100 | B05 | After hours, emergency lighting, blackout, electrical malfunction |
| 100–120 | B06 | Panoramic lift from 5F to B1 |
| 120–140 | B07 | Promotion stand collapses at 122 s |
| 140–160 | B08 | Return to the atrium, finish at the original viewpoint |

The benchmark cuts between test locations. The game allows continuous traversal. `--trace` adds per-frame columns and increases report size. Unavailable values are `null`. GPU times come from timestamp queries where supported. The total spans the first timed pass through the last, with query resolution and readback outside it. CPU main time includes simulation, mixing, visibility and submission. Queue-write timings measure CPU calls. GPU and CPU work may overlap. Per-frame traces report candidates after CPU page selection, visible instances after GPU culling, and the difference as culled.

Average FPS is completed frames divided by elapsed time. Percentiles use nearest rank. A run score is `100 × min(FPS / goalFPS, goalP99 / P99)`. The HTML report uses the median across at least three eligible repetitions, lists each run, reports hitches over 50 ms separately and checks all repetitions for FPS and P99. A run must use the locked workload, complete all phases, keep the selected quality, submit visible work, activate the target body count and have zero required instances dropped. A fallback adapter, wrong device class for mobile, shortened diagnostic or interactive HUD disqualifies scoring.

`report [directories...] --out folder` writes `Mall-Report.html` and `Mall-Report.json` with individual runs, phase breakdowns and matched comparisons. The first table shows matched Native and Web FPS and P99 frame times side by side. The `pairs` entries add `nativeFps`, `webFps`, `nativeP99Ms`, `webP99Ms`, `width` and `height`. Native / Web efficiency is the median of per-iteration Web FPS divided by native FPS. Match machine, GPU vendor, engine fingerprint, scene, cache state, profile quality and resolution. On hybrid systems also verify the chosen adapter in both hosts. For a single pair use `compare native.json web.json`.

`summary.metrics.readbackWaitMs` records wall time waiting for a previous submission's counters during each frame interval. The last interval also includes the final drain. This spans both GPU execution and host wake-up latency. It overlaps `gpuMs`. The counters still use the same two submissions in flight, and every frame retains its samples. The phase reports and named trace columns include this measurement. Read trace columns by name so older captures remain usable.

### Sustained and quality checks

- `bench --profile nativeStandard --thermal` or `bench --profile webCompatible --thermal` runs for 1,200 continuous seconds. The clock wraps every 160 seconds. Minute windows and completed traversals are reported independently. Live RSS and heap changes use the end of lap two and the last complete lap, with a 5% target. Collector behavior can affect both. Temperature requires separate device telemetry.
- `node --expose-gc example/mall/retention.mjs --profile nativeStandard` runs a separate, unscored native diagnostic. Two synchronous collections at each lap end separate live JS allocations from reclaimable objects. The JSON records each pre- and post-collection reading, including heap, process RSS, external and ArrayBuffer bytes. Compare corresponding lap ends and retain the regular sustained report for performance data.
- On a mobile WebGPU device, load the single file from a secure origin with `?profile=mobile&thermal=1`. Keep the page visible for 20 minutes and tap **Save JSON**. This uses the presented mobile path, requests a wake lock where available and aborts on backgrounding. Desktop mobile emulation is diagnostic.
- `qa` runs Chromium offline, exercises movement, relay activation, pause, benchmark abort and touch input. A loopback-only throttled download checks the gzipped response at 100 Mbps, zero added latency, from navigation to a rendered, interactive game frame. Browser startup is excluded.
- `parity --profile nativeStandard` or `parity --profile nativeReference` captures eleven fixed views on both hosts, plus the native path with the depth hierarchy disabled. `nativeExtreme` runs the two native paths at 1440p. This check runs outside the measured samples. On a hybrid laptop use `--expect-gpu nvidia` (or your intended vendor) to check both adapters. The browser requests the high-performance GPU with its default shader compiler. For a Web mismatch, the failing browser image is saved under `web/` beside the native captures.
- `shot --profile nativeReference --at 0,42,68,93,111,123,150` saves clean native captures. Use `--light business|closing|emergency|blackout|malfunction` for inspection and `--view=x,y,z,lookX,lookY,lookZ` for a custom camera.

## Reproduction on hybrid GPU systems

For desktop Web throughput, the [isolated launcher](isolated-web.mjs) requests the high-performance GPU in the browser process and serves the exact built HTML bytes from memory at a loopback origin. COOP and COEP enable finer browser clocks. On fast GPUs the default file URL clock can round adjacent frame starts to the same time and raise `Invalid measured frame interval`. This launcher leaves the timing, camera, benchmark and scoring code in the HTML unchanged. The regular offline file still runs the game.

```sh
npm run mall -- build
node example/mall/isolated-web.mjs --profile webHigh --expect-gpu nvidia --out captures
node example/mall/isolated-web.mjs --profile webCompatible --expect-gpu nvidia --out captures
```

Set `--expect-gpu` to the intended WebGPU vendor string. The launcher checks the chosen WebGPU adapter, rejects a fallback and records the browser's renderer, timer resolution, launch flags, isolation status and SHA-256 of the input HTML in a sidecar file. Use `--file path --sha256 digest` to pin an archived HTML build and `--smoke 8` for a quick unscored preflight. Each pair uses a fresh browser session. Run only one benchmark at a time. Keep the launch method constant across a comparison.

In the portable release, run `Benchmark Web 720p.cmd` or `Benchmark Web 1080p.cmd`. Run `Report.cmd` after collecting the desired profiles. Both native and Web launchers write to `out/reports`. Copy the directory before repeating a profile.

## Capture validation and regression testing

Generate a manifest with the build used for measurement. To review archived data, keep that manifest with the raw JSON. The validation and regression tools use only the Node standard library.

```sh
node example/mall/run.mjs inspect --out scene.json
node example/mall/verify.mjs scene.json captures --profiles nativeReference,webHigh --out analysis
node example/mall/run.mjs report captures --out analysis
node example/mall/regression.mjs baseline/Mall-Report.json analysis/Mall-Report.json --max-fps-drop 5 --max-p99-rise 10 --max-warm-hitches 0
```

The verification step checks the locked scene, engine, build consistency, settings, sample counts, phase totals, draw and visibility relationships, streaming, physics, audio and scoring. Each machine and profile needs at least three complete cold/warm pairs with contiguous iteration numbers. `--profiles` requires each named profile on each input machine. The audit includes file digests and emits `captures.csv` for a valid series. Every run contributes an overall row and eight phase rows. GPU pass means use the samples in which each pass ran. Missing values are blank. A complete capture may miss its performance goal and still pass validation.

The regression command accepts report JSON or directories containing `Mall-Report.json`. It compares two engine builds on the same workload, settings, adapter, machine and cache state, with phase-level deltas. Both sides must have the same groups after optional `--profile`, `--machine` and `--cache` filters. It rejects partial or ambiguous runs. Limits are optional. FPS and P99 limits specify relative changes in percent. The hitch limit is an absolute count per warm run. Use `--out file.json` to retain the diff. Exit codes are 0 for success, 1 for failed checks or limits, and 2 for invalid inputs.

### Check image quality across two builds

Capture the same native profile on each revision. Save the folders separately. These commands use the High profile. In the portable package, run `.\node.exe run.mjs` and `.\node.exe visual-regression.mjs` from the extracted directory.

```sh
node example/mall/run.mjs parity --profile nativeReference --out view-before
# Switch to the candidate build, keeping view-before intact.
node example/mall/run.mjs parity --profile nativeReference --out view-after
node example/mall/visual-regression.mjs view-before view-after --out diff.json --html diff.html
```

Run the comparison from a checkout or package containing the visual regression tool. It accepts the original v1.0 `parity.json` and native PNGs. Use the same adapter and backend for engine comparisons. Every PNG must match its stored RGBA digest. Workload, resolution, native profile and timestamps must agree. Coverage includes the three emergency lighting poses and both views of the final phase. Custom times are also checked. Missing any of the eleven reference times leaves the comparison incomplete.

For every image the mean absolute RGB error must be below 1 on an 8-bit scale and fewer than 1% of pixels may differ by more than 8 in any RGB channel. Visibility and submitted triangles are reported alongside image error. The optional standalone HTML stores both lossless pixel buffers and supports a wipe, a threshold view and zoom at peak error. Exit codes are 0 for a complete pass, 1 for incomplete coverage or a visual regression and 2 for an invalid capture or command. Browser exports identify the same application build across throughput, presented and sustained runs.

## Agent interface

```sh
node example/mall/run.mjs agent example/mall/tests/escape.jsonl --profile nativeStandard
node example/mall/run.mjs agent --profile nativeStandard
```

The second command reads one JSON object per line from stdin. Every line returns a state or a structured error on stdout. Input uses 60 Hz steps and the same walk, collision, elevator and puzzle logic as the interactive game. No display or native dependencies are needed.

```jsonl
{"id":"observe","frames":0}
{"id":"move","input":{"forward":1,"sprint":true},"frames":38}
{"id":"approach","follow":true,"frames":180}
{"id":"use","press":"KeyE"}
{"id":"reset","reset":true,"frames":0}
```

`frames` accepts 0–3600. `press` is a single keyboard edge. `forward` and `strafe` are signed movement axes. `turn` and `pitch` are radians per tick. `follow` follows the objective using the engine's navigation graph, stopping at an interaction or a modal panel. It never teleports or solves the PIN. Observations expose position, yaw, pitch, floor, objective, prompt, panel, guidance, light, stage, held item state, active bodies and contacts. See [the full scripted route](tests/escape.jsonl) for a reproducible walkthrough.

## Reference policy

[contract.json](contract.json) describes visual requirements and units. [reference.ts](reference.ts) pins the seed, cameras, timings and presets. [reference.lock.json](reference.lock.json) records SHA-256 digests for the generators, motion, sound, geometry, both original raster atlases and the physics dependency version. Text hashes use LF. The renderer and runner have a separate fingerprint so engine revisions can be evaluated against the same content. The HTML and native binaries have independent build hashes.

The artwork is generated by [art/bake.mjs](art/bake.mjs) with `npm ci --prefix example/mall/art`. Normal builds use the checked-in rasters. Rebuilding with different fonts may change the output. Preserve v1.0 and assign a new workload version when changing its content, camera, quality or event contract. CI tests validate the frozen inputs, physical travel, deterministic replay, inventory, full agent route, profiler and comparison guard.
