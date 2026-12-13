import { clamp, ease, mix } from '../../src/core/rng'
import type { Point } from '../../src/runtime/scene'
import type { RendererOptions } from '../../src/runtime/renderer'

export const VERSION = 'Mall Benchmark v1.0'
export const SEED = 0x20080601
export const STOREY = 6
export const THRESHOLDS = {
  nativeReference: { runtime: 'native', tier: 'high', width: 1920, height: 1080, fps: 120, p99: 10, memoryMiB: 3072 },
  nativeExtreme: { runtime: 'native', tier: 'extreme', width: 2560, height: 1440, fps: 60, p99: 20, memoryMiB: 6144 },
  nativeStandard: { runtime: 'native', tier: 'standard', width: 1280, height: 720, fps: 60, p99: 22, memoryMiB: null },
  webCompatible: { runtime: 'web', tier: 'standard', width: 1280, height: 720, fps: 60, p99: 22, memoryMiB: null },
  webHigh: { runtime: 'web', tier: 'high', width: 1920, height: 1080, fps: 60, p99: 20, memoryMiB: null },
  mobile: { runtime: 'web', tier: 'standard', width: 1280, height: 720, fps: 30, p99: 40, memoryMiB: 1024 },
  mobileFlagship: { runtime: 'web', tier: 'standard', width: 1280, height: 720, fps: 60, p99: 22, memoryMiB: 1024 },
} as const
export type Profile = keyof typeof THRESHOLDS
export const LEVELS = {
  standard: {
    objects: 50000,
    triangles: 10e6,
    meshes: 300,
    materials: 80,
    textures: 200,
    lights: 300,
    audio: 32,
    animated: 50,
    bodies: 50,
    shadows: 1024,
    reflectionSteps: 0,
    lod: 32,
    residency: 896,
  },
  high: {
    objects: 150000,
    triangles: 30e6,
    meshes: 800,
    materials: 200,
    textures: 600,
    lights: 1000,
    audio: 64,
    animated: 200,
    bodies: 300,
    shadows: 2048,
    reflectionSteps: 10,
    lod: 21,
    residency: 1024,
  },
  extreme: {
    objects: 500000,
    triangles: 100e6,
    meshes: 2000,
    materials: 500,
    textures: 1500,
    lights: 3000,
    audio: 128,
    animated: 1000,
    bodies: 1000,
    shadows: 3072,
    reflectionSteps: 18,
    lod: 15,
    residency: 1792,
  },
} as const
export type Tier = keyof typeof LEVELS
export function renderOptions(
  profile: Profile,
  output: GPUTextureFormat = 'rgba8unorm',
  occlusion = true,
): RendererOptions {
  const { tier, width, height } = THRESHOLDS[profile]
  const quality = LEVELS[tier]
  return {
    width,
    height,
    output,
    shadowSize: quality.shadows,
    lodPixels: quality.lod,
    pageLimit: quality.residency,
    reflectionSteps: quality.reflectionSteps,
    lightsPerCluster: tier === 'standard' ? 6 : tier === 'high' ? 12 : 20,
    occlusion,
    grid: { min: [-102, -12, -78], max: [102, 36, 78], step: [6, 6, 6] },
  }
}
export const LIGHTING = ['business', 'closing', 'emergency', 'blackout', 'malfunction'] as const
export type Lighting = (typeof LIGHTING)[number]
export interface View {
  eye: Point
  look: Point
  light: Lighting
  torch: boolean
  fov: number
  /** Height of the central east lift. */
  lift: number
}
export const PHASES = [
  ['B01', 'Atrium panorama'],
  ['B02', 'Shopping galleries'],
  ['B03', 'Market aisles'],
  ['B04', 'Glass & mirrors'],
  ['B05', 'Emergency grid'],
  ['B06', 'Express elevator'],
  ['B07', 'Shelf collapse'],
  ['B08', 'Return to atrium'],
] as const
export const PHASE_SECONDS = 20
export const DURATION = PHASES.length * PHASE_SECONDS
export const TICK_HZ = 60
export const COLLAPSE = 122
export const levelName = (level: number) => (level < 0 ? 'B' + -level : level + 1 + 'F')
export const phaseAt = (seconds: number) => Math.floor(clamp(seconds / PHASE_SECONDS, 0, PHASES.length - 1))
export function liftAt(seconds: number) {
  return 24 - 30 * ease((seconds - 103) / 14)
}
export function lightingAt(seconds: number): Lighting {
  if (seconds < 80 || seconds >= 140) return 'business'
  if (seconds < 84) return 'closing'
  if (seconds < 92) return 'emergency'
  if (seconds < 96) return 'blackout'
  if (seconds < 100) return 'malfunction'
  if (seconds < 120) return 'business'
  return seconds < 122 ? 'closing' : seconds < 125 ? 'malfunction' : 'emergency'
}
const between = (a: Point, b: Point, t: number): Point => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]

/** Shot cuts are intentional. Poses are sampled from elapsed seconds, never frame count. */
export function cameraAt(seconds: number): View {
  if (!Number.isFinite(seconds)) throw new RangeError('Expected finite replay time')
  const time = clamp(seconds, 0, DURATION),
    phase = phaseAt(time),
    t = time / 20 - phase
  const lift = liftAt(time),
    light = lightingAt(time)
  let eye: Point, look: Point
  let fov = 67
  switch (phase) {
    case 0: {
      const a = t * Math.PI * 2 - 0.86
      eye = [mix(-21, 21, ease(t)), 26.12, 18.31]
      look = [eye[0] - 28 * Math.sin(a), 14.2 + Math.sin(t * Math.PI) * 7, eye[2] - 28 * Math.cos(a)]
      fov = 72
      break
    }
    case 1: {
      eye = between([-58, 7.68, -22.2], [58, 7.68, -22.2], t)
      look = [eye[0] + 9, 7.9, -22.2 + Math.sin(t * 4 * Math.PI) * 7]
      break
    }
    case 2: {
      // A straight aisle, a clear cross aisle, then the return between end caps.
      const k = t * 2.5
      eye =
        k < 1
          ? [-17.5, -4.42, mix(23, -2, k)]
          : k < 1.5
            ? [mix(-17.5, -7.5, 2 * (k - 1)), -4.42, -2]
            : [-7.5, -4.42, mix(-2, 23, k - 1.5)]
      const a = Math.PI * ease((k - 0.82) / 0.86) + Math.sin(t * Math.PI * 6) * 0.45
      look = [eye[0] + 4 * Math.sin(a), -4.73, eye[2] - 4 * Math.cos(a)]
      break
    }
    case 3: {
      eye = [mix(-26, 25, t), 7.56, 23.85 + 0.79 * Math.sin(4 * Math.PI * t)]
      look = [eye[0] + 5 * Math.cos(3 * Math.PI * t), 7.87, 29.5]
      fov = 61
      break
    }
    case 4: {
      eye = [mix(-4, 4, ease(t)), 19.68, -24 - 18 * Math.sin(t * Math.PI)]
      look = [7.5 * Math.sin(t * Math.PI * 4), 19.94, eye[2] - 6]
      break
    }
    case 5: {
      eye = [42.18 + 5 * (1 - ease(t / 0.14)) + 6 * ease((t - 0.86) / 0.14), lift + 1.68, 0]
      look = [eye[0] - 13, eye[1] - 3 + 6 * t, Math.sin(t * Math.PI * 2) * 10]
      fov = 73
      break
    }
    case 6: {
      eye = [mix(-4.2, 4.2, ease(t)), -4.5 - 0.79 * Math.sin(Math.PI * t), 31.4]
      look = [eye[0] * 0.3, -4.82 - 0.85 * ease(t * 1.8), 26.4]
      fov = 62
      break
    }
    default: {
      if (t < 0.65) {
        const k = t / 0.65
        eye = [mix(-24, 22, k), 1.65, 12 + Math.sin(k * Math.PI) * 3]
        look = [eye[0] * 0.3, 6.7 + 7 * Math.sin(k * Math.PI), -4]
        fov = 71
      } else {
        const k = ease((t - 0.65) / 0.35)
        const opening = cameraAt(0)
        eye = between([-6, 26.12, 18.31], opening.eye, k)
        look = between([0, 9, -9], opening.look, k)
        fov = opening.fov
      }
    }
  }
  return { eye, look, light, lift, torch: phase === 6 || light === 'blackout' || light === 'malfunction', fov }
}
