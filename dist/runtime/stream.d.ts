import { type SceneWriter, type Point } from './scene';
/** Four 64-lane workgroups per 16 KiB page. The prefix is permanent and holds moving objects first. */
export declare const PAGE = 256;
export interface Page {
    ids: Uint32Array;
    center: Point;
    bound: number;
    range: number;
    slot: number;
    last: number;
    pending: boolean;
}
export interface DecodedPage {
    index: number;
    values: Float32Array<ArrayBuffer>;
    ms: number;
}
export interface PageSource {
    decode(index: number, ids: Uint32Array, done: (result: DecodedPage) => void): void;
    dispose(): void;
}
export declare function gather(data: Float32Array, ids: Uint32Array, out: Float32Array): void;
export declare class Residency {
    readonly scene: SceneWriter;
    readonly pages: Page[];
    readonly pinned: Uint32Array;
    readonly moving: Uint32Array;
    readonly positions: Int32Array;
    readonly capacity: number;
    readonly groups: Uint32Array<ArrayBuffer>;
    readonly initial: Float32Array<ArrayBuffer>;
    private readonly slots;
    private readonly available;
    private readonly decoded;
    private readonly staging;
    private readonly fresh;
    private frame;
    private jobs;
    private workerMs;
    private readonly candidates;
    private readonly active;
    private readonly rank;
    private source?;
    readonly origin: number;
    readonly movingData: Float32Array<ArrayBuffer>;
    constructor(scene: SceneWriter, pageLimit: number);
    /** Prefetch only immutable pages. Moving instances never enter a worker snapshot. */
    attach(source: PageSource): void;
    private accept;
    update(eye: Point, upload: (byteOffset: number, data: Float32Array<ArrayBuffer>, count: number) => void, forecast?: Point): {
        blocks: number;
        candidates: number;
        bytes: number;
        sent: number;
        evicted: number;
        missed: number;
        pending: number;
        decodeMs: number;
        workerDecodeMs: number;
        uploadMs: number;
        visibilityMs: number;
        resident: number;
    };
    track(id: number): void;
    dispose(): void;
}
