/**
 * IndexedDB cache for bake results, keyed `game:key:buildHash`.
 *
 * Every failure path is a silent no-op: `file://` in Chrome has IndexedDB, a sandboxed opaque-origin
 * iframe does not (opening throws `SecurityError`), private modes may refuse writes. Values are stored via
 * structured clone, so `ImageData`, `ArrayBuffer`, typed arrays and plain objects of those all work.
 */

const DB_NAME = 'wfe-bake'
const STORE = 'bakes'
const OPEN_TIMEOUT_MS = 1500

export interface BakeCacheOptions {
  game: string
  build: string
  /** Disable entirely (always miss). */
  disabled?: boolean
  /** Delete entries of this game from other builds once the DB opens (default true). */
  prune?: boolean
}

export class BakeCache {
  readonly game: string
  readonly build: string
  private db: Promise<IDBDatabase | null> | null = null
  private readonly disabled: boolean
  private readonly prune: boolean
  /** Whether the last open succeeded. `null` until tried. */
  available: boolean | null = null

  constructor(o: BakeCacheOptions) {
    this.game = o.game
    this.build = o.build
    this.prune = o.prune !== false
    this.disabled = !!o.disabled || typeof indexedDB === 'undefined'
    if (this.disabled) this.available = false
  }

  key(key: string): string {
    return `${this.game}:${key}:${this.build}`
  }

  async get<T>(key: string): Promise<T | undefined> {
    const db = await this.open()
    if (!db) return undefined
    try {
      return await new Promise<T | undefined>((resolve) => {
        const tx = db.transaction(STORE, 'readonly')
        const rq = tx.objectStore(STORE).get(this.key(key))
        rq.onsuccess = () => resolve(rq.result as T | undefined)
        rq.onerror = () => resolve(undefined)
        tx.onabort = () => resolve(undefined)
      })
    } catch {
      return undefined
    }
  }

  /** Store a value. The structured clone happens synchronously, so the caller may transfer buffers afterwards. */
  async put(key: string, value: unknown): Promise<void> {
    const db = await this.open()
    if (!db) return
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE, 'readwrite')
        tx.objectStore(STORE).put(value, this.key(key))
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      })
    } catch {
      /* quota, clone failure, closed DB: ignore */
    }
  }

  async delete(key: string): Promise<void> {
    const db = await this.open()
    if (!db) return
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE, 'readwrite')
        tx.objectStore(STORE).delete(this.key(key))
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve()
      })
    } catch {
      /* ignore */
    }
  }

  /** Remove every entry of this game (all builds). */
  async clear(): Promise<void> {
    await this.sweep(() => true)
  }

  close(): void {
    const p = this.db
    this.db = null
    void p?.then((db) => db?.close())
  }

  private open(): Promise<IDBDatabase | null> {
    if (this.disabled) return Promise.resolve(null)
    if (this.db) return this.db
    this.db = new Promise<IDBDatabase | null>((resolve) => {
      let done = false
      const finish = (db: IDBDatabase | null): void => {
        if (done) {
          db?.close()
          return
        }
        done = true
        this.available = !!db
        resolve(db)
      }
      const timer = setTimeout(() => finish(null), OPEN_TIMEOUT_MS)
      try {
        const rq = indexedDB.open(DB_NAME, 1)
        rq.onupgradeneeded = () => {
          if (!rq.result.objectStoreNames.contains(STORE)) rq.result.createObjectStore(STORE)
        }
        rq.onsuccess = () => {
          clearTimeout(timer)
          const db = rq.result
          db.onversionchange = () => db.close()
          finish(db)
        }
        rq.onerror = () => {
          clearTimeout(timer)
          finish(null)
        }
        rq.onblocked = () => {
          clearTimeout(timer)
          finish(null)
        }
      } catch {
        clearTimeout(timer)
        finish(null)
      }
    })
    if (this.prune) {
      void this.db.then((db) => {
        if (db) void this.sweep((k) => !k.endsWith(':' + this.build))
      })
    }
    return this.db
  }

  private async sweep(match: (key: string) => boolean): Promise<void> {
    const db = await this.open()
    if (!db) return
    const prefix = this.game + ':'
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE, 'readwrite')
        const range = IDBKeyRange.bound(prefix, prefix + '￿')
        const rq = tx.objectStore(STORE).openKeyCursor(range)
        rq.onsuccess = () => {
          const c = rq.result
          if (!c) return
          const k = String(c.key)
          if (match(k)) tx.objectStore(STORE).delete(c.primaryKey)
          c.continue()
        }
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve()
      })
    } catch {
      /* ignore */
    }
  }
}
