/**
 * SaveStore: versioned localStorage wrapper with migrations and a memory-only fallback.
 *
 * Stored envelope: `{ "v": version, "t": epochMs, "d": data }`. A raw value without the envelope (a legacy
 * save written before the engine) is treated as version 0, so `migrate[0]` can lift it.
 * `migrate[n]` converts data from version n to n + 1; the chain runs until `version`.
 *
 * Safe without a DOM: when `localStorage` is missing, throws on access (sandboxed opaque iframe), or rejects
 * writes (quota, private mode), the store keeps working in memory and `persistent` is false.
 */
export interface StorageLike {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}
export interface SaveStoreOptions<T> {
    /** Storage backend (default `localStorage` when usable). `null` forces memory-only. */
    storage?: StorageLike | null;
    /** Called once when the store falls back to memory (show "progress won't be kept"). */
    onFallback?: (reason: unknown) => void;
    /** Reject loaded data that fails this check (returns null instead). */
    validate?: (v: unknown) => v is T;
}
export declare class SaveStore<T> {
    readonly key: string;
    readonly version: number;
    private readonly migrate;
    private storage;
    private _persistent;
    private readonly onFallback?;
    private readonly validate?;
    private notified;
    private stopAuto;
    constructor(key: string, version: number, migrate?: Record<number, (old: any) => any>, o?: SaveStoreOptions<T>);
    /** False when saves only live in memory for this session. */
    get persistent(): boolean;
    /** Load and migrate. Returns null when absent, unreadable, from a newer version, or unmigratable. */
    load(): T | null;
    /** Persist. Returns false when the write had to go to memory (quota / storage disabled). */
    save(v: T): boolean;
    clear(): void;
    /** Timestamp of the stored save (ms), or null. */
    savedAt(): number | null;
    /**
     * Save `get()` every `everySec` seconds and on `pagehide` / tab hidden. `get` may return null/undefined to
     * skip (e.g. on the title screen). Returns a stop function; calling again replaces the previous autosave.
     */
    autosave(get: () => T | null | undefined, everySec: number): () => void;
    private fallback;
}
