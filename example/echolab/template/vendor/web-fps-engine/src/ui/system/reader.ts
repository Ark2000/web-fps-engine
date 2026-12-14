import { wrapText, type UIEvent, type UIRect } from '../canvas/index.js'
import { clamp, right, bottom, type Paint } from './paint.js'

/** Independent scroll position for overflowing prose beside a selectable list. */
export class Reader {
  private id = ''
  private fingerprint = ''
  private line = 0
  private max = 0
  private visible = 0
  private size = 1
  private drag?: { pointer: number; y: number; line: number }
  private active = false
  begin() {
    this.active = false
  }
  reset() {
    this.drag = undefined
    this.fingerprint = ''
    this.active = false
  }
  draw(p: Paint, body: string | undefined, region: UIRect, size: number, id: string, label: string) {
    if (!body || region.height < size * 0.94 || region.width < 1) return
    const step = size * 1.49
    const visible = Math.max(1, 1 + Math.floor((region.height - size) / step))
    p.font(size)
    const lines = wrapText(p.c, body, region.width)
    this.size = step
    this.max = Math.max(0, lines.length - visible)
    this.visible = visible
    const key = (p.screen.selected || '') + '\n' + body
    if (this.fingerprint !== key) {
      this.line = 0
      this.fingerprint = key
      this.drag = undefined
    }
    this.line = clamp(this.line, 0, this.max)
    for (let i = 0; i < Math.min(visible, lines.length); i++) {
      p.text(
        lines[this.line + i],
        region.left,
        region.top + size * 0.54 + step * i,
        size,
        p.t.text,
        region.width,
      )
    }
    if (!this.max) return
    this.id = id
    this.active = true
    p.s.add({ ...region, id, label, adjustable: true, clip: p.s.safeArea })
    p.layout.body = region
    const x = right(region) + Math.min(p.margin * 0.5, 10)
    const len = Math.min(region.height, Math.max(10, (region.height * visible) / lines.length))
    const y = region.top + ((region.height - len) * this.line) / this.max
    p.line(x, region.top, x, bottom(region), p.t.muted, 0.45)
    p.line(x, y, x, y + len, p.t.accent, 1, p.active(id) ? 3 : 1.6)
  }
  key(e: KeyboardEvent, focused: string) {
    if (!this.active || this.id !== focused || e.ctrlKey || e.metaKey || e.altKey) return false
    const d: Record<string, number> = {
      ArrowUp: -1,
      ArrowDown: 1,
      PageDown: Math.max(1, this.visible - 1),
      PageUp: -Math.max(1, this.visible - 1),
      Home: -this.max,
      End: this.max,
    }
    const delta = d[e.code]
    if (!delta) return false
    const next = clamp(this.line + delta, 0, this.max)
    if (next === this.line) return false
    this.line = next
    return true
  }
  handle(e: UIEvent) {
    if (!this.active || e.id !== this.id) return false
    const pointer = (e.original as PointerEvent | undefined)?.pointerId
    if (e.type === 'down' && pointer !== undefined && !this.drag)
      this.drag = { pointer, y: e.y, line: this.line }
    else if (this.drag && pointer === this.drag.pointer) {
      if (e.type === 'move' || e.type === 'up')
        this.line = clamp(this.drag.line + Math.round((this.drag.y - e.y) / this.size), 0, this.max)
      if (e.type === 'cancel' || e.type === 'up') this.drag = undefined
    } else if (e.type === 'adjust' || e.type === 'scroll') {
      const delta = e.delta || 0
      const amount =
        e.type === 'adjust' ? delta : Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / this.size))
      this.line = clamp(this.line + amount, 0, this.max)
    }
    return true
  }
}
