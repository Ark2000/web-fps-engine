import type { Input } from '../ui/Input'
import type { GripSource } from './PhysicalInteraction'

export interface GripHandler {
  /** Return true only for a target you can grab. For centred input use
   * the crosshair, otherwise hit-test event.clientX/Y against the scene. */
  start(source: GripSource, event: PointerEvent | null, centered: boolean): boolean
  /** Unscaled relative motion, right/down, in CSS pixels. */
  move(dx: number, dy: number): void
  /** A cancellation must never trigger a tap or commit a mechanism. */
  end(cancel: boolean, stamp?: number): void
}
export type GripPhase = 'down' | 'move' | 'up' | 'cancel'
export interface GripInputOptions {
  /** Mouse / pen button to try before normal WFE input. Default left. */
  button?: number
  /** Canvas action to try as a centred grip. Default 'use'. */
  action?: string
  /** WFE action bound to a gamepad trigger. Default 'gripTrigger'. */
  trigger?: string
  /** CSS pixels per second at full stick deflection. */
  padSpeed?: number
}
interface PointerOwner {
  source: 'mouse' | 'touch'
  id: number
  x: number
  y: number
  virtual: boolean
}

/**
 * Optional input layer for physical interactions. Attach once to WFE Input.
 * The first accepted pointer owns the grip. Other input remains available
 * for movement, action bindings and menu navigation. Canvas hosts own
 * hit-testing and capture for their own buttons. Pair endFrame, releaseAll
 * and dispose with the matching WFE Input calls.
 */
export class GripInput {
  private owner: PointerOwner | { source: 'pad' } | null = null
  private readonly cleanup: (() => void)[] = []
  private readonly held = new Map<string, number>()
  private readonly edges = new Set<string>()
  private readonly action: string
  private readonly trigger: string
  private readonly padSpeed: number
  private waitForNeutral = false
  private waitForTrigger = false
  private disposed = false

  constructor(
    private readonly input: Input,
    private readonly handler: GripHandler,
    options: GripInputOptions = {},
  ) {
    this.action = options.action ?? 'use'
    this.trigger = options.trigger ?? 'gripTrigger'
    this.padSpeed = options.padSpeed ?? 425
    const target = input.target
    const doc = target.ownerDocument
    const win = doc.defaultView ?? window
    const listen = (t: EventTarget, type: string, fn: EventListener) => {
      t.addEventListener(type, fn, { capture: true })
      this.cleanup.push(() => t.removeEventListener(type, fn, { capture: true }))
    }
    // Claim before TouchPad or compatibility mouse events can start a turn.
    listen(target, 'pointerdown', (event) => {
      const e = event as PointerEvent
      if (!input.enabled || e.button !== (options.button ?? 0) || !this.start(e, false)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!input.locked) {
        try {
          target.setPointerCapture(e.pointerId)
        } catch {
          /* focus changed */
        }
      }
    })
    for (const phase of ['move', 'up', 'cancel'] as const) {
      listen(win, 'pointer' + phase, (event) => {
        const o = this.owner
        if (o && o.source !== 'pad' && !o.virtual) this.sample(o, phase, event as PointerEvent)
      })
    }
    listen(target, 'lostpointercapture', (event) => {
      const o = this.owner
      if (o && o.source !== 'pad' && !o.virtual && o.id === (event as PointerEvent).pointerId)
        this.cancelGrip()
    })
    // Chromium under pointer lock can still send mousedown and mousemove
    // after a prevented pointerdown. Drain only the accepted drag.
    listen(target, 'mousedown', (e) => {
      if (this.owner?.source === 'mouse' && (e as MouseEvent).button === (options.button ?? 0)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    })
    listen(win, 'mousemove', (e) => {
      if (this.owner?.source === 'mouse' && !this.owner.virtual) e.stopImmediatePropagation()
    })
    listen(win, 'blur', () => this.releaseAll())
    listen(doc, 'visibilitychange', () => {
      if (doc.visibilityState === 'hidden') this.releaseAll()
    })
    listen(win, 'gamepaddisconnected', () => {
      if (this.owner?.source === 'pad') this.cancelGrip()
      if (input.down(this.trigger)) input.releaseAll()
    })
    let locked = input.locked
    this.cleanup.push(
      input.onLock((next) => {
        if (locked && !next && this.owner?.source === 'mouse') this.cancelGrip()
        locked = next
      }),
    )
  }

  get source(): GripSource | null {
    return this.owner?.source ?? null
  }

  private start(e: PointerEvent, virtual: boolean): boolean {
    const source = virtual || e.pointerType === 'touch' ? 'touch' : 'mouse'
    if (this.owner || !this.handler.start(source, e, virtual || this.input.locked)) return false
    if (source === 'touch' && this.input.touch) this.input.touch.used = true
    this.owner = { id: e.pointerId, x: e.clientX, y: e.clientY, virtual, source }
    return true
  }
  private sample(o: PointerOwner, phase: Exclude<GripPhase, 'down'>, e: PointerEvent): boolean {
    if (e.pointerId !== o.id) return false
    const relative = o.source === 'mouse' && this.input.locked
    if (phase !== 'cancel' && (!relative || phase === 'move')) {
      const dx = relative ? e.movementX : e.clientX - o.x
      const dy = relative ? e.movementY : e.clientY - o.y
      o.x = e.clientX
      o.y = e.clientY
      if (dx || dy) this.handler.move(dx, dy)
    }
    if (phase !== 'move' && this.owner === o) {
      this.owner = null
      this.handler.end(phase === 'cancel', e.timeStamp)
    }
    return true
  }
  /** Terminate on loss of reach, forced handoff or a blocked interaction. */
  cancelGrip(): void {
    const o = this.owner
    if (!o) return
    this.owner = null
    if (o.source === 'pad') {
      this.waitForNeutral = this.waitForTrigger = true
    } else if (!o.virtual && this.input.target.hasPointerCapture?.(o.id)) {
      this.input.target.releasePointerCapture(o.id)
    }
    this.handler.end(true)
  }

  /** Route a Canvas control by its original name until pointerup or cancel.
   * A declined grip becomes a regular action, including taps between frames. */
  canvasButton(name: string, phase: GripPhase, e: PointerEvent): boolean {
    if (this.disposed || !this.input.enabled) return false
    const id = e.pointerId
    if (phase === 'down') {
      if (!this.input.binding(name) || this.held.has(name)) return false
      if (this.input.touch && e.pointerType === 'touch') this.input.touch.used = true
      if (name === this.action) {
        if (this.owner) return false
        if (this.start(e, true)) return true
      }
      this.held.set(name, id)
      this.edges.add(name)
    } else {
      const o = this.owner
      if (o && o.source !== 'pad' && o.virtual && o.id === id) return this.sample(o, phase, e)
      if (this.held.get(name) !== id) return false
      if (phase === 'up' || phase === 'cancel') {
        this.held.delete(name)
        if (phase === 'cancel') this.edges.delete(name)
      }
    }
    return true
  }

  /** Canvas-only state. Combine with the corresponding Input methods. */
  down(name: string): boolean {
    return this.held.has(name)
  }
  pressed(name: string): boolean {
    return this.edges.has(name)
  }

  /**
   * Pass the separate continuous pan from Input.lookRadians and the stick
   * rate times user gain. This consumes the pan in place during a pad drag
   * and until neutral, so releasing the trigger never whips the camera.
   */
  padGrip(pan: { dx: number; dy: number }, radiansPerSecond: number): boolean {
    if (this.disposed || !this.input.enabled) return false
    const down = this.input.down(this.trigger)
    if (!down) this.waitForTrigger = false
    if (
      !this.owner &&
      down &&
      !this.waitForTrigger &&
      this.input.pressed(this.trigger) &&
      this.handler.start('pad', null, true)
    )
      this.owner = { source: 'pad' }
    if (this.owner?.source === 'pad') {
      if (down) {
        const k = radiansPerSecond > 0 ? this.padSpeed / radiansPerSecond : 0
        this.handler.move(pan.dx * k, pan.dy * k * (this.input.invertY ? -1 : 1))
      } else {
        this.owner = null
        this.waitForNeutral = true
        this.handler.end(false)
      }
    } else if (!this.waitForNeutral) return false
    if (!this.waitForTrigger && !pan.dx && !pan.dy) this.waitForNeutral = false
    pan.dx = pan.dy = 0
    return true
  }
  endFrame(): void {
    if (!this.input.enabled) this.releaseAll()
    this.edges.clear()
  }
  releaseAll(): void {
    this.cancelGrip()
    this.held.clear()
    this.edges.clear()
  }
  dispose(): void {
    this.disposed = true
    this.releaseAll()
    for (const off of this.cleanup) off()
    this.cleanup.length = 0
  }
}
