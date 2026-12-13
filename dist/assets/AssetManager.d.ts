/**
 * AssetManager: typed access to the single-file payload.
 *
 * - Bytes come from `Payload` (Base64 → off-thread decode → Blob, DOM node evicted).
 * - Images decode off the main thread with `createImageBitmap`; after the GPU upload the bitmap is closed
 *   unless `keepCPU`, and `restoreGPU()` re-decodes from the Blob after a context loss.
 * - glTF loads lazily pull in three's `GLTFLoader` + `MeshoptDecoder`.
 * - Audio keeps the compressed Blob; PCM is decoded on demand and evicted LRU over `pcmBudgetMB`.
 * - Procedural bakes go through `BakeHost` (worker pool + IndexedDB cache).
 */
import * as THREE from 'three/webgpu';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Payload, type PayloadOptions } from './payload';
import { BakeHost, type BakeHostOptions } from './BakeHost';
export interface AssetManagerOptions {
    /** Existing payload (default: a new one reading the current document). */
    payload?: Payload | PayloadOptions;
    /** Bake worker pool size. Default `min(4, cores - 1)`. */
    workers?: number;
    /** Decoded PCM budget before LRU eviction (default 48 MB). */
    pcmBudgetMB?: number;
    /** Keep decoded ImageBitmaps after upload (default false: close them, re-decode on restore). */
    keepCPU?: boolean;
    /** Bake host or its options. `cache` defaults to `{ game: manifest.id, build: manifest.build }`. */
    bake?: BakeHost | BakeHostOptions;
    /** Meshopt decoder worker count for glTF (default 2, 0 = main thread). */
    meshoptWorkers?: number;
}
export interface TextureOptions {
    /** sRGB colour data (default true). Pass false for normal/roughness/data maps. */
    srgb?: boolean;
    /** RepeatWrapping on both axes (default false: clamp). */
    repeat?: boolean;
    /** Anisotropy (default 1). */
    aniso?: number;
    /** Flip vertically at decode time (default true, matching three's TextureLoader). */
    flipY?: boolean;
    /** Generate mipmaps (default true). */
    mipmaps?: boolean;
    /** Override the manager's `keepCPU` for this texture. */
    keepCPU?: boolean;
}
export interface AssetMemory {
    /** Base64 characters still waiting to be decoded. */
    base64Pending: number;
    /** Bytes held in Blobs (outside the JS heap). */
    blobBytes: number;
    /** Decoded PCM bytes held in AudioBuffers. */
    pcmBytes: number;
    /** Live textures tracked for `restoreGPU()`. */
    textureCount: number;
}
export declare class AssetManager {
    readonly payload: Payload;
    private readonly keepCPU;
    private readonly pcmBudget;
    private readonly meshoptWorkers;
    private readonly bakeOpt;
    private bakeHost;
    private readonly textures;
    private readonly live;
    private readonly liveById;
    private readonly releasePending;
    private readonly pcm;
    private readonly pcmInflight;
    private pcmTotal;
    private readonly gltfs;
    private gltfMods;
    private readonly fonts;
    constructor(o?: AssetManagerOptions);
    /** Memory snapshot (cheap; safe to poll from QA). */
    get memory(): AssetMemory;
    /** The bake host (created lazily). */
    get bakes(): BakeHost;
    /** Decode a set of assets to Blobs. Progress is weighted by decoded size when the manifest knows it. */
    preload(ids: readonly string[], onProgress?: (f: number) => void): Promise<void>;
    bytes(id: string): Promise<Blob>;
    arrayBuffer(id: string): Promise<ArrayBuffer>;
    text(id: string): Promise<string>;
    json<T = unknown>(id: string): Promise<T>;
    /**
     * Texture from an image asset. Calls with the same id and colour/flip options share one texture.
     * Wrapping/anisotropy apply to the shared instance (last call wins).
     */
    texture(id: string, o?: TextureOptions): Promise<THREE.Texture>;
    /** Parse a glTF/GLB asset. Each call returns a fresh `clone(true)` sharing geometry and materials. */
    gltf(id: string): Promise<THREE.Group>;
    /** Full glTF result (animations, cameras) — the scene is shared, not cloned. */
    gltfRaw(id: string): Promise<GLTF>;
    /** Decoded audio. PCM is cached LRU within `pcmBudgetMB`; the compressed Blob stays for re-decoding. */
    audio(id: string, ctx: BaseAudioContext): Promise<AudioBuffer>;
    /** Decode PCM ahead of time without holding a reference. */
    prefetchAudio(ids: readonly string[], ctx: BaseAudioContext): Promise<void>;
    /** Drop decoded PCM for an asset (the Blob stays). */
    evictAudio(id: string): void;
    /** Register a font face from an asset into `document.fonts`. Resolves once loaded. No-op without a DOM. */
    font(family: string, id: string, desc?: FontFaceDescriptors): Promise<void>;
    /** Run (or fetch from cache) a procedural bake. `key` names the cache entry (`game:key:build`). */
    bake<T extends ImageData | ArrayBuffer | ArrayBufferView | object = ImageData | ArrayBuffer>(key: string, job: string, params: unknown): Promise<T>;
    /**
     * The asset will never be needed again: drop the Blob, PCM and glTF cache. While a texture made from it is
     * still alive the Blob is kept (context restore needs it) and released when the texture is disposed.
     */
    release(id: string): void;
    /** After a WebGL context restore: re-decode closed bitmaps from their Blobs and re-upload. */
    restoreGPU(): Promise<void>;
    dispose(): void;
    private makeTexture;
    /** Close the CPU copy right after three uploads it. */
    private armClose;
    private applySampler;
    private decodeImage;
    private loadGltfModules;
    private parseGltf;
    private storePcm;
}
