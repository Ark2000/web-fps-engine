// Core
export { Engine, type EngineOptions, type System } from './core/Engine'
export { Loop, type LoopOptions } from './core/Loop'
export { probeCaps, type Caps, type HdrFormat } from './core/Caps'
export { DEFAULT_TIERS, pickDefaultTier, type QualityTier } from './core/Quality'
export { Stats, type FrameSnapshot } from './core/Stats'
export { ContextGuard, type ContextHandlers } from './core/ContextGuard'
export { scratch } from './core/scratch'
export { PI, TAU, HALF_PI, clamp, mix, damp, ease, wrapAngle, createRng, createLcg, type Rng } from './core/rng'

// Rendering
export { RenderPipeline, type RenderPipelineOptions, type CustomPass } from './render/RenderPipeline'
export { createHdrTarget, type HdrTargetOptions } from './render/HdrTarget'
export { DynamicResolution, type DynamicResolutionOptions } from './render/DynamicResolution'
export { createFullscreenPass, getFullscreenGeometry, getFullscreenCamera, type FullscreenPass } from './render/fullscreen'
export { InstancePool, type InstancePoolOptions, type InstanceHandle } from './render/InstancePool'
export { ParticlePool, type ParticlePoolOptions } from './render/Particles'
export { BloomPass, type BloomOptions } from './render/passes/BloomPass'
export { AOPass, type AOOptions, type AOMode, type AOBlur } from './render/passes/AOPass'
export { AlphaPrepass } from './render/passes/AlphaPrepass'
export { WFE_QUAD_VERT, WFE_COMMON_GLSL, expandWfeChunks } from './render/chunks/glsl'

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
export { Input, type InputOptions, type ActionBinding, type LockState } from './ui/Input'
export { TouchPad, type TouchPadOptions } from './ui/TouchPad'
export { OverlayManager, type OverlayOptions, type OverlayEntry, type OverlayManagerOptions } from './ui/OverlayManager'
export { I18n, type I18nOptions, type Dict, type Vars } from './ui/I18n'
export { SaveStore, type SaveStoreOptions, type StorageLike } from './save/SaveStore'
