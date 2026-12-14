/**
 * BakeHost: runs pure typed-array procedural bakes in a pool of Blob Workers, with an IndexedDB cache and a
 * time-sliced main-thread fallback (8 ms slices) when workers cannot be created (CSP, sandbox).
 *
 * Worker source comes from the inert `<script type="application/wfe-bake" id="wfe-bake">` block that
 * `wfe build` emits for `bakeEntry`, or from `source`. The fallback runs the same functions: pass them as
 * `fallback` (typically `() => import('./bakes.js')`, which esbuild inlines into the single file).
 */
import { BakeCache } from './bakeCache';
import { collectTransfers, type BakeJobs } from './bakeProtocol';
export type { BakeJob, BakeJobs } from './bakeProtocol';
export type BakeFallback = BakeJobs | (() => Promise<BakeJobs | {
    default?: BakeJobs;
    [k: string]: unknown;
}>);
export interface BakeHostOptions {
    /** Worker script source. Default: text of `#wfe-bake` in the document. */
    source?: string;
    /** Pool size. Default `min(4, cores - 1)`, at least 1. */
    workers?: number;
    /** The same jobs, for the main-thread path. */
    fallback?: BakeFallback;
    /** Result cache. Pass `false` to disable, or `{ game, build }` to create one. */
    cache?: BakeCache | false | {
        game: string;
        build: string;
    };
    /** Main-thread slice budget in ms (default 8). */
    sliceMs?: number;
    /** Document to read the worker source from (default global `document`). */
    doc?: Document | null;
}
export declare class BakeHost {
    readonly cache: BakeCache | null;
    private source;
    private readonly poolSize;
    private readonly sliceMs;
    private readonly fallback;
    private fallbackJobs;
    private readonly slots;
    private readonly jobs;
    private seq;
    private broken;
    private mainChain;
    private readonly inflight;
    constructor(o?: BakeHostOptions);
    /** Where the next uncached job would run ('worker' until a worker actually fails to start). */
    get mode(): 'worker' | 'main' | 'none';
    /**
     * Run `job(params)`. With a `key`, the result is looked up in / written to the cache first
     * (`game:key:build`). Concurrent calls with the same key share one run.
     */
    run<T = unknown>(key: string | null, job: string, params: unknown, transfer?: Transferable[]): Promise<T>;
    /** Terminate all workers. Further jobs use the main-thread fallback. */
    dispose(): void;
    private canUseWorkers;
    private exec;
    private pickSlot;
    private spawn;
    private breakPool;
    private terminateWorkers;
    private loadFallback;
    /** Main-thread path: serialized, generators stepped in `sliceMs` slices. */
    private runMain;
}
export { collectTransfers };
