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
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface SaveStoreOptions<T> {
  /** Storage backend (default `localStorage` when usable). `null` forces memory-only. */
  storage?: StorageLike | null
  /** Called once when the store falls back to memory (show "progress won't be kept"). */
  onFallback?: (reason: unknown) => void
  /** Reject loaded data that fails this check (returns null instead). */
  validate?: (v: unknown) => v is T
}

interface Envelope {
  v: number
  t?: number
  d: unknown
}

class MemoryStorage implements StorageLike {
  private readonly m = new Map<string, string>()
  getItem(k: string): string | null {
    return this.m.has(k) ? (this.m.get(k) as string) : null
  }
  setItem(k: string, v: string): void {
    this.m.set(k, v)
  }
  removeItem(k: string): void {
    this.m.delete(k)
  }
}

function probeLocalStorage(): StorageLike | null {
  try {
    const ls = (globalThis as { localStorage?: StorageLike }).localStorage
    if (!ls) return null
    const k = '__wfe_probe__'
    ls.setItem(k, '1')
    ls.removeItem(k)
    return ls
  } catch {
    return null
  }
}

export class SaveStore<T> {
  readonly key: string
  readonly version: number
  private readonly migrate: Record<number, (old: any) => any>
  private storage: StorageLike
  private _persistent: boolean
  private readonly onFallback?: (reason: unknown) => void
  private readonly validate?: (v: unknown) => v is T
  private notified = false
  private stopAuto: (() => void) | null = null

  constructor(key: string, version: number, migrate: Record<number, (old: any) => any> = {}, o: SaveStoreOptions<T> = {}) {
    this.key = key
    this.version = version
    this.migrate = migrate
    this.onFallback = o.onFallback
    this.validate = o.validate
    const s = o.storage === undefined ? probeLocalStorage() : o.storage
    this.storage = s ?? new MemoryStorage()
    this._persistent = !!s
  }

  /** False when saves only live in memory for this session. */
  get persistent(): boolean {
    return this._persistent
  }

  /** Load and migrate. Returns null when absent, unreadable, from a newer version, or unmigratable. */
  load(): T | null {
    let raw: string | null
    try {
      raw = this.storage.getItem(this.key)
    } catch (err) {
      this.fallback(err)
      raw = this.storage.getItem(this.key)
    }
    if (raw === null) return null
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return null
    }
    const env = isEnvelope(parsed) ? parsed : { v: 0, d: parsed }
    if (env.v > this.version) return null
    let data = env.d
    for (let v = env.v; v < this.version; v++) {
      const step = this.migrate[v]
      if (!step) return null
      try {
        data = step(data)
      } catch {
        return null
      }
      if (data === null || data === undefined) return null
    }
    if (this.validate && !this.validate(data)) return null
    return data as T
  }

  /** Persist. Returns false when the write had to go to memory (quota / storage disabled). */
  save(v: T): boolean {
    const text = JSON.stringify({ v: this.version, t: Date.now(), d: v } satisfies Envelope)
    try {
      this.storage.setItem(this.key, text)
      return this._persistent
    } catch (err) {
      this.fallback(err)
      this.storage.setItem(this.key, text)
      return false
    }
  }

  clear(): void {
    try {
      this.storage.removeItem(this.key)
    } catch {
      /* ignore */
    }
  }

  /** Timestamp of the stored save (ms), or null. */
  savedAt(): number | null {
    try {
      const raw = this.storage.getItem(this.key)
      if (!raw) return null
      const p = JSON.parse(raw) as unknown
      return isEnvelope(p) && typeof p.t === 'number' ? p.t : null
    } catch {
      return null
    }
  }

  /**
   * Save `get()` every `everySec` seconds and on `pagehide` / tab hidden. `get` may return null/undefined to
   * skip (e.g. on the title screen). Returns a stop function; calling again replaces the previous autosave.
   */
  autosave(get: () => T | null | undefined, everySec: number): () => void {
    this.stopAuto?.()
    const tick = (): void => {
      try {
        const v = get()
        if (v !== null && v !== undefined) this.save(v)
      } catch (err) {
        console.warn('wfe: autosave failed', err)
      }
    }
    const id = everySec > 0 ? setInterval(tick, everySec * 1000) : null
    const g = globalThis as {
      addEventListener?: (t: string, h: () => void) => void
      removeEventListener?: (t: string, h: () => void) => void
      document?: { visibilityState?: string; addEventListener?: (t: string, h: () => void) => void; removeEventListener?: (t: string, h: () => void) => void }
    }
    const onVis = (): void => {
      if (g.document?.visibilityState === 'hidden') tick()
    }
    g.addEventListener?.('pagehide', tick)
    g.document?.addEventListener?.('visibilitychange', onVis)
    const stop = (): void => {
      if (id !== null) clearInterval(id)
      g.removeEventListener?.('pagehide', tick)
      g.document?.removeEventListener?.('visibilitychange', onVis)
      if (this.stopAuto === stop) this.stopAuto = null
    }
    this.stopAuto = stop
    return stop
  }

  private fallback(reason: unknown): void {
    if (this._persistent) {
      // Carry the current value over so a later load in this session still sees it.
      const mem = new MemoryStorage()
      try {
        const cur = this.storage.getItem(this.key)
        if (cur !== null) mem.setItem(this.key, cur)
      } catch {
        /* ignore */
      }
      this.storage = mem
      this._persistent = false
    } else if (!(this.storage instanceof MemoryStorage)) {
      this.storage = new MemoryStorage()
    }
    if (!this.notified) {
      this.notified = true
      this.onFallback?.(reason)
    }
  }
}

function isEnvelope(p: unknown): p is Envelope {
  return (
    !!p &&
    typeof p === 'object' &&
    !Array.isArray(p) &&
    typeof (p as Envelope).v === 'number' &&
    'd' in (p as object) &&
    Object.keys(p as object).every((k) => k === 'v' || k === 't' || k === 'd')
  )
}
