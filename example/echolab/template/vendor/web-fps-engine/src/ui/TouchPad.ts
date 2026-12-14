/**
 * TouchPad: the union of the three games' touch schemes.
 *
 * - Left half: movement stick, floating (appears under the thumb) or fixed (anchored bottom-left).
 * - Right half: drag to look (accumulated pixels, read with `look(out)`), quick tap = "use".
 * - Optional on-screen buttons are game DOM: bind them through `Input` actions (`touch: '#selector'`).
 *
 * Pointer Events only (`pointerType === 'touch'`), so mouse and pen never trigger it.
 */

export interface TouchPadOptions {
  /** Surface receiving touches (usually the canvas or a full-screen layer). */
  element: HTMLElement
  /** 'floating' (default) re-centres under the first touch; 'fixed' stays at `fixedAt`. */
  mode?: 'floating' | 'fixed'
  /** Stick travel radius in CSS px (default 56). */
  radius?: number
  /** Normalized deadzone (default 0.12). */
  deadzone?: number
  /** Fixed stick centre, px from the element's left and bottom edges (default { x: 96, y: 112 }). */
  fixedAt?: { x: number; y: number }
  /** Fraction of the width owned by the stick side (default 0.5). */
  split?: number
  /** Look multiplier applied to touch pixels (default 1). */
  lookScale?: number
  /** Tap thresholds (default 240 ms, 12 px). */
  tapMs?: number
  tapPx?: number
  /** Called on a right-side tap with element-relative coordinates. */
  onTap?: (x: number, y: number) => void
  /** Render a minimal stick visual (`.wfe-stick` / `.wfe-knob`, restylable) — default true. */
  visual?: boolean
}

interface Track {
  id: number
  x0: number
  y0: number
  x: number
  y: number
  t0: number
  moved: number
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export class TouchPad {
  /** Stick vector, x right, y forward (screen up), magnitude ≤ 1 after deadzone remap. */
  readonly stick = { x: 0, y: 0, active: false }
  /** Becomes true on the first touch (games switch HUD hints on it). */
  used = false
  enabled = true
  private readonly el: HTMLElement
  private readonly mode: 'floating' | 'fixed'
  private radius: number
  private dead: number
  private readonly fixedAt: { x: number; y: number }
  private readonly split: number
  private readonly lookScale: number
  private readonly tapMs: number
  private readonly tapPx: number
  private readonly onTap?: (x: number, y: number) => void
  private move: Track | null = null
  private lookT: Track | null = null
  private cx = 0
  private cy = 0
  private dx = 0
  private dy = 0
  private taps = 0
  private base: HTMLDivElement | null = null
  private knob: HTMLDivElement | null = null
  private readonly cleanup: (() => void)[] = []

  constructor(o: TouchPadOptions) {
    this.el = o.element
    this.mode = o.mode ?? 'floating'
    this.radius = o.radius ?? 56
    this.dead = o.deadzone ?? 0.12
    this.fixedAt = o.fixedAt ?? { x: 96, y: 112 }
    this.split = o.split ?? 0.5
    this.lookScale = o.lookScale ?? 1
    this.tapMs = o.tapMs ?? 240
    this.tapPx = o.tapPx ?? 12
    this.onTap = o.onTap
    this.el.style.touchAction = 'none'
    if (o.visual !== false && typeof document !== 'undefined') {
      this.buildVisual()
      if (this.mode === 'fixed') requestAnimationFrame(() => this.paint())
    }

    const opts: AddEventListenerOptions = { passive: false }
    this.listen(this.el, 'pointerdown', this.onDown as EventListener, opts)
    this.listen(window, 'pointermove', this.onMove as EventListener, opts)
    this.listen(window, 'pointerup', this.onUp as EventListener, opts)
    this.listen(window, 'pointercancel', this.onUp as EventListener, opts)
    this.listen(window, 'blur', this.reset, opts)
  }

  /** Accumulated look pixels since the last call (added to `out`, then zeroed). Zero allocation. */
  look(out: { dx: number; dy: number }): void {
    out.dx += this.dx * this.lookScale
    out.dy += this.dy * this.lookScale
    this.dx = 0
    this.dy = 0
  }

  /** Whether a tap happened since the last call. */
  consumeTap(): boolean {
    if (!this.taps) return false
    this.taps = 0
    return true
  }

  /** Release every touch (blur, overlay opened). */
  readonly reset = (): void => {
    this.move = null
    this.lookT = null
    this.stick.x = this.stick.y = 0
    this.stick.active = false
    this.dx = this.dy = 0
    this.taps = 0
    this.paint()
  }

  dispose(): void {
    for (const c of this.cleanup) c()
    this.cleanup.length = 0
    this.base?.remove()
    this.base = this.knob = null
  }

  // ---------------------------------------------------------------------------

  private listen(t: EventTarget, type: string, h: EventListener, o: AddEventListenerOptions): void {
    t.addEventListener(type, h, o)
    this.cleanup.push(() => t.removeEventListener(type, h, o))
  }

  private local(e: PointerEvent): { x: number; y: number; w: number; h: number } {
    const r = this.el.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch' || !this.enabled) return
    this.used = true
    const p = this.local(e)
    const tr: Track = { id: e.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, t0: now(), moved: 0 }
    if (p.x < p.w * this.split) {
      if (this.move) return
      this.move = tr
      if (this.mode === 'fixed') {
        this.cx = this.fixedAt.x
        this.cy = p.h - this.fixedAt.y
      } else {
        this.cx = p.x
        this.cy = p.y
      }
      this.stick.active = true
      this.updateStick(p.x, p.y)
    } else {
      if (this.lookT) return
      this.lookT = tr
    }
    try {
      this.el.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    e.preventDefault()
  }

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return
    if (this.move && e.pointerId === this.move.id) {
      const p = this.local(e)
      this.move.x = p.x
      this.move.y = p.y
      this.updateStick(p.x, p.y)
      e.preventDefault()
    } else if (this.lookT && e.pointerId === this.lookT.id) {
      const p = this.local(e)
      const mx = p.x - this.lookT.x
      const my = p.y - this.lookT.y
      this.lookT.x = p.x
      this.lookT.y = p.y
      this.lookT.moved += Math.abs(mx) + Math.abs(my)
      this.dx += mx
      this.dy += my
      e.preventDefault()
    }
  }

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return
    if (this.move && e.pointerId === this.move.id) {
      this.move = null
      this.stick.x = this.stick.y = 0
      this.stick.active = false
      this.paint()
    } else if (this.lookT && e.pointerId === this.lookT.id) {
      const t = this.lookT
      this.lookT = null
      if (e.type === 'pointerup' && now() - t.t0 <= this.tapMs && t.moved <= this.tapPx) {
        this.taps++
        this.onTap?.(t.x, t.y)
      }
    }
  }

  /** Recalibrate after rotation or a profile switch, without replacing
   * pointer listeners or stealing an active right-hand drag. */
  setStick(radius: number, deadzone = this.dead): void {
    if (!(Number.isFinite(radius) && radius > 0 && deadzone >= 0 && deadzone < 1)) return
    this.radius = radius
    this.dead = deadzone
    if (this.base && this.knob) {
      const k = Math.round(radius * 0.8)
      this.base.style.width = this.base.style.height = (radius * 2) + 'px'
      this.base.style.margin = -radius + 'px 0 0 ' + -radius + 'px'
      this.knob.style.width = this.knob.style.height = k + 'px'
      this.knob.style.margin = -k / 2 + 'px 0 0 ' + -k / 2 + 'px'
    }
    if (this.move) this.updateStick(this.move.x, this.move.y)
    else this.paint()
  }

  private updateStick(x: number, y: number): void {
    let vx = (x - this.cx) / this.radius
    let vy = (y - this.cy) / this.radius
    const m = Math.hypot(vx, vy)
    if (m > 1) {
      vx /= m
      vy /= m
      if (this.mode === 'floating') {
        // Drag the base along so the thumb never "loses" the stick.
        this.cx = x - vx * this.radius
        this.cy = y - vy * this.radius
      }
    }
    const mag = Math.min(1, m)
    if (mag < this.dead) {
      this.stick.x = this.stick.y = 0
    } else {
      const s = (mag - this.dead) / (1 - this.dead) / (mag || 1)
      this.stick.x = vx * s
      this.stick.y = -vy * s
    }
    this.paint()
  }

  private buildVisual(): void {
    const base = document.createElement('div')
    base.className = 'wfe-stick'
    const d = this.radius * 2
    base.style.cssText = `position:absolute;width:${d}px;height:${d}px;margin:${-this.radius}px 0 0 ${-this.radius}px;border-radius:50%;border:2px solid rgba(255,255,255,.28);background:rgba(0,0,0,.12);pointer-events:none;display:none;z-index:5`
    const knob = document.createElement('div')
    knob.className = 'wfe-knob'
    const k = Math.round(this.radius * 0.8)
    knob.style.cssText = `position:absolute;left:50%;top:50%;width:${k}px;height:${k}px;margin:${-k / 2}px 0 0 ${-k / 2}px;border-radius:50%;background:rgba(255,255,255,.35)`
    base.appendChild(knob)
    const parent = this.el.parentElement ?? document.body
    if (parent !== document.body && getComputedStyle(parent).position === 'static') parent.style.position = 'relative'
    parent.appendChild(base)
    this.base = base
    this.knob = knob
  }

  private paint(): void {
    if (!this.base || !this.knob) return
    if (!this.stick.active && this.mode === 'floating') {
      this.base.style.display = 'none'
      return
    }
    const off = this.el.offsetParent === this.base.parentElement ? { l: this.el.offsetLeft, t: this.el.offsetTop } : { l: 0, t: 0 }
    if (this.mode === 'fixed' && !this.stick.active) {
      const h = this.el.clientHeight
      this.cx = this.fixedAt.x
      this.cy = h - this.fixedAt.y
    }
    this.base.style.display = 'block'
    this.base.style.left = `${off.l + this.cx}px`
    this.base.style.top = `${off.t + this.cy}px`
    this.knob.style.transform = `translate(${this.stick.x * this.radius}px,${-this.stick.y * this.radius}px)`
  }
}
