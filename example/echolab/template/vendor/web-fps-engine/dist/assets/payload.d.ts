/**
 * Payload: the bridge between the single-file HTML and in-memory Blobs.
 *
 * Asset bytes ship as inert `<script type="application/wfe-asset" id="a:ID" data-mime="…">BASE64</script>`
 * blocks next to a `<script type="application/wfe-manifest">{…}</script>` index. On first request the
 * Base64 text is read, the DOM node is removed **immediately** (so neither the DOM nor V8 keeps the
 * string alive), the text is decoded off-thread in an inline Blob Worker and wrapped in a `Blob`
 * (bytes live in the browser's blob store, outside the JS heap).
 *
 * When Blob Workers are blocked (strict CSP, exotic sandboxes) decoding falls back to the main thread in
 * time slices so the loading bar keeps moving. Without a `document` (Node tests) only `register*` works.
 */
export interface ManifestEntry {
    mime: string;
    /** Decoded byte length. */
    bytes: number;
    /** Hex SHA-256 of the decoded bytes (optional, for verification). */
    sha?: string;
    /** 0 = title-screen art placed before the bundle; 1..n stream in after it. */
    prio?: number;
}
export interface Manifest {
    v: number;
    /** Game id (cache namespace). */
    id?: string;
    /** Build hash (cache invalidation). */
    build?: string;
    assets: Record<string, ManifestEntry>;
}
export interface PayloadOptions {
    /** Document to read from (default: global `document` when present). Pass `null` for DOM-free use. */
    doc?: Document | null;
    /** Try an inline Blob Worker for Base64 decoding (default true). */
    worker?: boolean;
    /** Main-thread fallback slice budget in ms (default 8). */
    sliceMs?: number;
}
/**
 * Decode Base64 on the main thread in slices of at most `sliceMs`.
 * Works on 4-char aligned chunks so `atob` never sees a partial quantum.
 */
export declare function decodeBase64Sliced(text: string, sliceMs?: number): Promise<ArrayBuffer>;
export declare class Payload {
    readonly manifest: Manifest;
    private readonly doc;
    private readonly useWorker;
    private readonly sliceMs;
    private readonly blobs;
    private readonly inflight;
    private readonly legacy;
    private readonly decoded;
    private readonly released;
    private worker;
    private workerUrl;
    private workerBroken;
    private seq;
    private readonly jobs;
    private pendingChars;
    private blobTotal;
    private domReady;
    constructor(o?: PayloadOptions);
    /** Characters of Base64 not yet decoded (DOM blocks + legacy strings + in-flight). */
    get base64Pending(): number;
    /** Bytes currently held in Blobs. */
    get blobBytes(): number;
    /** Every known asset id (manifest, registered, legacy). */
    ids(): string[];
    has(id: string): boolean;
    /** MIME type when known. */
    mime(id: string): string;
    /** Decoded byte size when known (manifest or Blob), else 0. */
    size(id: string): number;
    /** Register raw bytes (e.g. from `fetch` in dev, tests, or procedural output). */
    register(id: string, data: Blob | ArrayBuffer | ArrayBufferView, mime?: string): void;
    /**
     * Register a legacy `{ id: base64 }` map (e.g. `window.VOICES`, the old `PAYLOAD.files`) for gradual
     * migration. Strings are decoded lazily and the map entries are deleted as they are consumed, so the
     * caller should drop its own reference to the map right after this call.
     */
    registerBase64Map(map: Record<string, string>, mimes?: Record<string, string> | ((id: string) => string)): void;
    /** Resolve the Blob for an asset, decoding (once) if necessary. */
    get(id: string): Promise<Blob>;
    /** Drop the Blob and any undecoded source (asset never needed again). */
    release(id: string): void;
    /** Terminate the decode worker (decoding keeps working via the main-thread path). */
    dispose(): void;
    private readManifest;
    private findNode;
    private waitForDom;
    private load;
    private setBlob;
    private dropLegacy;
    private decode;
    private ensureWorker;
    private breakWorker;
}
/** Best-effort MIME from an id or filename extension. */
export declare function guessMime(name: string): string;
