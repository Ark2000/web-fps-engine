import type { UIRect } from './geometry.js'

export type UIDirection = 'left' | 'right' | 'up' | 'down'
export type UIPointerPhase = 'down' | 'move' | 'up' | 'cancel'

/** One visible, named interaction target. Register in paint order. */
export interface UIRegion extends UIRect {
  id: string
  label: string
  disabled?: boolean
  focusable?: boolean
  /** Left and right change a value instead of navigating away. */
  adjustable?: boolean
  /** Optional local hit clip in addition to the surface's current clip. */
  clip?: UIRect
  /** Explicit neighbours override geometric navigation, e.g. in an irregular inventory grid. */
  neighbors?: Partial<Record<UIDirection, string>>
}

export interface UIEvent {
  type: UIPointerPhase | 'activate' | 'focus' | 'adjust' | 'scroll'
  /** Empty for wheel events on the background. */
  id: string
  x: number
  y: number
  /** Logical pixels for scroll, -1 or +1 for adjust. */
  delta?: number
  region?: UIRegion
  original?: PointerEvent | KeyboardEvent | WheelEvent
  source?: 'pointer' | 'keyboard' | 'gamepad' | 'wheel'
}

export function canFocus(r: UIRegion): boolean {
  return !r.disabled && r.focusable !== false
}

export type Navigation = UIDirection | 'next' | 'previous' | 'first' | 'last'

/** Use the nearest forward target. Prefer the same column/row over a short diagonal jump. */
export function navigate(regions: readonly UIRegion[], from: UIRegion | undefined, nav: Navigation): UIRegion | undefined {
  const choices = regions.filter(canFocus)
  const n = choices.length
  if (!n) return
  if (nav === 'first') return choices[0]
  if (nav === 'last') return choices[n - 1]
  if (!from || !canFocus(from)) return nav === 'previous' ? choices[n - 1] : choices[0]
  if (nav === 'next' || nav === 'previous') {
    return choices[(choices.indexOf(from) + (nav === 'next' ? 1 : -1) + n) % n]
  }
  const explicit = from.neighbors?.[nav]
  const linked = explicit && choices.find(r => r.id === explicit)
  if (linked) return linked
  const horizontal = nav === 'left' || nav === 'right'
  const sign = nav === 'left' || nav === 'up' ? -1 : 1
  let best: UIRegion | undefined
  let closest = Infinity
  for (const r of choices) {
    const dx = r.left - from.left + (r.width - from.width) / 2
    const dy = r.top - from.top + (r.height - from.height) / 2
    const forward = sign * (horizontal ? dx : dy)
    if (forward <= 0) continue
    const side = Math.abs(horizontal ? dy : dx)
    const reach = (horizontal ? from.height + r.height : from.width + r.width) / 2
    const gap = Math.max(0, side - reach)
    const score = forward + side * 0.35 + gap * 3 + gap * gap / forward
    if (score < closest) {
      best = r
      closest = score
    }
  }
  return best
}

export type PadAction = UIDirection | 'accept' | 'back'

/** Host-polled standard gamepad. Only direction keys repeat on the supplied simulation clock. */
export class PadState {
  private held = 0
  private direction?: UIDirection
  private wait = 0

  read(pad: Gamepad | null | undefined, dt: number): PadAction | undefined {
    if (!pad || pad.connected === false) {
      this.held = this.wait = 0
      this.direction = undefined
      return
    }
    const pressed = (i: number) => !!pad.buttons[i]?.pressed || pad.buttons[i]?.value > 0.5
    const buttons = (pressed(0) ? 1 : 0) | (pressed(1) ? 2 : 0)
    const edge = buttons & ~this.held
    this.held = buttons
    if (edge) return edge & 2 ? 'back' : 'accept'
    let x = Number(pressed(15)) - Number(pressed(14))
    let y = Number(pressed(13)) - Number(pressed(12))
    if (!x && !y) {
      x = pad.axes[0] ?? 0
      y = pad.axes[1] ?? 0
    }
    let direction: UIDirection | undefined
    if (Math.max(Math.abs(x), Math.abs(y)) > (this.direction ? 0.38 : 0.56)) {
      direction = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up')
    }
    if (direction !== this.direction) {
      this.direction = direction
      this.wait = 0.38
      return direction
    }
    this.wait -= Math.max(0, Math.min(0.25, dt))
    if (direction && this.wait <= 0) {
      this.wait = 0.095
      return direction
    }
  }
}
