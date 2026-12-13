# web-fps-engine

High-performance WebGL2 first-person puzzle & exploration game framework built for single-file offline HTML delivery and AI-assisted game authoring.

## Features

- **Streamed single-file offline payload (`wfe build`)**: places game JS before inert `<script type="application/wfe-asset">` blocks; decodes Base64 off-thread in Blob Workers, moves bytes to Blob storage, and removes DOM nodes immediately so Base64 never bloats V8 heap.
- **Off-thread procedural bakes (`BakeHost` + `BakeCache`)**: executes pure typed-array procedural textures in a worker pool with IndexedDB caching and 8 ms time-sliced main-thread fallback.
- **High-performance WebGL2 `RenderPipeline`**: probed `R11F_G11F_B10F` / `RGBA16F` HDR targets, tiered AA (`none` / `FXAA` / `4× MSAA`), 13-tap/tent `BloomPass`, half-resolution bilateral `AOPass`, `AlphaPrepass` for cutout foliage overdraw elimination, quantised p95 `DynamicResolution`, and automatic `ContextGuard` GPU context-loss recovery.
- **Zero-allocation spatial & instancing primitives**: `InstancePool` (arbitrary capacity, no 32-bit bitmask bugs, union frustum culling, dirty-span uploads), `SpatialWorld` (uniform grid AABB + rotated OBB collision, slab raycast/LOS, analytic interactable picking), and `FirstPersonController`.
- **Optional DOM-free plugins**: `web-fps-engine/physics` (`PhysicsWorld`) and `web-fps-engine/ai` (`NavGraph`, `Senses`, `StalkerAI`, `Director`) runnable directly in Node unit tests.
- **Unified CLI (`wfe`)**: `wfe build`, `wfe subset` (HarfBuzz WASM / fontTools CJK font subsetting), `wfe pack` (glTF-Transform + Meshopt + WebP), `wfe serve`, and `wfe qa <bench|compare|offline|contextloss>`.

## Installation from Game Repositories

```json
{
  "dependencies": {
    "three": "0.187.0",
    "web-fps-engine": "github:Ark2000/web-fps-engine#v0.1.0"
  }
}
```
