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
  mime: string
  /** Decoded byte length. */
  bytes: number
  /** Hex SHA-256 of the decoded bytes (optional, for verification). */
  sha?: string
  /** 0 = title-screen art placed before the bundle; 1..n stream in after it. */
  prio?: number
}

export interface Manifest {
  v: number
  /** Game id (cache namespace). */
  id?: string
  /** Build hash (cache invalidation). */
  build?: string
  assets: Record<string, ManifestEntry>
}

export interface PayloadOptions {
  /** Document to read from (default: global `document` when present). Pass `null` for DOM-free use. */
  doc?: Document | null
  /** Try an inline Blob Worker for Base64 decoding (default true). */
  worker?: boolean
  /** Main-thread fallback slice budget in ms (default 8). */
  sliceMs?: number
}

const MANIFEST_SELECTOR = 'script[type="application/wfe-manifest"]'
const ASSET_TYPE = 'application/wfe-asset'
const EMPTY_MANIFEST: Manifest = { v: 1, assets: {} }

/** Worker source: Base64 → transferable ArrayBuffer. Kept ES2017-compatible. */
const DECODE_WORKER_SRC = `"use strict";
self.onmessage = function (e) {
  var d = e.data, u8;
  try {
    if (typeof Uint8Array.fromBase64 === "function") {
      u8 = Uint8Array.fromBase64(d.s);
    } else {
      var bin = atob(d.s.replace(/[\\t\\n\\f\\r ]+/g, "")), n = bin.length;
      u8 = new Uint8Array(n);
      for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
    }
    self.postMessage({ id: d.id, buf: u8.buffer }, [u8.buffer]);
  } catch (err) {
    self.postMessage({ id: d.id, error: String(err) });
  }
};`

interface PendingDecode {
  resolve: (buf: ArrayBuffer) => void
  reject: (err: unknown) => void
  /** Kept only so a broken worker can re-route the job to the main thread. Cleared on completion. */
  text: string | null
}

/** Base64 length for a decoded byte count. */
function b64Len(bytes: number): number {
  return Math.ceil(bytes / 3) * 4
}

const now: () => number =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now()

const yieldToLoop = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

/**
 * Decode Base64 on the main thread in slices of at most `sliceMs`.
 * Works on 4-char aligned chunks so `atob` never sees a partial quantum.
 */
export async function decodeBase64Sliced(text: string, sliceMs = 8): Promise<ArrayBuffer> {
  const s = /[\t\n\f\r ]/.test(text) ? text.replace(/[\t\n\f\r ]+/g, '') : text
  const fromB64 = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }).fromBase64
  if (typeof fromB64 === 'function' && s.length < 1 << 20) {
    const u = fromB64(s)
    return u.buffer.byteLength === u.byteLength ? (u.buffer as ArrayBuffer) : u.slice().buffer
  }
  let pad = 0
  if (s.endsWith('==')) pad = 2
  else if (s.endsWith('=')) pad = 1
  const out = new Uint8Array((s.length / 4) * 3 - pad)
  const CHUNK = 1 << 16 // 64 KiB of Base64 per atob call (multiple of 4)
  let o = 0
  let t0 = now()
  for (let i = 0; i < s.length; i += CHUNK) {
    const bin = atob(s.slice(i, i + CHUNK))
    const n = bin.length
    for (let j = 0; j < n; j++) out[o++] = bin.charCodeAt(j)
    if (now() - t0 > sliceMs) {
      await yieldToLoop()
      t0 = now()
    }
  }
  return out.buffer
}

export class Payload {
  readonly manifest: Manifest
  private readonly doc: Document | null
  private readonly useWorker: boolean
  private readonly sliceMs: number
  private readonly blobs = new Map<string, Blob>()
  private readonly inflight = new Map<string, Promise<Blob>>()
  private readonly legacy = new Map<string, { text: string; mime: string }>()
  private readonly decoded = new Set<string>()
  private readonly released = new Set<string>()
  private worker: Worker | null = null
  private workerUrl: string | null = null
  private workerBroken = false
  private seq = 0
  private readonly jobs = new Map<number, PendingDecode>()
  private pendingChars = 0
  private blobTotal = 0
  private domReady: Promise<void> | null = null

  constructor(o: PayloadOptions = {}) {
    this.doc = o.doc === undefined ? (typeof document !== 'undefined' ? document : null) : o.doc
    this.useWorker = o.worker !== false
    this.sliceMs = o.sliceMs ?? 8
    this.manifest = this.readManifest()
    for (const id in this.manifest.assets) this.pendingChars += b64Len(this.manifest.assets[id].bytes)
  }

  /** Characters of Base64 not yet decoded (DOM blocks + legacy strings + in-flight). */
  get base64Pending(): number {
    return this.pendingChars
  }

  /** Bytes currently held in Blobs. */
  get blobBytes(): number {
    return this.blobTotal
  }

  /** Every known asset id (manifest, registered, legacy). */
  ids(): string[] {
    const s = new Set<string>(Object.keys(this.manifest.assets))
    for (const k of this.blobs.keys()) s.add(k)
    for (const k of this.legacy.keys()) s.add(k)
    for (const k of this.released) s.delete(k)
    return [...s]
  }

  has(id: string): boolean {
    if (this.released.has(id)) return false
    return this.blobs.has(id) || this.legacy.has(id) || id in this.manifest.assets || this.findNode(id) !== null
  }

  /** MIME type when known. */
  mime(id: string): string {
    return (
      this.blobs.get(id)?.type ||
      this.manifest.assets[id]?.mime ||
      this.legacy.get(id)?.mime ||
      this.findNode(id)?.getAttribute('data-mime') ||
      'application/octet-stream'
    )
  }

  /** Decoded byte size when known (manifest or Blob), else 0. */
  size(id: string): number {
    return this.blobs.get(id)?.size ?? this.manifest.assets[id]?.bytes ?? 0
  }

  /** Register raw bytes (e.g. from `fetch` in dev, tests, or procedural output). */
  register(id: string, data: Blob | ArrayBuffer | ArrayBufferView, mime = 'application/octet-stream'): void {
    let blob: Blob
    if (data instanceof Blob) blob = data
    else if (data instanceof ArrayBuffer) blob = new Blob([data], { type: mime })
    else blob = new Blob([new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength)], { type: mime })
    this.released.delete(id)
    this.dropLegacy(id)
    this.setBlob(id, blob)
  }

  /**
   * Register a legacy `{ id: base64 }` map (e.g. `window.VOICES`, the old `PAYLOAD.files`) for gradual
   * migration. Strings are decoded lazily and the map entries are deleted as they are consumed, so the
   * caller should drop its own reference to the map right after this call.
   */
  registerBase64Map(map: Record<string, string>, mimes?: Record<string, string> | ((id: string) => string)): void {
    for (const id of Object.keys(map)) {
      const text = map[id]
      if (typeof text !== 'string') continue
      const mime = typeof mimes === 'function' ? mimes(id) : (mimes?.[id] ?? guessMime(id))
      const prev = this.legacy.get(id)
      if (prev) this.pendingChars -= prev.text.length
      this.legacy.set(id, { text: stripDataUrl(text), mime })
      this.pendingChars += text.length
      this.released.delete(id)
      delete map[id]
    }
  }

  /** Resolve the Blob for an asset, decoding (once) if necessary. */
  get(id: string): Promise<Blob> {
    const b = this.blobs.get(id)
    if (b) return Promise.resolve(b)
    if (this.released.has(id)) return Promise.reject(new Error(`wfe: asset "${id}" was released`))
    let p = this.inflight.get(id)
    if (!p) {
      p = this.load(id).finally(() => this.inflight.delete(id))
      this.inflight.set(id, p)
    }
    return p
  }

  /** Drop the Blob and any undecoded source (asset never needed again). */
  release(id: string): void {
    const b = this.blobs.get(id)
    if (b) {
      this.blobTotal -= b.size
      this.blobs.delete(id)
    }
    this.dropLegacy(id)
    const node = this.findNode(id)
    if (node) {
      node.remove()
      if (!this.decoded.has(id) && this.manifest.assets[id]) this.pendingChars -= b64Len(this.manifest.assets[id].bytes)
    }
    this.decoded.add(id)
    this.released.add(id)
  }

  /** Terminate the decode worker (decoding keeps working via the main-thread path). */
  dispose(): void {
    this.worker?.terminate()
    this.worker = null
    if (this.workerUrl) URL.revokeObjectURL(this.workerUrl)
    this.workerUrl = null
  }

  // ---------------------------------------------------------------------------

  private readManifest(): Manifest {
    if (!this.doc) return { ...EMPTY_MANIFEST, assets: {} }
    const el = this.doc.querySelector(MANIFEST_SELECTOR)
    if (!el) return { ...EMPTY_MANIFEST, assets: {} }
    try {
      const m = JSON.parse(el.textContent || '{}') as Partial<Manifest>
      return { v: m.v ?? 1, id: m.id, build: m.build, assets: m.assets ?? {} }
    } catch {
      return { ...EMPTY_MANIFEST, assets: {} }
    }
  }

  private findNode(id: string): Element | null {
    if (!this.doc) return null
    const el = this.doc.getElementById('a:' + id)
    return el && el.getAttribute('type') === ASSET_TYPE ? el : null
  }

  private waitForDom(): Promise<void> {
    const doc = this.doc
    if (!doc || doc.readyState !== 'loading') return Promise.resolve()
    if (!this.domReady) {
      this.domReady = new Promise<void>((r) => doc.addEventListener('DOMContentLoaded', () => r(), { once: true }))
    }
    return this.domReady
  }

  private async load(id: string): Promise<Blob> {
    const leg = this.legacy.get(id)
    if (leg) {
      // Drop the reference before decoding: the closure below owns the only copy.
      this.legacy.delete(id)
      const buf = await this.decode(leg.text)
      this.pendingChars -= leg.text.length
      return this.setBlob(id, new Blob([buf], { type: leg.mime }))
    }
    let node = this.findNode(id)
    if (!node) {
      await this.waitForDom()
      node = this.findNode(id)
    }
    if (!node) throw new Error(`wfe: unknown asset "${id}"`)
    const mime = node.getAttribute('data-mime') || this.manifest.assets[id]?.mime || guessMime(id)
    let text: string | null = node.textContent || ''
    // Evict the DOM copy immediately; `text` is now the only reference.
    node.remove()
    node = null
    const p = this.decode(text)
    text = null
    const buf = await p
    // Only manifest entries were counted into pendingChars at construction.
    if (this.manifest.assets[id] && !this.decoded.has(id)) this.pendingChars -= b64Len(this.manifest.assets[id].bytes)
    this.decoded.add(id)
    return this.setBlob(id, new Blob([buf], { type: mime }))
  }

  private setBlob(id: string, blob: Blob): Blob {
    const prev = this.blobs.get(id)
    if (prev) this.blobTotal -= prev.size
    this.blobs.set(id, blob)
    this.blobTotal += blob.size
    return blob
  }

  private dropLegacy(id: string): void {
    const leg = this.legacy.get(id)
    if (leg) {
      this.pendingChars -= leg.text.length
      this.legacy.delete(id)
    }
  }

  private decode(text: string): Promise<ArrayBuffer> {
    const w = this.ensureWorker()
    if (!w) return decodeBase64Sliced(text, this.sliceMs)
    const id = ++this.seq
    return new Promise<ArrayBuffer>((resolve, reject) => {
      this.jobs.set(id, { resolve, reject, text })
      try {
        w.postMessage({ id, s: text })
      } catch (err) {
        this.breakWorker(err)
      }
    })
  }

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker
    if (this.workerBroken || !this.useWorker) return null
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      this.workerBroken = true
      return null
    }
    try {
      this.workerUrl = URL.createObjectURL(new Blob([DECODE_WORKER_SRC], { type: 'text/javascript' }))
      const w = new Worker(this.workerUrl)
      w.onmessage = (e: MessageEvent<{ id: number; buf?: ArrayBuffer; error?: string }>) => {
        const job = this.jobs.get(e.data.id)
        if (!job) return
        this.jobs.delete(e.data.id)
        if (e.data.buf) {
          job.text = null
          job.resolve(e.data.buf)
        } else {
          // Decode error inside the worker (malformed data): retry once on the main thread for a precise error.
          const t = job.text
          job.text = null
          if (t === null) job.reject(new Error(e.data.error || 'wfe: decode failed'))
          else decodeBase64Sliced(t, this.sliceMs).then(job.resolve, job.reject)
        }
      }
      // CSP violations surface as an async `error` event rather than a throw.
      w.onerror = (ev) => {
        ev.preventDefault?.()
        this.breakWorker(ev)
      }
      this.worker = w
      return w
    } catch (err) {
      this.breakWorker(err)
      return null
    }
  }

  private breakWorker(_reason: unknown): void {
    this.workerBroken = true
    this.dispose()
    // Re-route everything in flight to the time-sliced main-thread path.
    const jobs = [...this.jobs.values()]
    this.jobs.clear()
    for (const job of jobs) {
      const t = job.text
      job.text = null
      if (t === null) job.reject(new Error('wfe: decode worker failed'))
      else decodeBase64Sliced(t, this.sliceMs).then(job.resolve, job.reject)
    }
  }
}

function stripDataUrl(s: string): string {
  if (s.startsWith('data:')) {
    const i = s.indexOf(',')
    return i >= 0 ? s.slice(i + 1) : s
  }
  return s
}

const MIME_BY_EXT: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  avif: 'image/avif',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ktx2: 'image/ktx2',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
  json: 'application/json',
  bin: 'application/octet-stream',
}

/** Best-effort MIME from an id or filename extension. */
export function guessMime(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name)
  return (m && MIME_BY_EXT[m[1].toLowerCase()]) || 'application/octet-stream'
}
