/**
 * Quick performance check: a few seconds of real frames per scenario instead of a minute-long benchmark.
 *
 * Runs in the page. Each scenario is applied, the first frames after the change are timed (a long first
 * frame means shader/pipeline compilation or resource upload), then frame intervals are sampled for a
 * short window. At the end the first scenario is revisited so resource counts can be compared (growth
 * without a scene change suggests a leak). The result lists numbers per scenario plus plain issues.
 *
 * Short windows are enough to expose the problems that matter during iteration: missed frame budget,
 * jank, switch stalls and leaks. Use a long benchmark only to compare two versions within a few percent.
 */
export interface PerfScenario {
    name: string;
    /** Switch the game into this scenario. May return a promise. */
    apply: () => unknown;
}
export interface PerfBudget {
    /** Target frame time in ms. Default 1000/60. */
    frameMs?: number;
    /** A first frame after a switch longer than this is reported as a stall. Default 250. */
    stallMs?: number;
    /** Share of frames over twice the budget that counts as jank. Default 0.05. */
    jankRatio?: number;
}
export interface PerfOptions {
    /** Sample window per scenario in ms. Default 1000. */
    sampleMs?: number;
    /** Extra frames skipped after the switch has settled, before sampling. Default 0. */
    settleFrames?: number;
    budget?: PerfBudget;
    /** three.js renderer, read for draw calls, triangles and resource counts. */
    renderer?: {
        info?: {
            render?: {
                drawCalls?: number;
                calls?: number;
                triangles?: number;
            };
            memory?: {
                geometries?: number;
                textures?: number;
            };
        };
    };
    /** Engine `Stats`; when given, CPU time per frame is read from it. */
    stats?: {
        snapshot(window?: number): {
            cpuAvg: number;
        };
    };
    /** Revisit the first scenario at the end to compare resource counts. Default true. */
    revisit?: boolean;
    /** Called with each finished sample, e.g. for live logging. */
    onSample?: (s: PerfSample) => void;
}
export interface PerfSample {
    name: string;
    /** Time from applying the scenario until frames stop freezing, in ms. */
    switchMs: number;
    frames: number;
    fps: number;
    p50: number;
    p95: number;
    max: number;
    /** Frames longer than twice the budget. */
    longFrames: number;
    cpuMs?: number;
    draws?: number;
    triangles?: number;
    geometries?: number;
    textures?: number;
}
export interface PerfIssue {
    scenario: string;
    kind: 'slow' | 'jank' | 'stall' | 'leak';
    message: string;
}
export interface PerfReport {
    samples: PerfSample[];
    issues: PerfIssue[];
    totalMs: number;
    budget: Required<PerfBudget>;
}
/** Sample frame intervals for `durationMs` of real animation frames. */
export declare function sampleFrames(durationMs: number, opts?: Pick<PerfOptions, 'renderer' | 'stats' | 'budget'>): Promise<Omit<PerfSample, 'name' | 'switchMs'>>;
/** Run every scenario briefly and report numbers plus issues against the budget. */
export declare function quickPerf(scenarios: PerfScenario[], opts?: PerfOptions): Promise<PerfReport>;
/** One line per sample and per issue, for terminals and CI logs. */
export declare function formatPerf(r: PerfReport): string;
