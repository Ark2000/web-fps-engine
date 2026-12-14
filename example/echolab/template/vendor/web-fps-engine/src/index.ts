// Core
export { Engine, type EngineOptions, type System } from './core/Engine'
export { Loop, type LoopOptions } from './core/Loop'
export { probeCaps, type Caps, type HdrFormat, type RenderBackend } from './core/Caps'
export { DEFAULT_TIERS, pickDefaultTier, type QualityTier } from './core/Quality'
export { Stats, type FrameSnapshot } from './core/Stats'
export { ContextGuard, type ContextHandlers, type ContextLostInfo } from './core/ContextGuard'
export { scratch } from './core/scratch'
export { PI, TAU, HALF_PI, clamp, mix, damp, ease, wrapAngle, createRng, createLcg, type Rng } from './core/rng'

// Rendering (WebGPU-first + TSL, auto-fallback WebGL2)
export {
  RenderPipeline,
  type RenderPipelineOptions,
  type GradeContext,
  type GradeNodeBuilder,
  type BloomConfig,
  type AOConfig,
} from './render/RenderPipeline'
export {
  AutoExposure,
  measureLuminance,
  type AutoExposureOptions,
  type AutoExposureSnapshot,
  type ExposureReading,
} from './render/AutoExposure'
export { DynamicResolution, type DynamicResolutionOptions } from './render/DynamicResolution'
export { FastBloomNode, fastBloom, type FastBloomOptions } from './render/FastBloomNode'
export {
  PlanarReflection,
  planarReflectionNode,
  type PlanarReflectionOptions,
  type ReflectionNodeOptions,
} from './render/PlanarReflection'
export {
  LiveMonitor,
  PoseHistory,
  createMonitorMaterial,
  type LiveMonitorOptions,
  type PoseSample,
  type MonitorMaterialOptions,
} from './render/LiveMonitor'
export { InstancePool, type InstancePoolOptions, type InstanceHandle } from './render/InstancePool'
export { ParticlePool, type ParticlePoolOptions } from './render/Particles'
export {
  acesFilm,
  linearToSrgb,
  hash12,
  triangularDither,
  filmGrain,
  vignette,
  wfeOpticalGrade,
  buildDefaultGradeNode,
} from './render/chunks/tsl'

// World & Controller
export {
  SpatialWorld,
  MASK_SOLID,
  MASK_SIGHT,
  MASK_DOOR,
  MASK_PHYSICS,
  MASK_ALL,
  type Collider,
  type ColliderSpec,
  type RayHit,
  type Interactable,
  type SpatialWorldOptions,
  type Vec3Like,
} from './world/SpatialWorld'
export {
  FirstPersonController,
  type MoveInput,
  type ControllerTune,
  type ControllerState,
} from './world/FirstPersonController'

// Assets
export { AssetManager, type AssetManagerOptions, type TextureOptions, type AssetMemory } from './assets/AssetManager'
export { Payload, decodeBase64Sliced, guessMime, type Manifest, type ManifestEntry, type PayloadOptions } from './assets/payload'
export { BakeHost, collectTransfers, type BakeHostOptions, type BakeFallback, type BakeJob, type BakeJobs } from './assets/BakeHost'
export { BakeCache, type BakeCacheOptions } from './assets/bakeCache'

// Audio
export {
  AudioEngine,
  type AudioEngineOptions,
  type BusName,
  type ChannelBus,
  type PlayOptions,
  type VoiceHandle,
  type LoopHandle,
} from './audio/AudioEngine'
export { createImpulse, fillImpulse, mulberry32, type ImpulseOptions, type EarlyReflections } from './audio/impulse'
export { VoiceQueue, type VoiceLine, type VoicePlayback, type CaptionCallback, type VoiceQueueOptions } from './audio/VoiceQueue'

// UI, Input, I18n, Save
export { Input, type InputOptions, type LookRates, type ActionBinding, type LockState } from './ui/Input'
export { TouchPad, type TouchPadOptions } from './ui/TouchPad'
export * from './ui/index'
export { SaveStore, type SaveStoreOptions, type StorageLike } from './save/SaveStore'

// Scene, Lighting, Motion, Items, Procedural Resource Library (WFE v0.2)
export * from './scene/index'
export * from './lighting/index'
export * from './motion/index'
export * from './items/index'
export * from './library/index'
