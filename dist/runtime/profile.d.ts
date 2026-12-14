import type { GpuSample } from './counters';
import type { Submission } from './renderer';
declare const columns: readonly ["frameMs", "mainMs", "simulationMs", "visibilityMs", "preparationMs", "gpuMs", "draws", "nonEmptyDraws", "switches", "passes", "computePasses", "candidates", "visible", "culled", "triangles", "earlyDepthTriangles", "shadowTriangles", "lod", "activeBodies", "contacts", "physicsMs", "pending", "decodeMs", "workerDecodeMs", "uploadMs", "uploadBytes", "pagesIn", "evictions", "residentPages", "missingInstances", "processBytes", "heapBytes", "audioVoices", "audioMs", "readbackWaitMs"];
export type Metric = (typeof columns)[number];
export interface Distribution {
    mean: number;
    p50: number;
    p95: number;
    p99: number;
    p999: number;
    max: number;
    samples: number;
}
export interface CaptureSummary {
    frames: number;
    elapsedMs: number;
    fps: number;
    over50ms: number;
    metrics: Record<Metric, Distribution | null>;
    gpuPassMs: Record<string, Distribution> | null;
}
export declare function distribution(data: Float64Array): Distribution | null;
export interface FrameInfo {
    frameMs: number;
    /** Wall time spent awaiting GPU readbacks in this interval, including host scheduling. */
    readbackWaitMs?: number;
    mainMs: number;
    simulationMs: number;
    physicsMs: number;
    activeBodies: number;
    contacts: number;
    audioVoices: number | null;
    audioMs: number | null;
    processBytes: number | null;
    heapBytes: number | null;
}
export declare class FrameTrace {
    private data;
    private gpuPasses;
    count: number;
    record(host: FrameInfo, submission: Submission, gpu: GpuSample): void;
    summarize(start?: number, end?: number): CaptureSummary;
    export(): {
        columns: string[];
        frames: (number | null)[][];
    };
}
export {};
