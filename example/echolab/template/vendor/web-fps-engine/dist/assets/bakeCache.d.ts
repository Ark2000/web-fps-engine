/**
 * IndexedDB cache for bake results, keyed `game:key:buildHash`.
 *
 * Every failure path is a silent no-op: `file://` in Chrome has IndexedDB, a sandboxed opaque-origin
 * iframe does not (opening throws `SecurityError`), private modes may refuse writes. Values are stored via
 * structured clone, so `ImageData`, `ArrayBuffer`, typed arrays and plain objects of those all work.
 */
export interface BakeCacheOptions {
    game: string;
    build: string;
    /** Disable entirely (always miss). */
    disabled?: boolean;
    /** Delete entries of this game from other builds once the DB opens (default true). */
    prune?: boolean;
}
export declare class BakeCache {
    readonly game: string;
    readonly build: string;
    private db;
    private readonly disabled;
    private readonly prune;
    /** Whether the last open succeeded. `null` until tried. */
    available: boolean | null;
    constructor(o: BakeCacheOptions);
    key(key: string): string;
    get<T>(key: string): Promise<T | undefined>;
    /** Store a value. The structured clone happens synchronously, so the caller may transfer buffers afterwards. */
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
    /** Remove every entry of this game (all builds). */
    clear(): Promise<void>;
    close(): void;
    private open;
    private sweep;
}
