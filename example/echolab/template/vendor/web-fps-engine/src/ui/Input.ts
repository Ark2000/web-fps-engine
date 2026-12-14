/**
 * Input: keyboard / mouse / pointer-lock / gamepad / touch → named actions and a look delta.
 *
 * Pointer lock is a single state machine driven by ONE `pointerlockchange` listener on the document
 * (no dual listeners racing on `click` + `change`). States: `unlocked → requesting → locked → unlocked`.
 * `pointerlockerror`, a rejected `requestPointerLock()` promise and Chrome's ~1 s re-lock cooldown all fall
 * back to `unlocked`; while unlocked, drag-look (hold a mouse button and move) keeps the game playable.
 *
 * Per frame: call `update(dt)` once (gamepad poll, arrow-key look), read `down/pressed/look/move`, then
 * `endFrame()` to clear edge flags. `look(out)` and `move(out)` write into caller objects (zero allocation).
 */
import { TouchPad, type TouchPadOptions } from './TouchPad'

export interface ActionBinding {
  /** `KeyboardEvent.code` values, e.g. 'KeyW', 'ArrowUp', 'Space', 'ShiftLeft'. */
  keys?: string[]
  /** Mouse buttons (0 left, 1 middle, 2 right). Only counted while locked unless `mouseUnlocked`. */
  mouse?: number[]
  /** Standard-mapping gamepad button indices. */
  pad?: number[]
  /** 'tap' = right-half tap; otherwise a CSS selector of an on-screen button element. */
  touch?: string
  /** Count mouse buttons even when the pointer is not locked. */
  mouseUnlocked?: boolean
}

export type LockState = 'unlocked' | 'requesting' | 'locked'

export interface InputOptions {
  /** Element that owns pointer lock and mouse look (usually the canvas). */
  target: HTMLElement
  actions: Record<string, ActionBinding>
  /** Multiplier applied to mouse pixels (default 1). The controller applies its own rad/px. */
  sensitivity?: number
  invertY?: boolean
  /** Hold-a-button drag look while unlocked (default true). */
  dragLook?: boolean
  /** Arrow-key look speed in "pixels" per second (default 600; 0 disables). Arrows also stay bindable. */
  arrowLook?: number
  /** Gamepad right-stick look speed in pixels per second (default 900). */
  padLook?: number
  /** Touch controls; `true` = defaults on `target`, false = off. Default: on when the device has touch. */
  touch?: boolean | Partial<TouchPadOptions>
  /** Clamp of a single mouse event's movement, guards against browser spikes (default 250 px). */
  spikeClamp?: number
  /** Action names for movement axes used by `move()` (default forward/back/left/right). */
  axes?: { forward: string; back: string; left: string; right: string }
}

interface ActionState {
  binding: ActionBinding
  down: boolean
  pressed: boolean
  released: boolean
  /** Number of physical sources currently holding it (keys + buttons + touch). */
  holds: number
}

const TEXT_INPUT = /^(INPUT|TEXTAREA|SELECT)$/

/** Radians per CSS pixel for pointers, radians per second at full
 * deflection for continuous sources. TouchPad.lookScale defaults to 1. */
export interface LookRates {
  mouse: number
  drag: number
  touch: number
  horizontal: number
  vertical: number
  stick: number
}

export class Input {
  readonly target: HTMLElement
  readonly touch: TouchPad | null
  sensitivity: number
  invertY: boolean
  dragLook: boolean
  arrowLook: number
  padLook: number
  /** Set false to ignore all input (cutscenes); held states are released. */
  private _enabled = true
  private _state: LockState = 'unlocked'
  private readonly actions = new Map<string, ActionState>()
  private readonly byKey = new Map<string, ActionState[]>()
  private readonly byMouse = new Map<number, ActionState[]>()
  private readonly heldKeys = new Set<string>()
  private readonly heldMouse = new Set<number>()
  private readonly padHeld: boolean[] = []
  private readonly touchButtons: { el: Element; st: ActionState; id: number }[] = []
  private readonly lockListeners: ((locked: boolean) => void)[] = []
  private readonly cleanup: (() => void)[] = []
  private readonly spike: number
  private readonly axes: { forward: string; back: string; left: string; right: string }
  private ldx = 0
  private ldy = 0
  private dragging = false
  private padX = 0
  private padY = 0
  private padLX = 0
  private padLY = 0
  private arrowDx = 0
  private arrowDy = 0
  private lastUnlock = -1e9

  constructor(o: InputOptions) {
    this.target = o.target
    this.sensitivity = o.sensitivity ?? 1
    this.invertY = !!o.invertY
    this.dragLook = o.dragLook !== false
    this.arrowLook = o.arrowLook ?? 600
    this.padLook = o.padLook ?? 900
    this.spike = o.spikeClamp ?? 250
    this.axes = o.axes ?? { forward: 'forward', back: 'back', left: 'left', right: 'right' }
    for (const name of Object.keys(o.actions)) this.bind(name, o.actions[name])

    const hasTouch = typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0 || 'ontouchstart' in window)
    const wantTouch = o.touch === undefined ? hasTouch : !!o.touch
    if (wantTouch) {
      const t = typeof o.touch === 'object' ? o.touch : {}
      this.touch = new TouchPad({ element: this.target, ...t })
    } else this.touch = null

    const doc = this.target.ownerDocument
    this.on(doc, 'pointerlockchange', this.onLockChange)
    this.on(doc, 'pointerlockerror', this.onLockError)
    this.on(window, 'keydown', this.onKeyDown as EventListener)
    this.on(window, 'keyup', this.onKeyUp as EventListener)
    this.on(this.target, 'mousedown', this.onMouseDown as EventListener)
    this.on(window, 'mouseup', this.onMouseUp as EventListener)
    this.on(doc, 'mousemove', this.onMouseMove as EventListener)
    this.on(this.target, 'contextmenu', ((e: Event) => e.preventDefault()) as EventListener)
    this.on(window, 'blur', this.releaseAll)
    this.on(doc, 'visibilitychange', () => {
      if (doc.visibilityState === 'hidden') this.releaseAll()
    })
    this.bindTouchButtons()
  }

  // --- actions ---------------------------------------------------------------

  /** Add or replace an action binding at runtime (rebinding menus). */
  bind(name: string, b: ActionBinding): void {
    this.unbind(name)
    const st: ActionState = { binding: b, down: false, pressed: false, released: false, holds: 0 }
    this.actions.set(name, st)
    for (const k of b.keys ?? []) push(this.byKey, k, st)
    for (const m of b.mouse ?? []) push(this.byMouse, m, st)
  }

  unbind(name: string): void {
    const st = this.actions.get(name)
    if (!st) return
    for (const list of this.byKey.values()) remove(list, st)
    for (const list of this.byMouse.values()) remove(list, st)
    this.actions.delete(name)
  }

  binding(name: string): ActionBinding | undefined {
    return this.actions.get(name)?.binding
  }

  /** Held right now. */
  down(a: string): boolean {
    return this.actions.get(a)?.down ?? false
  }

  /** Went down since the last `endFrame()` (or `consumePressed`). */
  pressed(a: string): boolean {
    return this.actions.get(a)?.pressed ?? false
  }

  /** Went up since the last `endFrame()`. */
  released(a: string): boolean {
    return this.actions.get(a)?.released ?? false
  }

  /** `pressed(a)`, clearing the edge so only one consumer sees it. */
  consumePressed(a: string): boolean {
    const st = this.actions.get(a)
    if (!st || !st.pressed) return false
    st.pressed = false
    return true
  }

  /** −1..1 from two actions (digital), e.g. `axis('left', 'right')`. */
  axis(neg: string, pos: string): number {
    return (this.down(pos) ? 1 : 0) - (this.down(neg) ? 1 : 0)
  }

  /**
   * Movement intent (x right, y forward), merging keys, gamepad left stick and the touch stick.
   * Length ≤ 1. Writes into `out`.
   */
  move(out: { x: number; y: number }): void {
    let x = this.axis(this.axes.left, this.axes.right) + this.padLX
    let y = this.axis(this.axes.back, this.axes.forward) - this.padLY
    if (this.touch?.stick.active) {
      x += this.touch.stick.x
      y += this.touch.stick.y
    }
    const m = Math.hypot(x, y)
    if (m > 1) {
      x /= m
      y /= m
    }
    out.x = x
    out.y = y
  }

  /** Accumulated look delta in pixels since the last call (sensitivity & invert applied). Zero allocation. */
  look(out: { dx: number; dy: number }): void {
    out.dx = 0
    out.dy = 0
    if (this.touch) this.touch.look(out)
    out.dx += (this.ldx + this.arrowDx + this.padX) * this.sensitivity
    out.dy += (this.ldy + this.arrowDy + this.padY) * this.sensitivity
    if (this.invertY) out.dy = -out.dy
    this.ldx = this.ldy = 0
    this.arrowDx = this.arrowDy = this.padX = this.padY = 0
  }

  /** Consume all look channels once in radians. This alternative to look()
   * preserves native pointer deltas for physical dragging. Rates replace
   * pixel sensitivity; gain is the user's dimensionless adjustment.
   * If pan is supplied, write keyboard / stick angular travel there and
   * leave only direct mouse and touch travel in out. */
  lookRadians(out: { dx: number; dy: number }, rates: LookRates, gain = 1,
    pointer?: { x: number; y: number }, pan?: { dx: number; dy: number }): void {
    if (pointer) {
      pointer.x = this.ldx
      pointer.y = this.ldy
    }
    out.dx = out.dy = 0
    this.touch?.look(out)
    const scale = this.locked ? rates.mouse : rates.drag
    const pad = this.padLook > 0 ? rates.stick / this.padLook : 0
    const arrow = this.arrowLook > 0 ? 1 / this.arrowLook : 0
    const gainY = gain * (this.invertY ? -1 : 1)
    const dx = (this.padX * pad + this.arrowDx * arrow * rates.horizontal) * gain
    const dy = (this.padY * pad + this.arrowDy * arrow * rates.vertical) * gainY
    out.dx = (out.dx * rates.touch + this.ldx * scale) * gain + (pan ? 0 : dx)
    out.dy = (out.dy * rates.touch + this.ldy * scale) * gainY + (pan ? 0 : dy)
    if (pan) {
      pan.dx = dx
      pan.dy = dy
    }
    this.ldx = this.ldy = 0
    this.arrowDx = this.arrowDy = this.padX = this.padY = 0
  }

  /** Per-frame integration: gamepad poll, arrow-key look, touch taps. Call once before reading. */
  update(dt: number): void {
    if (!this._enabled) return
    if (this.arrowLook > 0) {
      const ax = (this.heldKeys.has('ArrowRight') ? 1 : 0) - (this.heldKeys.has('ArrowLeft') ? 1 : 0)
      const ay = (this.heldKeys.has('ArrowDown') ? 1 : 0) - (this.heldKeys.has('ArrowUp') ? 1 : 0)
      this.arrowDx += ax * this.arrowLook * dt
      this.arrowDy += ay * this.arrowLook * dt
    }
    if (this.touch && this.touch.consumeTap()) {
      for (const st of this.actions.values()) if (st.binding.touch === 'tap') this.edge(st)
    }
    this.pollPad(dt)
  }

  /** Clear `pressed`/`released` edges. Call at the end of each frame. */
  endFrame(): void {
    for (const st of this.actions.values()) {
      st.pressed = false
      st.released = false
    }
  }

  get enabled(): boolean {
    return this._enabled
  }

  set enabled(v: boolean) {
    if (v === this._enabled) return
    this._enabled = v
    if (!v) this.releaseAll()
    if (this.touch) this.touch.enabled = v
  }

  // --- pointer lock --------------------------------------------------------

  get lockState(): LockState {
    return this._state
  }

  get locked(): boolean {
    return this._state === 'locked'
  }

  /** Whether the user is on touch (no pointer lock needed). */
  get touchMode(): boolean {
    return !!this.touch?.used
  }

  /** Request pointer lock (call from a user gesture). Resolves with the resulting lock state. */
  lock(): Promise<boolean> {
    if (this._state === 'locked') return Promise.resolve(true)
    if (this.touchMode || typeof this.target.requestPointerLock !== 'function') return Promise.resolve(false)
    // Chrome refuses re-lock within ~1 s of an Esc unlock; don't burn the gesture on a certain failure.
    if (performance.now() - this.lastUnlock < 1100) return Promise.resolve(false)
    if (this._state === 'requesting') return this.waitLock()
    this._state = 'requesting'
    const wait = this.waitLock()
    try {
      const r = this.target.requestPointerLock() as unknown as Promise<void> | undefined
      if (r && typeof r.catch === 'function') {
        r.catch(() => {
          if (this._state === 'requesting') this.setState('unlocked')
        })
      }
    } catch {
      this.setState('unlocked')
    }
    return wait
  }

  unlock(): void {
    if (this._state === 'requesting') this.setState('unlocked')
    const doc = this.target.ownerDocument
    if (doc.pointerLockElement === this.target) doc.exitPointerLock()
  }

  /** Subscribe to lock changes. Returns an unsubscribe function. */
  onLock(cb: (locked: boolean) => void): () => void {
    this.lockListeners.push(cb)
    return () => remove(this.lockListeners, cb)
  }

  /** Release every held key/button and zero look (blur, overlay, visibility). */
  readonly releaseAll = (): void => {
    this.heldKeys.clear()
    this.heldMouse.clear()
    this.padHeld.length = 0
    for (const st of this.actions.values()) {
      if (st.down) st.released = true
      st.down = false
      st.holds = 0
    }
    this.dragging = false
    this.ldx = this.ldy = this.arrowDx = this.arrowDy = this.padX = this.padY = 0
    this.padLX = this.padLY = 0
    this.touch?.reset()
  }

  dispose(): void {
    this.unlock()
    for (const c of this.cleanup) c()
    this.cleanup.length = 0
    this.touch?.dispose()
  }

  // ---------------------------------------------------------------------------

  private on(t: EventTarget, type: string, h: EventListener): void {
    t.addEventListener(type, h)
    this.cleanup.push(() => t.removeEventListener(type, h))
  }

  private waitLock(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const off = this.onLock((locked) => {
        off()
        resolve(locked)
      })
    })
  }

  private setState(s: LockState): void {
    const was = this._state === 'locked'
    this._state = s
    const is = s === 'locked'
    if (was && !is) this.lastUnlock = performance.now()
    if (was !== is || s === 'unlocked') {
      if (!is) this.releaseMouse()
      const ls = this.lockListeners.slice()
      for (const cb of ls) cb(is)
    }
  }

  private readonly onLockChange = (): void => {
    const locked = this.target.ownerDocument.pointerLockElement === this.target
    if (locked && this._state !== 'locked') this.setState('locked')
    else if (!locked && this._state !== 'unlocked') this.setState('unlocked')
  }

  private readonly onLockError = (): void => {
    if (this._state !== 'locked') this.setState('unlocked')
  }

  private hold(st: ActionState): void {
    st.holds++
    if (!st.down) this.edge(st)
  }

  private edge(st: ActionState): void {
    st.down = st.holds > 0
    st.pressed = true
  }

  private unhold(st: ActionState): void {
    st.holds = Math.max(0, st.holds - 1)
    if (st.holds === 0 && st.down) {
      st.down = false
      st.released = true
    }
  }

  private releaseMouse(): void {
    for (const b of this.heldMouse) for (const st of this.byMouse.get(b) ?? []) this.unhold(st)
    this.heldMouse.clear()
    this.dragging = false
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this._enabled || isTextTarget(e.target)) return
    const list = this.byKey.get(e.code)
    // Stop page scroll / browser shortcuts for bound keys (and arrows when they drive look). Esc stays native.
    if (e.code !== 'Escape' && (list?.length || (this.arrowLook > 0 && e.code.startsWith('Arrow')))) e.preventDefault()
    if (e.repeat || this.heldKeys.has(e.code)) return
    this.heldKeys.add(e.code)
    if (list) for (const st of list) this.hold(st)
  }

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (!this.heldKeys.delete(e.code)) return
    const list = this.byKey.get(e.code)
    if (list) for (const st of list) this.unhold(st)
  }

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (!this._enabled) return
    if (this._state !== 'locked' && this.dragLook) this.dragging = true
    if (this.heldMouse.has(e.button)) return
    const list = this.byMouse.get(e.button)
    if (!list) return
    let any = false
    for (const st of list) {
      if (this._state === 'locked' || st.binding.mouseUnlocked) {
        this.hold(st)
        any = true
      }
    }
    if (any) this.heldMouse.add(e.button)
  }

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.buttons === 0) this.dragging = false
    if (!this.heldMouse.delete(e.button)) return
    for (const st of this.byMouse.get(e.button) ?? []) this.unhold(st)
  }

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this._enabled) return
    if (this._state === 'locked' || (this.dragging && e.buttons !== 0)) {
      const c = this.spike
      const mx = e.movementX
      const my = e.movementY
      this.ldx += mx > c ? c : mx < -c ? -c : mx
      this.ldy += my > c ? c : my < -c ? -c : my
    }
  }

  private bindTouchButtons(): void {
    const doc = this.target.ownerDocument
    for (const st of this.actions.values()) {
      const sel = st.binding.touch
      if (!sel || sel === 'tap') continue
      let el: Element | null = null
      try {
        el = doc.querySelector(sel)
      } catch {
        el = null
      }
      if (!el) continue
      const rec = { el, st, id: -1 }
      this.touchButtons.push(rec)
      const down = (e: Event): void => {
        const pe = e as PointerEvent
        if (!this._enabled || rec.id !== -1) return
        rec.id = pe.pointerId
        this.hold(st)
        e.preventDefault()
        e.stopPropagation()
      }
      const up = (e: Event): void => {
        if ((e as PointerEvent).pointerId !== rec.id) return
        rec.id = -1
        this.unhold(st)
      }
      this.on(el, 'pointerdown', down)
      this.on(window, 'pointerup', up)
      this.on(window, 'pointercancel', up)
    }
  }

  private pollPad(dt: number): void {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return
    let pads: (Gamepad | null)[]
    try {
      pads = navigator.getGamepads() as (Gamepad | null)[]
    } catch {
      return
    }
    let gp: Gamepad | null = null
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i]!.connected) {
        gp = pads[i]
        break
      }
    }
    if (!gp) {
      this.padLX = this.padLY = 0
      return
    }
    const dz = (v: number): number => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85)
    this.padLX = dz(gp.axes[0] ?? 0)
    this.padLY = dz(gp.axes[1] ?? 0)
    this.padX += dz(gp.axes[2] ?? 0) * this.padLook * dt
    this.padY += dz(gp.axes[3] ?? 0) * this.padLook * dt
    const btn = gp.buttons
    for (let b = 0; b < btn.length; b++) {
      const on = btn[b].pressed
      if (on === !!this.padHeld[b]) continue
      this.padHeld[b] = on
      for (const st of this.actions.values()) {
        const pb = st.binding.pad
        if (!pb || pb.indexOf(b) < 0) continue
        if (on) this.hold(st)
        else this.unhold(st)
      }
    }
  }
}

function isTextTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  return !!el && !!el.tagName && (TEXT_INPUT.test(el.tagName) || el.isContentEditable)
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const l = m.get(k)
  if (l) l.push(v)
  else m.set(k, [v])
}

function remove<V>(list: V[], v: V): void {
  const i = list.indexOf(v)
  if (i >= 0) list.splice(i, 1)
}
