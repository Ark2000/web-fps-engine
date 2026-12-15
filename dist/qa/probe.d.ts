/**
 * QA probe: exposes `window.__wfe` in test builds only.
 *
 * `wfe build` defines `__TEST__` (`true` for `--test`, `false` otherwise); with `false` the whole body is dead
 * code and esbuild drops it. Without any define (library consumers not using `wfe build`) the probe stays off.
 *
 * Games attach their own QA object under `__wfe.game` (`installProbe({ engine, assets, game: QA })`, or later
 * via `probe.game = …`), so existing scripts keep working through a one-line shim (`window.QA = __wfe.game`).
 */
/** Structural views of engine objects, so this module has no runtime imports. */
export interface ProbeContext {
    engine?: {
        stats?: unknown;
        renderer?: {
            info?: unknown;
        };
        tier?: unknown;
        caps?: unknown;
    } & Record<string, unknown>;
    stats?: unknown;
    assets?: {
        memory: unknown;
    } & Record<string, unknown>;
    pipe?: {
        debug?: string;
        info?: unknown;
    } & Record<string, unknown>;
    audio?: unknown;
    game?: unknown;
    [k: string]: unknown;
}
export interface WfeProbe {
    readonly version: 1;
    readonly stats: unknown;
    readonly marks: {
        name: string;
        t: number;
    }[];
    readonly assets: unknown;
    readonly renderer: unknown;
    engine: unknown;
    pipe: unknown;
    audio: unknown;
    game: unknown;
    /** Free-form counters games can bump (`__wfe.counters.puzzles++`). */
    counters: Record<string, number>;
    /** Set by the game when the first interactive frame is shown. */
    ready: boolean;
    /** Arbitrary extra context. */
    ctx: ProbeContext;
}
export declare function installProbe(ctx: ProbeContext): WfeProbe | undefined;
/** Mark the game as interactive (no-op outside test builds). */
export declare function probeReady(): void;
export { quickPerf, sampleFrames, formatPerf } from './perf';
export type { PerfScenario, PerfBudget, PerfOptions, PerfSample, PerfIssue, PerfReport } from './perf';
