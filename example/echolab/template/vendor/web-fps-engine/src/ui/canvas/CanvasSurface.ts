import { containsPoint, insetRect, intersectRects, type UIInsets, type UIRect } from './geometry.js'
import { canFocus, navigate, PadState, type Navigation, type UIPointerPhase, type UIRegion, type UIEvent } from './input.js'

interface Contact {
  region: UIRegion
  x: number
  y: number
  original: PointerEvent
  suppress: boolean
}

/**
 * An immediate-mode drawing surface with retained focus and per-pointer ownership.
 * The host supplies events and decides whether to capture a pointer or stop propagation.
 * No document, rendering loop, game state, or Three.js dependency.
 */
export class CanvasSurface {
  readonly ctx: CanvasRenderingContext2D
  /** Optional target for Escape or the gamepad's B button. */
  backId = ''
  private viewport: UIRect
  private insets: UIInsets = {}
  private safe: UIRect
  private ratio = 1
  private clipBounds: UIRect
  private drawing = false
  private disposed = false
  private readonly list: UIRegion[] = []
  private readonly byId = new Map<string, UIRegion>()
  private readonly contacts = new Map<number, Contact>()
  private releasing?: Contact
  private readonly pad = new PadState()
  private epoch = 0
  private focused = ''
  private hovered = ''
  private mouse?: { x: number; y: number }

  constructor(readonly canvas: HTMLCanvasElement, private readonly emit: (event: UIEvent) => void) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('wfe: CanvasSurface requires an available 2D canvas context')
    this.ctx = ctx
    this.viewport = this.safe = this.clipBounds = { left: 0, top: 0, width: canvas.width, height: canvas.height }
  }

  get width(): number { return this.viewport.width }
  get height(): number { return this.viewport.height }
  get dpr(): number { return this.ratio }
  get safeArea(): UIRect { return this.safe }
  get regions(): readonly UIRegion[] { return this.list }
  get focusId(): string { return this.focused }
  get hoverId(): string { return this.hovered }

  /** Set logical dimensions and backing store. The host owns the canvas display size and position. */
  resize(width: number, height: number, dpr = globalThis.devicePixelRatio || 1): void {
    if (this.disposed) return
    if (!(Number.isFinite(width) && Number.isFinite(height) && width >= 0 && height >= 0)) {
      throw new RangeError('wfe: CanvasSurface dimensions must be finite and nonnegative')
    }
    if (!(dpr > 0 && Number.isFinite(dpr))) dpr = 1
    if (this.width !== width || this.height !== height) {
      this.cancel()
      this.byId.clear()
      this.list.length = 0
      this.viewport = this.clipBounds = { left: 0, top: 0, width, height }
      this.safe = insetRect(this.viewport, this.insets)
    }
    this.ratio = dpr
    const w = Math.round(width * dpr)
    const h = Math.round(height * dpr)
    if (this.canvas.width !== w) this.canvas.width = w
    if (this.canvas.height !== h) this.canvas.height = h
  }

  /** Insets are for layout. Full-bleed backgrounds can still extend under a display cutout. */
  setSafeArea(insets: UIInsets = {}): void {
    this.insets = { ...insets }
    this.safe = insetRect(this.viewport, insets)
  }

  begin(): void {
    if (this.disposed) throw new Error('wfe: CanvasSurface is disposed')
    if (this.drawing) this.end()
    this.drawing = true
    this.byId.clear()
    this.list.length = 0
    this.clipBounds = this.viewport
    const c = this.ctx
    c.save()
    // Use actual rounded pixel sizes so right/bottom edges align at fractional DPR.
    c.setTransform(this.canvas.width / this.width || 1, 0, 0, this.canvas.height / this.height || 1, 0, 0)
    c.clearRect(0, 0, this.width, this.height)
    c.beginPath()
  }

  end(): void {
    if (!this.drawing) return
    this.ctx.restore()
    this.drawing = false
    const active = this.region(this.focused)
    if (!active || !canFocus(active)) this.focused = ''
    if (this.mouse) this.hovered = this.at(this.mouse.x, this.mouse.y)?.id ?? ''
  }

  /** Nested, axis-aligned clips constrain both pixels and every region added by draw. */
  clip(rect: UIRect, draw: (ctx: CanvasRenderingContext2D) => void): void {
    const parent = this.clipBounds
    const b = intersectRects(parent, rect)
    if (!(b.width > 0 && b.height > 0)) return
    this.clipBounds = b
    const c = this.ctx
    c.save()
    try {
      c.beginPath()
      c.rect(b.left, b.top, b.width, b.height)
      c.clip()
      c.beginPath()
      draw(c)
    } finally {
      c.restore()
      this.clipBounds = parent
    }
  }

  /** Use unique, stable IDs within a frame. Completely clipped targets are omitted. */
  add(region: UIRegion): void {
    if (this.disposed) return
    let bounds = intersectRects(this.clipBounds, region)
    if (region.clip) bounds = intersectRects(bounds, region.clip)
    if (!(bounds.width > 0 && bounds.height > 0)) return
    if (!region.id || this.byId.has(region.id)) {
      throw new Error('wfe: expected a unique nonempty UI region ID, received "' + region.id + '"')
    }
    const visible = { ...region, ...bounds }
    this.list.push(visible)
    this.byId.set(visible.id, visible)
  }

  /** Topmost visible region. A disabled region also shields the controls behind it. */
  at(x: number, y: number): UIRegion | undefined {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i]
      if (containsPoint(r, x, y)) return r.disabled ? undefined : r
    }
  }

  region(id: string): UIRegion | undefined {
    return this.byId.get(id)
  }

  pressed(id: string): boolean {
    for (const p of this.contacts.values()) if (p.region.id === id) return true
    return false
  }

  /** Silent programmatic focus. May be set before drawing a page, reconciled at end(). */
  focus(id: string): void {
    const target = this.region(id)
    if (!target || canFocus(target)) this.focused = id
  }

  /** Convert viewport pixels to the local coordinate space, including scaled or inset canvases. */
  local(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect()
    return {
      x: r.width ? (clientX - r.left) * this.width / r.width : -1,
      y: r.height ? (clientY - r.top) * this.height / r.height : -1,
    }
  }

  /** Suppress activation during a move or up handler, e.g. when a drag or scroll wins. */
  suppressActivation(pointerId: number): void {
    const contact = this.releasing?.original.pointerId === pointerId ? this.releasing : this.contacts.get(pointerId)
    if (contact) contact.suppress = true
  }

  private sendPointer(type: UIPointerPhase | 'activate' | 'focus', contact: Contact): void {
    const { region, x, y, original } = contact
    this.emit({ type, id: region.id, region, x, y, original, source: 'pointer' })
  }

  pointer(phase: UIPointerPhase, e: PointerEvent): boolean {
    if (this.disposed) return false
    const id = e.pointerId
    const p = this.contacts.get(id)
    const { x, y } = this.local(e.clientX, e.clientY)
    if (e.pointerType !== 'touch') {
      this.mouse = phase === 'cancel' ? undefined : { x, y }
      this.hovered = this.mouse ? this.at(x, y)?.id ?? '' : ''
    }
    if (phase === 'down') {
      if (p) return true
      if (e.button > 0) return false
      const region = this.at(x, y)
      if (!region) return false
      if (e.pointerType === 'touch') this.clearHover()
      const contact = { x, y, region, original: e, suppress: false }
      this.contacts.set(id, contact)
      if (canFocus(region) && this.focused !== region.id) {
        this.focused = region.id
        this.sendPointer('focus', contact)
      }
      if (this.contacts.get(id) === contact) this.sendPointer('down', contact)
      return true
    }
    if (!p) return false
    p.x = x
    p.y = y
    p.original = e
    if (phase === 'move') {
      this.sendPointer(phase, p)
      return true
    }
    // Release ownership first. A callback can synchronously change page, dispose, or cancel.
    this.contacts.delete(id)
    const epoch = this.epoch
    const click = phase === 'up' && !p.suppress && this.at(x, y)?.id === p.region.id
    // Touchscreen coalescing can hide all intermediate moves. Let the up handler
    // recognise a drag without exposing that released contact through pressed().
    const previous = this.releasing
    this.releasing = p
    try {
      this.sendPointer(phase, p)
    } finally {
      this.releasing = previous
    }
    if (click && !p.suppress && epoch === this.epoch && this.at(x, y)?.id === p.region.id) this.sendPointer('activate', p)
    return true
  }

  wheel(e: WheelEvent): boolean {
    if (this.disposed) return false
    const { x, y } = this.local(e.clientX, e.clientY)
    if (!containsPoint(this.viewport, x, y)) return false
    const region = this.at(x, y)
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.height
      : this.height / this.canvas.getBoundingClientRect().height)
    this.emit({ type: 'scroll', id: region?.id ?? '', x, y, delta, original: e, region, source: 'wheel' })
    return true
  }

  private command(nav: Navigation | 'accept' | 'back', original?: KeyboardEvent): boolean {
    const current = this.region(this.focused)
    const source = original ? 'keyboard' : 'gamepad'
    const send = (type: 'focus' | 'activate' | 'adjust', r: UIRegion, delta?: number) => {
      this.clearHover()
      this.emit({ type, source, original, region: r, id: r.id, x: r.left + r.width / 2, y: r.top + r.height / 2, delta })
    }
    if (nav === 'back' || nav === 'accept') {
      const target = nav === 'back' ? this.region(this.backId) : current
      if (!target || target.disabled || (nav === 'accept' && !canFocus(target))) return false
      if (!original?.repeat) send('activate', target)
      return true
    }
    if (current?.adjustable && canFocus(current) && (nav === 'left' || nav === 'right')) {
      send('adjust', current, nav === 'left' ? -1 : 1)
      return true
    }
    const target = navigate(this.list, current, nav)
    if (!target) return false
    if (this.focused !== target.id) {
      this.focused = target.id
      send('focus', target)
    }
    return true
  }

  key(e: KeyboardEvent): boolean {
    if (this.disposed || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return false
    switch (e.code || e.key) {
      case 'Tab': return this.command(e.shiftKey ? 'previous' : 'next', e)
      case 'ArrowLeft': return this.command('left', e)
      case 'ArrowRight': return this.command('right', e)
      case 'ArrowUp': return this.command('up', e)
      case 'ArrowDown': return this.command('down', e)
      case 'Home': return this.command('first', e)
      case 'End': return this.command('last', e)
      case 'Escape': return this.command('back', e)
      case ' ':
      case 'Space':
      case 'Enter':
      case 'NumpadEnter': return this.command('accept', e)
      default: return false
    }
  }

  /** Poll once per UI frame, including while the simulation is paused. dt is in seconds. */
  gamepad(pad: Gamepad | null | undefined, dt: number): boolean {
    if (this.disposed) return false
    const action = this.pad.read(pad, dt)
    return action ? this.command(action) : false
  }

  private clearHover(): void {
    this.mouse = undefined
    this.hovered = ''
  }

  /** Clear all held pointers before emitting their cancellation callbacks. */
  cancel(): void {
    this.epoch++
    this.clearHover()
    const held = [...this.contacts.values()]
    this.contacts.clear()
    for (const p of held) this.sendPointer('cancel', p)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.cancel()
    this.end()
    this.list.length = 0
    this.byId.clear()
    this.focused = this.backId = ''
  }
}
