import type { Caps } from './Caps';
export interface QualityTier {
    name: string;
    dpr: number;
    maxPixels: number;
    msaa: 0 | 2 | 4;
    aa: 'none' | 'fxaa';
    bloomLevels: number;
    ao: 'off' | 'half' | 'full';
    shadowSize: number;
    [extra: string]: unknown;
}
export declare const DEFAULT_TIERS: Record<string, QualityTier>;
export declare function pickDefaultTier(caps: Caps, tiers: Record<string, QualityTier>): string;
