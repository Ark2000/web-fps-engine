import type { Caps } from './Caps'

export interface QualityTier {
  name: string
  dpr: number
  maxPixels: number
  msaa: 0 | 2 | 4
  aa: 'none' | 'fxaa'
  bloomLevels: number
  ao: 'off' | 'half' | 'full'
  shadowSize: number
  [extra: string]: unknown
}

export const DEFAULT_TIERS: Record<string, QualityTier> = {
  low: {
    name: 'low',
    dpr: 1,
    maxPixels: 921_600, // 1280x720
    msaa: 0,
    aa: 'none',
    bloomLevels: 3,
    ao: 'off',
    shadowSize: 1024,
  },
  medium: {
    name: 'medium',
    dpr: 1.25,
    maxPixels: 1_536_000,
    msaa: 0,
    aa: 'fxaa',
    bloomLevels: 4,
    ao: 'half',
    shadowSize: 1536,
  },
  high: {
    name: 'high',
    dpr: 1.5,
    maxPixels: 2_073_600, // 1920x1080
    msaa: 4,
    aa: 'none',
    bloomLevels: 5,
    ao: 'half',
    shadowSize: 2048,
  },
  ultra: {
    name: 'ultra',
    dpr: 2,
    maxPixels: 3_686_400, // 2560x1440
    msaa: 4,
    aa: 'none',
    bloomLevels: 6,
    ao: 'full',
    shadowSize: 4096,
  },
}

export function pickDefaultTier(caps: Caps, tiers: Record<string, QualityTier>): string {
  const names = Object.keys(tiers)
  const pick = (preferred: string) => (tiers[preferred] ? preferred : names[0])
  if (caps.software || caps.touch) return pick('low')
  if (caps.integrated || caps.cores <= 4 || caps.memoryGB <= 4) return pick('medium')
  return pick('high')
}
