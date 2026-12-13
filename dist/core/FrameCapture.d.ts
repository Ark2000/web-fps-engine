export interface MeasuredFrame {
    /** Unclamped callback interval, CPU submission time, total draws and triangles for all passes. */
    interval: number;
    submit: number;
    draws: number;
    triangles: number;
}
/**
 * Fixed length benchmark capture. The interval observed on callback N+1 belongs to
 * frame N. Prime at the first measured submission and flush with the next interval
 * after the final submission. Never use simulation time as a performance metric.
 */
export declare class FrameCapture {
    readonly capacity: number;
    readonly intervals: Float64Array;
    readonly cpu: Float64Array;
    readonly calls: Float64Array;
    readonly triangles: Float64Array;
    private head;
    private primed;
    constructor(capacity: number);
    get count(): number;
    get complete(): boolean;
    /** Call after tab suspension to skip the interrupted interval, retaining finished samples. */
    interrupt(): void;
    record(frame: MeasuredFrame): boolean;
    report(includeTrace?: boolean): {
        frames: number;
        fps: number;
        intervalMs: {
            mean: number;
            p50: number;
            p95: number;
            p99: number;
            peak: number;
        };
        submitMs: {
            mean: number;
            p50: number;
            p95: number;
            p99: number;
            peak: number;
        };
        draws: {
            mean: number;
            p50: number;
            p95: number;
            p99: number;
            peak: number;
        };
        triangles: {
            mean: number;
            p50: number;
            p95: number;
            p99: number;
            peak: number;
        };
        over33ms: number;
        over50ms: number;
        trace: number[][] | undefined;
    };
}
