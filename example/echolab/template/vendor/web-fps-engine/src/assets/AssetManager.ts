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
import * as THREE from 'three/webgpu'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { Payload, type PayloadOptions } from './payload'
import { BakeHost, type BakeHostOptions } from './BakeHost'
import { BakeCache } from './bakeCache'

export interface AssetManagerOptions {
  /** Existing payload (default: a new one reading the current document). */
  payload?: Payload | PayloadOptions
  /** Bake worker pool size. Default `min(4, cores - 1)`. */
  workers?: number
  /** Decoded PCM budget before LRU eviction (default 48 MB). */
  pcmBudgetMB?: number
  /** Keep decoded ImageBitmaps after upload (default false: close them, re-decode on restore). */
  keepCPU?: boolean
  /** Bake host or its options. `cache` defaults to `{ game: manifest.id, build: manifest.build }`. */
  bake?: BakeHost | BakeHostOptions
  /** Meshopt decoder worker count for glTF (default 2, 0 = main thread). */
  meshoptWorkers?: number
}

export interface TextureOptions {
  /** sRGB colour data (default true). Pass false for normal/roughness/data maps. */
  srgb?: boolean
  /** RepeatWrapping on both axes (default false: clamp). */
  repeat?: boolean
  /** Anisotropy (default 1). */
  aniso?: number
  /** Flip vertically at decode time (default true, matching three's TextureLoader). */
  flipY?: boolean
  /** Generate mipmaps (default true). */
  mipmaps?: boolean
  /** Override the manager's `keepCPU` for this texture. */
  keepCPU?: boolean
}

export interface AssetMemory {
  /** Base64 characters still waiting to be decoded. */
  base64Pending: number
  /** Bytes held in Blobs (outside the JS heap). */
  blobBytes: number
  /** Decoded PCM bytes held in AudioBuffers. */
  pcmBytes: number
  /** Live textures tracked for `restoreGPU()`. */
  textureCount: number
}

interface TexRecord {
  id: string
  opts: TextureOptions
  keepCPU: boolean
  bitmap: ImageBitmap | HTMLImageElement | null
}

interface PcmEntry {
  buf: AudioBuffer
  bytes: number
}

type GltfModules = {
  GLTFLoader: typeof import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader
  MeshoptDecoder: typeof import('three/examples/jsm/libs/meshopt_decoder.module.js').MeshoptDecoder
}

export class AssetManager {
  readonly payload: Payload
  private readonly keepCPU: boolean
  private readonly pcmBudget: number
  private readonly meshoptWorkers: number
  private readonly bakeOpt: BakeHost | BakeHostOptions | undefined
  private bakeHost: BakeHost | null = null

  private readonly textures = new Map<string, Promise<THREE.Texture>>()
  private readonly live = new Map<THREE.Texture, TexRecord>()
  private readonly liveById = new Map<string, number>()
  private readonly releasePending = new Set<string>()

  private readonly pcm = new Map<string, PcmEntry>() // insertion order = LRU order
  private readonly pcmInflight = new Map<string, Promise<AudioBuffer>>()
  private pcmTotal = 0

  private readonly gltfs = new Map<string, Promise<GLTF>>()
  private gltfMods: Promise<GltfModules> | null = null
  private readonly fonts = new Map<string, Promise<FontFace | null>>()

  constructor(o: AssetManagerOptions = {}) {
    this.payload = o.payload instanceof Payload ? o.payload : new Payload(o.payload)
    this.keepCPU = !!o.keepCPU
    this.pcmBudget = (o.pcmBudgetMB ?? 48) * 1024 * 1024
    this.meshoptWorkers = o.meshoptWorkers ?? 2
    this.bakeOpt = o.bake ?? (o.workers !== undefined ? { workers: o.workers } : undefined)
  }

  /** Memory snapshot (cheap; safe to poll from QA). */
  get memory(): AssetMemory {
    return {
      base64Pending: this.payload.base64Pending,
      blobBytes: this.payload.blobBytes,
      pcmBytes: this.pcmTotal,
      textureCount: this.live.size,
    }
  }

  /** The bake host (created lazily). */
  get bakes(): BakeHost {
    if (!this.bakeHost) {
      const o = this.bakeOpt
      if (o instanceof BakeHost) this.bakeHost = o
      else {
        const m = this.payload.manifest
        const cache =
          o?.cache !== undefined ? o.cache : m.id && m.build ? new BakeCache({ game: m.id, build: m.build }) : false
        this.bakeHost = new BakeHost({ ...o, cache })
      }
    }
    return this.bakeHost
  }

  /** Decode a set of assets to Blobs. Progress is weighted by decoded size when the manifest knows it. */
  async preload(ids: readonly string[], onProgress?: (f: number) => void): Promise<void> {
    if (!ids.length) {
      onProgress?.(1)
      return
    }
    const weights = ids.map((id) => Math.max(1, this.payload.size(id)))
    const total = weights.reduce((a, b) => a + b, 0)
    let done = 0
    onProgress?.(0)
    await Promise.all(
      ids.map((id, i) =>
        this.payload.get(id).then(() => {
          done += weights[i]
          onProgress?.(done / total)
        }),
      ),
    )
  }

  bytes(id: string): Promise<Blob> {
    return this.payload.get(id)
  }

  async arrayBuffer(id: string): Promise<ArrayBuffer> {
    return (await this.payload.get(id)).arrayBuffer()
  }

  async text(id: string): Promise<string> {
    return (await this.payload.get(id)).text()
  }

  async json<T = unknown>(id: string): Promise<T> {
    return JSON.parse(await this.text(id)) as T
  }

  /**
   * Texture from an image asset. Calls with the same id and colour/flip options share one texture.
   * Wrapping/anisotropy apply to the shared instance (last call wins).
   */
  texture(id: string, o: TextureOptions = {}): Promise<THREE.Texture> {
    const srgb = o.srgb !== false
    const flipY = o.flipY !== false
    const k = `${id}|${srgb ? 's' : 'l'}|${flipY ? 'f' : 'n'}|${o.mipmaps === false ? 'n' : 'm'}`
    let p = this.textures.get(k)
    if (!p) {
      p = this.makeTexture(id, o).catch((err) => {
        this.textures.delete(k)
        throw err
      })
      this.textures.set(k, p)
    }
    return p.then((t) => {
      this.applySampler(t, o)
      return t
    })
  }

  /** Parse a glTF/GLB asset. Each call returns a fresh `clone(true)` sharing geometry and materials. */
  async gltf(id: string): Promise<THREE.Group> {
    let p = this.gltfs.get(id)
    if (!p) {
      p = this.parseGltf(id).catch((err) => {
        this.gltfs.delete(id)
        throw err
      })
      this.gltfs.set(id, p)
    }
    const g = await p
    return g.scene.clone(true)
  }

  /** Full glTF result (animations, cameras) — the scene is shared, not cloned. */
  async gltfRaw(id: string): Promise<GLTF> {
    await this.gltf(id)
    return this.gltfs.get(id) as Promise<GLTF>
  }

  /** Decoded audio. PCM is cached LRU within `pcmBudgetMB`; the compressed Blob stays for re-decoding. */
  audio(id: string, ctx: BaseAudioContext): Promise<AudioBuffer> {
    const hit = this.pcm.get(id)
    if (hit) {
      this.pcm.delete(id)
      this.pcm.set(id, hit)
      return Promise.resolve(hit.buf)
    }
    let p = this.pcmInflight.get(id)
    if (!p) {
      p = this.arrayBuffer(id)
        .then((ab) => decodeAudio(ctx, ab))
        .then((buf) => {
          this.storePcm(id, buf)
          return buf
        })
        .finally(() => this.pcmInflight.delete(id))
      this.pcmInflight.set(id, p)
    }
    return p
  }

  /** Decode PCM ahead of time without holding a reference. */
  prefetchAudio(ids: readonly string[], ctx: BaseAudioContext): Promise<void> {
    return Promise.all(ids.map((id) => this.audio(id, ctx))).then(() => undefined)
  }

  /** Drop decoded PCM for an asset (the Blob stays). */
  evictAudio(id: string): void {
    const e = this.pcm.get(id)
    if (!e) return
    this.pcm.delete(id)
    this.pcmTotal -= e.bytes
  }

  /** Register a font face from an asset into `document.fonts`. Resolves once loaded. No-op without a DOM. */
  font(family: string, id: string, desc?: FontFaceDescriptors): Promise<void> {
    const k = `${family}|${id}|${desc ? JSON.stringify(desc) : ''}`
    let p = this.fonts.get(k)
    if (!p) {
      p = (async () => {
        if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return null
        const face = new FontFace(family, await this.arrayBuffer(id), desc)
        await face.load()
        document.fonts.add(face)
        return face
      })()
      p.catch(() => this.fonts.delete(k))
      this.fonts.set(k, p)
    }
    return p.then(() => undefined)
  }

  /** Run (or fetch from cache) a procedural bake. `key` names the cache entry (`game:key:build`). */
  bake<T extends ImageData | ArrayBuffer | ArrayBufferView | object = ImageData | ArrayBuffer>(
    key: string,
    job: string,
    params: unknown,
  ): Promise<T> {
    return this.bakes.run<T>(key, job, params)
  }

  /**
   * The asset will never be needed again: drop the Blob, PCM and glTF cache. While a texture made from it is
   * still alive the Blob is kept (context restore needs it) and released when the texture is disposed.
   */
  release(id: string): void {
    this.evictAudio(id)
    this.gltfs.delete(id)
    for (const k of [...this.textures.keys()]) if (k.startsWith(id + '|')) this.textures.delete(k)
    if ((this.liveById.get(id) ?? 0) > 0) {
      this.releasePending.add(id)
      return
    }
    this.payload.release(id)
  }

  /** After a WebGL context restore: re-decode closed bitmaps from their Blobs and re-upload. */
  async restoreGPU(): Promise<void> {
    const jobs: Promise<void>[] = []
    for (const [tex, rec] of this.live) {
      jobs.push(
        (async () => {
          if (!rec.bitmap) {
            rec.bitmap = await this.decodeImage(rec.id, rec.opts.flipY !== false)
            tex.image = rec.bitmap
            if (!rec.keepCPU) this.armClose(tex, rec)
          }
          tex.needsUpdate = true
        })().catch((err) => console.warn(`wfe: restore of texture "${rec.id}" failed`, err)),
      )
    }
    await Promise.all(jobs)
  }

  dispose(): void {
    for (const [tex] of this.live) tex.dispose()
    this.live.clear()
    this.pcm.clear()
    this.pcmTotal = 0
    this.bakeHost?.dispose()
    this.payload.dispose()
  }

  // ---------------------------------------------------------------------------

  private async makeTexture(id: string, o: TextureOptions): Promise<THREE.Texture> {
    const flipY = o.flipY !== false
    const bitmap = await this.decodeImage(id, flipY)
    const tex = new THREE.Texture(bitmap as unknown as HTMLImageElement)
    tex.name = id
    // ImageBitmaps are flipped at decode time; WebGL ignores UNPACK_FLIP_Y for them.
    tex.flipY = isBitmap(bitmap) ? false : flipY
    tex.colorSpace = o.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace
    tex.generateMipmaps = o.mipmaps !== false
    tex.minFilter = o.mipmaps === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter
    tex.needsUpdate = true
    const keepCPU = o.keepCPU ?? this.keepCPU
    const rec: TexRecord = { id, opts: { ...o }, keepCPU, bitmap }
    this.live.set(tex, rec)
    this.liveById.set(id, (this.liveById.get(id) ?? 0) + 1)
    if (!keepCPU) this.armClose(tex, rec)
    const onDispose = (): void => {
      tex.removeEventListener('dispose', onDispose)
      if (!this.live.delete(tex)) return
      if (rec.bitmap && isBitmap(rec.bitmap)) rec.bitmap.close()
      rec.bitmap = null
      const n = (this.liveById.get(id) ?? 1) - 1
      if (n > 0) this.liveById.set(id, n)
      else {
        this.liveById.delete(id)
        if (this.releasePending.delete(id)) this.payload.release(id)
      }
      for (const [k, p] of this.textures) {
        if (k.startsWith(id + '|')) void p.then((t) => t === tex && this.textures.delete(k))
      }
    }
    tex.addEventListener('dispose', onDispose)
    return tex
  }

  /** Close the CPU copy right after three uploads it. */
  private armClose(tex: THREE.Texture, rec: TexRecord): void {
    tex.onUpdate = () => {
      tex.onUpdate = null
      const b = rec.bitmap
      if (b && isBitmap(b)) {
        b.close()
        rec.bitmap = null
      }
    }
  }

  private applySampler(t: THREE.Texture, o: TextureOptions): void {
    const wrap = o.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
    const aniso = Math.max(1, o.aniso ?? 1)
    if (t.wrapS !== wrap || t.wrapT !== wrap || t.anisotropy !== aniso) {
      t.wrapS = t.wrapT = wrap
      t.anisotropy = aniso
      // A sampler change needs a re-upload; if the bitmap is gone, restoreGPU-style re-decode first.
      const rec = this.live.get(t)
      if (rec && !rec.bitmap) {
        void this.decodeImage(rec.id, rec.opts.flipY !== false).then((b) => {
          rec.bitmap = b
          t.image = b
          if (!rec.keepCPU) this.armClose(t, rec)
          t.needsUpdate = true
        })
      } else t.needsUpdate = true
    }
  }

  private async decodeImage(id: string, flipY: boolean): Promise<ImageBitmap | HTMLImageElement> {
    const blob = await this.payload.get(id)
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(blob, {
          imageOrientation: flipY ? 'flipY' : 'from-image',
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        })
      } catch {
        try {
          return await createImageBitmap(blob)
        } catch {
          /* fall through to <img> */
        }
      }
    }
    if (typeof Image === 'undefined') throw new Error(`wfe: cannot decode image "${id}" without a DOM`)
    const url = URL.createObjectURL(blob)
    try {
      const img = new Image()
      img.decoding = 'async'
      img.src = url
      await img.decode()
      return img
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  private loadGltfModules(): Promise<GltfModules> {
    if (!this.gltfMods) {
      this.gltfMods = Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      ]).then(([l, m]) => {
        const MeshoptDecoder = m.MeshoptDecoder
        if (this.meshoptWorkers > 0) {
          try {
            MeshoptDecoder.useWorkers(this.meshoptWorkers)
          } catch {
            /* Blob workers blocked: decode on the main thread */
          }
        }
        return { GLTFLoader: l.GLTFLoader, MeshoptDecoder }
      })
      this.gltfMods.catch(() => (this.gltfMods = null))
    }
    return this.gltfMods
  }

  private async parseGltf(id: string): Promise<GLTF> {
    const [{ GLTFLoader, MeshoptDecoder }, ab] = await Promise.all([this.loadGltfModules(), this.arrayBuffer(id)])
    await MeshoptDecoder.ready
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    return loader.parseAsync(ab, '')
  }

  private storePcm(id: string, buf: AudioBuffer): void {
    const bytes = buf.length * buf.numberOfChannels * 4
    const prev = this.pcm.get(id)
    if (prev) {
      this.pcmTotal -= prev.bytes
      this.pcm.delete(id)
    }
    this.pcm.set(id, { buf, bytes })
    this.pcmTotal += bytes
    // Evict least recently used, never the entry just stored.
    for (const [k, e] of this.pcm) {
      if (this.pcmTotal <= this.pcmBudget || k === id) break
      this.pcm.delete(k)
      this.pcmTotal -= e.bytes
    }
  }
}

function isBitmap(b: unknown): b is ImageBitmap {
  return typeof ImageBitmap !== 'undefined' && b instanceof ImageBitmap
}

/** `decodeAudioData` with the legacy callback form for old Safari. */
function decodeAudio(ctx: BaseAudioContext, ab: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    const r = ctx.decodeAudioData(ab, resolve, reject) as Promise<AudioBuffer> | undefined
    if (r && typeof r.then === 'function') r.then(resolve, reject)
  })
}
