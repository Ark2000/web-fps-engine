import { Resources } from './device';
import { type SceneWriter } from './scene';
export declare const DRAW_SLOTS: number;
export declare const COUNTERS: number;
export interface GpuSample {
    gpuMs: number | null;
    passes: Record<string, number> | null;
    visible: number;
    triangles: number;
    earlyDepthTriangles: number;
    shadowTriangles: number;
    nonEmptyDraws: number;
    lod: number;
}
/** A bit per indirect topology. Only fully opaque lists can be drawn without testing alpha.
 * Masked profiles can also appear in the reduced topology. Mesh and material identities
 * are fixed at scene compilation, even for transforms that move between pages. */
export declare function solidDepthMask(scene: SceneWriter): number;
/** All passes share the indirect lists. Count depth submissions again without
 * counting the underlying scene instance twice. */
export declare function drawTotals(counts: Uint32Array, depthMask: number, directTriangles: number, directDraws: number): {
    visible: number;
    triangles: number;
    earlyDepthTriangles: number;
    shadowTriangles: number;
    nonEmptyDraws: number;
    lod: number;
};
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
    submit(encoder: GPUCommandEncoder, indirect: GPUBuffer, directTriangles: number, directDraws: number, depthMask: number): Promise<GpuSample>;
    dispose(): void;
}
