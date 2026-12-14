/**
 * BakeHost: runs pure typed-array procedural bakes in a pool of Blob Workers, with an IndexedDB cache and a
 * time-sliced main-thread fallback (8 ms slices) when workers cannot be created (CSP, sandbox).
 *
 * Worker source comes from the inert `<script type="application/wfe-bake" id="wfe-bake">` block that
 * `wfe build` emits for `bakeEntry`, or from `source`. The fallback runs the same functions: pass them as
 * `fallback` (typically `() => import('./bakes.js')`, which esbuild inlines into the single file).
 */
import { BakeCache } from './bakeCache'
import {
  BAKE_SCRIPT_ID,
  BAKE_SCRIPT_TYPE,
  collectTransfers,
  isIterator,
  type BakeJob,
  type BakeJobs,
} from './bakeProtocol'

export type { BakeJob, BakeJobs } from './bakeProtocol'

export type BakeFallback = BakeJobs | (() => Promise<BakeJobs | { default?: BakeJobs; [k: string]: unknown }>)

export interface BakeHostOptions {
  /** Worker script source. Default: text of `#wfe-bake` in the document. */
  source?: string
  /** Pool size. Default `min(4, cores - 1)`, at least 1. */
  workers?: number
  /** The same jobs, for the main-thread path. */
  fallback?: BakeFallback
  /** Result cache. Pass `false` to disable, or `{ game, build }` to create one. */
  cache?: BakeCache | false | { game: string; build: string }
  /** Main-thread slice budget in ms (default 8). */
  sliceMs?: number
  /** Document to read the worker source from (default global `document`). */
  doc?: Document | null
}

interface Slot {
  worker: Worker
  url: string
  busy: number
  ready: boolean
}

interface Job {
  job: string
  params: unknown
  transfer: Transferable[]
  resolve: (v: unknown) => void
  reject: (e: unknown) => void
  slot: Slot | null
}

const now: () => number =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now()

const yieldToLoop = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

function defaultWorkers(): number {
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2
  return Math.max(1, Math.min(4, cores - 1))
}

export class BakeHost {
  readonly cache: BakeCache | null
  private source: string | null
  private readonly poolSize: number
  private readonly sliceMs: number
  private readonly fallback: BakeFallback | undefined
  private fallbackJobs: Promise<BakeJobs | null> | null = null
  private readonly slots: Slot[] = []
  private readonly jobs = new Map<number, Job>()
  private seq = 0
  private broken = false
  private mainChain: Promise<unknown> = Promise.resolve()
  private readonly inflight = new Map<string, Promise<unknown>>()

  constructor(o: BakeHostOptions = {}) {
    const doc = o.doc === undefined ? (typeof document !== 'undefined' ? document : null) : o.doc
    let src = o.source ?? null
    if (src === null && doc) {
      const el = doc.getElementById(BAKE_SCRIPT_ID)
      if (el && el.getAttribute('type') === BAKE_SCRIPT_TYPE) {
        src = el.textContent
        el.remove() // the source lives on in the Blob URL only
      }
    }
    this.source = src
    this.poolSize = Math.max(1, o.workers ?? defaultWorkers())
    this.sliceMs = o.sliceMs ?? 8
    this.fallback = o.fallback
    if (o.cache === false || o.cache === undefined) this.cache = null
    else if (o.cache instanceof BakeCache) this.cache = o.cache
    else this.cache = new BakeCache(o.cache)
  }

  /** Where the next uncached job would run ('worker' until a worker actually fails to start). */
  get mode(): 'worker' | 'main' | 'none' {
    if (this.canUseWorkers()) return 'worker'
    return this.fallback ? 'main' : 'none'
  }

  /**
   * Run `job(params)`. With a `key`, the result is looked up in / written to the cache first
   * (`game:key:build`). Concurrent calls with the same key share one run.
   */
  run<T = unknown>(key: string | null, job: string, params: unknown, transfer: Transferable[] = []): Promise<T> {
    if (key === null) return this.exec(job, params, transfer) as Promise<T>
    const hit = this.inflight.get(key)
    if (hit) return hit as Promise<T>
    const p = (async () => {
      const cached = this.cache ? await this.cache.get<T>(key) : undefined
      if (cached !== undefined) return cached
      const r = (await this.exec(job, params, transfer)) as T
      // put() clones synchronously, before the caller can transfer the result anywhere.
      if (this.cache) void this.cache.put(key, r)
      return r
    })().finally(() => this.inflight.delete(key))
    this.inflight.set(key, p)
    return p
  }

  /** Terminate all workers. Further jobs use the main-thread fallback. */
  dispose(): void {
    this.terminateWorkers()
    this.source = null
    this.cache?.close()
  }

  // ---------------------------------------------------------------------------

  private canUseWorkers(): boolean {
    return (
      !this.broken &&
      !!this.source &&
      typeof Worker !== 'undefined' &&
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined'
    )
  }

  private exec(job: string, params: unknown, transfer: Transferable[]): Promise<unknown> {
    if (this.canUseWorkers()) {
      const slot = this.pickSlot()
      if (slot) {
        return new Promise((resolve, reject) => {
          const id = ++this.seq
          const j: Job = { job, params, transfer, resolve, reject, slot }
          this.jobs.set(id, j)
          slot.busy++
          try {
            slot.worker.postMessage({ id, job, params }, transfer)
          } catch (err) {
            slot.busy--
            this.jobs.delete(id)
            // Unclonable params are a caller bug; a dead worker is not.
            if (err instanceof DOMException && err.name === 'DataCloneError') reject(err)
            else {
              this.breakPool(err)
              this.runMain(job, params).then(resolve, reject)
            }
          }
        })
      }
    }
    return this.runMain(job, params)
  }

  private pickSlot(): Slot | null {
    if (this.slots.length < this.poolSize) {
      // Grow lazily: only when every existing worker is busy.
      const idle = this.slots.find((s) => s.busy === 0)
      if (idle) return idle
      const s = this.spawn()
      if (s) return s
      if (!this.slots.length) return null
    }
    let best: Slot | null = null
    for (const s of this.slots) if (!best || s.busy < best.busy) best = s
    return best
  }

  private spawn(): Slot | null {
    let url = ''
    try {
      url = URL.createObjectURL(new Blob([this.source as string], { type: 'text/javascript' }))
      const worker = new Worker(url)
      const slot: Slot = { worker, url, busy: 0, ready: false }
      worker.onmessage = (e: MessageEvent<{ id?: number; ready?: boolean; ok?: boolean; result?: unknown; error?: string }>) => {
        const d = e.data
        if (d.ready) {
          slot.ready = true
          return
        }
        if (d.id === undefined) return
        const j = this.jobs.get(d.id)
        if (!j) return
        this.jobs.delete(d.id)
        slot.busy--
        if (d.ok) j.resolve(d.result)
        else j.reject(new Error(d.error || 'wfe: bake failed'))
      }
      worker.onerror = (ev) => {
        ev.preventDefault?.()
        // A load/CSP failure (never became ready) breaks the pool; a runtime throw is reported per job.
        if (!slot.ready) this.breakPool(ev)
      }
      this.slots.push(slot)
      return slot
    } catch (err) {
      if (url) URL.revokeObjectURL(url)
      if (!this.slots.length) this.breakPool(err)
      return null
    }
  }

  private breakPool(_reason: unknown): void {
    if (this.broken) return
    this.broken = true
    const pending = [...this.jobs.values()]
    this.jobs.clear()
    this.terminateWorkers()
    for (const j of pending) this.runMain(j.job, j.params).then(j.resolve, j.reject)
  }

  private terminateWorkers(): void {
    for (const s of this.slots) {
      s.worker.terminate()
      URL.revokeObjectURL(s.url)
    }
    this.slots.length = 0
  }

  private loadFallback(): Promise<BakeJobs | null> {
    if (!this.fallbackJobs) {
      const f = this.fallback
      this.fallbackJobs = (async () => {
        if (!f) return null
        if (typeof f !== 'function') return f
        const m = await f()
        const def = (m as { default?: unknown }).default
        return (def && typeof def === 'object' ? def : m) as BakeJobs
      })()
    }
    return this.fallbackJobs
  }

  /** Main-thread path: serialized, generators stepped in `sliceMs` slices. */
  private runMain(job: string, params: unknown): Promise<unknown> {
    const p = this.mainChain.then(async () => {
      const jobs = await this.loadFallback()
      const fn: BakeJob | undefined = jobs?.[job]
      if (typeof fn !== 'function') {
        throw new Error(
          jobs ? `wfe: unknown bake job "${job}"` : `wfe: bake "${job}" needs workers or a fallback, neither is available`,
        )
      }
      await yieldToLoop()
      let r: unknown = fn(params)
      if (isIterator(r)) {
        const it = r
        let t0 = now()
        for (;;) {
          const s = it.next()
          if (s.done) {
            r = s.value
            break
          }
          if (now() - t0 > this.sliceMs) {
            await yieldToLoop()
            t0 = now()
          }
        }
      }
      return await r
    })
    // Keep the chain alive past failures.
    this.mainChain = p.catch(() => undefined)
    return p
  }
}

export { collectTransfers }
