import type { Stats } from '../core/Stats';
export interface DynamicResolutionOptions {
    enabled?: boolean;
    targetMs?: number;
    steps?: readonly number[];
    window?: number;
    hysteresisSec?: number;
}
/**
 * Quantised dynamic resolution controller driven by p95 frame time.
 * Only switches between discrete scale steps to avoid render-target churn.
 */
export declare class DynamicResolution {
    enabled: boolean;
    private readonly targetMs;
    private readonly steps;
    private readonly windowSize;
    private readonly hysteresisSec;
    private stepIdx;
    private elapsed;
    private fastWindows;
    constructor(opts?: DynamicResolutionOptions);
    get scale(): number;
    reset(): void;
    /** Returns true when scale changed and render targets should resize. */
    update(dt: number, stats: Stats): boolean;
}
