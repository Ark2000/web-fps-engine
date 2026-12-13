import { Resources } from './device';
export declare const DRAW_SLOTS: number;
export declare const COUNTERS: number;
export interface GpuSample {
    gpuMs: number | null;
    passes: Record<string, number> | null;
    visible: number;
    triangles: number;
    shadowTriangles: number;
    nonEmptyDraws: number;
    lod: number;
}
/** GPU measurements come back after submission and are associated with the frame that issued them.
 * Each in-flight frame owns its own readback buffer. Never read a recycled slot or block the render thread. */
export declare class Counters {
    readonly resources: Resources;
    readonly timestamps: boolean;
    private readonly queries?;
    private readonly timings?;
    private readonly pool;
    private labels;
    constructor(resources: Resources, timestamps: boolean);
    begin(): void;
    time(label: string): {
        querySet: GPUQuerySet;
        beginningOfPassWriteIndex: number;
        endOfPassWriteIndex: number;
    } | undefined;
    submit(encoder: GPUCommandEncoder, indirect: GPUBuffer, directTriangles: number, directDraws: number): Promise<GpuSample>;
    dispose(): void;
}
