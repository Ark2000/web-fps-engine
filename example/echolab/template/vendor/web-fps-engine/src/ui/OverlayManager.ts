/**
 * OverlayManager: modal stack semantics (pause, pointer release, back navigation). DOM-free: the game
 * renders its own HUDs and modals and reacts to the callbacks.
 *
 * - `pausesWorld` (default true): the world sim pauses while any such overlay is open. Signal's "live"
 *   modals (terminals, keypads you operate while the threat keeps moving) use `false`.
 * - `releasesPointer` (default true): pointer lock should be released while the overlay is open.
 *
 * Change callbacks fire only when the derived state actually changes, and stay consistent when an
 * `onOpen`/`onClose` handler itself pushes or pops (state is diffed against what was last emitted).
 */

export interface OverlayOptions {
  pausesWorld?: boolean
  releasesPointer?: boolean
  /** Back/Esc on this overlay: return `true` when handled (overlay stays), anything else pops it. */
  onBack?: () => boolean | void
  onOpen?: () => void
  onClose?: () => void
  /** Arbitrary game data. */
  data?: unknown
}

export interface OverlayEntry {
  readonly id: string
  readonly pausesWorld: boolean
  readonly releasesPointer: boolean
  readonly opts: OverlayOptions
}

export interface OverlayManagerOptions {
  /** World pause changed. */
  onPause?: (paused: boolean) => void
  /** Pointer lock wanted (`true` → re-lock on the next gesture, `false` → release now). */
  onPointer?: (wantLocked: boolean) => void
  /** Top of the stack changed. */
  onChange?: (top: string | null, stack: readonly OverlayEntry[]) => void
}

export class OverlayManager {
  onPause: ((paused: boolean) => void) | null
  onPointer: ((wantLocked: boolean) => void) | null
  onChange: ((top: string | null, stack: readonly OverlayEntry[]) => void) | null
  private readonly stack: OverlayEntry[] = []
  private lastPaused = false
  private lastPointer = true
  private lastTop: string | null = null
  private flushing = false
  private dirty = false

  constructor(o: OverlayManagerOptions = {}) {
    this.onPause = o.onPause ?? null
    this.onPointer = o.onPointer ?? null
    this.onChange = o.onChange ?? null
  }

  /** Open an overlay on top. Re-pushing an open id moves it to the top (onOpen not re-fired). */
  push(id: string, o: OverlayOptions = {}): void {
    const i = this.index(id)
    const entry: OverlayEntry = {
      id,
      pausesWorld: o.pausesWorld !== false,
      releasesPointer: o.releasesPointer !== false,
      opts: o,
    }
    if (i >= 0) {
      this.stack.splice(i, 1)
      this.stack.push(entry)
    } else {
      this.stack.push(entry)
      o.onOpen?.()
    }
    this.flush()
  }

  /** Close the top overlay, or a specific one. Returns the closed id. */
  pop(id?: string): string | null {
    const i = id === undefined ? this.stack.length - 1 : this.index(id)
    if (i < 0) return null
    const [e] = this.stack.splice(i, 1)
    e.opts.onClose?.()
    this.flush()
    return e.id
  }

  /** Top overlay id. */
  get top(): string | null {
    return this.stack.length ? this.stack[this.stack.length - 1].id : null
  }

  get topEntry(): OverlayEntry | null {
    return this.stack.length ? this.stack[this.stack.length - 1] : null
  }

  get size(): number {
    return this.stack.length
  }

  get entries(): readonly OverlayEntry[] {
    return this.stack
  }

  has(id: string): boolean {
    return this.index(id) >= 0
  }

  /** Whether the world should be paused. */
  get paused(): boolean {
    for (const e of this.stack) if (e.pausesWorld) return true
    return false
  }

  /** Whether pointer lock is appropriate (no open overlay releases it). */
  get wantsPointer(): boolean {
    for (const e of this.stack) if (e.releasesPointer) return false
    return true
  }

  /** Back navigation (Esc, gamepad B, touch back). Returns true if an overlay consumed it. */
  back(): boolean {
    const e = this.topEntry
    if (!e) return false
    if (e.opts.onBack?.() === true) return true
    this.pop(e.id)
    return true
  }

  /** Close everything (top first). */
  clear(): void {
    while (this.stack.length) {
      const e = this.stack.pop() as OverlayEntry
      e.opts.onClose?.()
    }
    this.flush()
  }

  private index(id: string): number {
    for (let i = this.stack.length - 1; i >= 0; i--) if (this.stack[i].id === id) return i
    return -1
  }

  private flush(): void {
    if (this.flushing) {
      this.dirty = true
      return
    }
    this.flushing = true
    try {
      do {
        this.dirty = false
        const paused = this.paused
        const pointer = this.wantsPointer
        const top = this.top
        if (paused !== this.lastPaused) {
          this.lastPaused = paused
          this.onPause?.(paused)
        }
        if (pointer !== this.lastPointer) {
          this.lastPointer = pointer
          this.onPointer?.(pointer)
        }
        if (top !== this.lastTop) {
          this.lastTop = top
          this.onChange?.(top, this.stack)
        }
      } while (this.dirty)
    } finally {
      this.flushing = false
    }
  }
}
