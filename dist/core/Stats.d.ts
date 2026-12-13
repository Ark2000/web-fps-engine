export interface FrameSnapshot {
    fps: number;
    p50: number;
    p95: number;
    p99: number;
    max: number;
    hitches: number;
    cpuAvg: number;
    draws: number;
    tris: number;
    samples: number;
}
/**
 * Fixed-capacity ring buffer for frame telemetry.
 * Zero allocations during record(); scratch sort buffer allocated once.
 */
export declare class Stats {
    private readonly cap;
    private readonly dtBuf;
    private readonly cpuBuf;
    private readonly scratch;
    private head;
    private count;
    private hitchCount;
    draws: number;
    tris: number;
    readonly current: FrameSnapshot;
    constructor(capacity?: number);
    record(dtMs: number, cpuMs: number, draws: number, tris: number): void;
    reset(): void;
    /** Compute percentiles over the last `window` frames (default all recorded). */
    snapshot(window?: number): FrameSnapshot;
}
