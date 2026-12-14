import { containsPoint, type CanvasSurface, type UIEvent, type UIRect } from '../canvas/index.js'
import type { UIAction, UIGridItem, UIOption, UISetting, UISystemLayout, UIScreen } from './types.js'
import { clamp, midX, right } from './paint.js'
import { Reader } from './reader.js'

type Control = {
  option: UIOption
  rect: UIRect
  row?: UISetting
  track?: UIRect
  cell?: UIGridItem
}
type Finger = {
  x: number
  y: number
  list: boolean
  offset: number
  kind: 'pending' | 'scroll' | 'range' | 'drag'
  control: Control
  lastValue?: number
}
type Scroll = {
  items: readonly UIOption[]
  rect: UIRect
  row: number
  limit: number
}
export function rangeValue(row: Extract<UISetting, { type: 'range' }>, value: number) {
  const step = row.step > 0 ? row.step : 1
  const snapped = row.min + Math.round((value - row.min) / step) * step
  return clamp(Number(snapped.toFixed(10)), row.min, row.max)
}

/** Per-screen, per-contact input ownership. No callbacks are bound to the document. */
export class Navigation {
  readonly reader = new Reader()
  readonly controls = new Map<string, Control>()
  readonly fingers = new Map<number, Finger>()
  scroll = 0
  list?: Scroll
  lastSelected = ''
  selected = ''
  page = ''
  cursor = ''
  lastHover = ''
  private assignedBack = ''
  dragging?: { item: UIGridItem; dx: number; dy: number }
  screen?: UIScreen
  constructor(
    readonly s: CanvasSurface,
    readonly send: (a: UIAction) => void,
    readonly layout: UISystemLayout,
  ) {}
  reset() {
    this.scroll = 0
    this.reader.reset()
    this.list = undefined
    this.screen = undefined
    this.page = this.cursor = this.lastHover = this.lastSelected = this.selected = ''
    this.dragging = undefined
    this.controls.clear()
    this.fingers.clear()
    this.s.focus('')
  }
  begin(screen: UIScreen) {
    const key = screen.kind + '/' + (screen.page ?? '')
    if (key !== this.page) {
      this.reset()
      this.page = key
    }
    this.controls.clear()
    this.reader.begin()
    this.screen = screen
    this.list = undefined
    // Auto-wire a page back action unless the host supplied its own route.
    if (!this.s.backId || this.s.backId === this.assignedBack) {
      this.assignedBack = screen.back?.id || ''
      this.s.backId = this.assignedBack
    } else this.assignedBack = ''
    this.selected = screen.selected || ''
    if (this.s.hoverId !== this.lastHover) {
      this.cursor = this.lastHover = this.s.hoverId
    }
    const options = screen.kind === 'settings' ? screen.rows : screen.items
    return (
      this.cursor ||
      this.s.focusId ||
      this.selected ||
      options?.find((r) => r.active && !r.disabled)?.id ||
      options?.find((r) => !r.disabled)?.id ||
      ''
    )
  }
  register = (o: UIOption, r: UIRect, adjust = false, focus = true) => {
    this.controls.set(o.id, { option: o, rect: r })
    this.s.add({
      ...r,
      clip: this.s.safeArea,
      id: o.id,
      label: o.label,
      adjustable: adjust,
      disabled: o.disabled,
      focusable: focus,
    })
  }
  setList(items: readonly UIOption[], r: UIRect, h: number) {
    const limit = items.length * h - r.height > 1e-5 ? items.length * h - r.height : 0
    if (!Array.from(this.fingers.values()).some((f) => f.kind === 'scroll'))
      this.scroll = Math.round(this.scroll / h) * h
    this.list = { items, rect: r, row: h, limit }
    this.layout.list = r
    if (this.lastSelected !== this.selected) {
      this.lastSelected = this.selected
      this.reveal(this.selected)
    }
    this.scroll = clamp(this.scroll, 0, limit)
    return this.scroll
  }
  reveal(id: string, pad = 0) {
    const l = this.list
    if (!l) return
    const i = l.items.findIndex((o) => o.id === id)
    if (i < 0) return
    const top = i * l.row
    const margin = Math.min(l.row * pad, Math.max(0, (l.rect.height - l.row) / 2))
    if (top < this.scroll + margin) this.scroll = top - margin
    else if (top + l.row > this.scroll + l.rect.height - margin)
      this.scroll = top + l.row - l.rect.height + margin
    this.scroll = clamp(this.scroll, 0, l.limit)
  }
  key(e: KeyboardEvent) {
    if (this.reader.key(e, this.s.focusId)) return true
    const l = this.list
    if (!l || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return false
    let i = l.items.findIndex((o) => o.id === this.s.focusId)
    const k = e.code
    const dir = k === 'PageDown' || k === 'ArrowDown' ? 1 : k === 'PageUp' || k === 'ArrowUp' ? -1 : 0
    if (k === 'Home') i = 0
    else if (k === 'End') i = l.items.length - 1
    else if (dir && i >= 0)
      i = clamp(
        i + dir * (k.startsWith('Page') ? Math.max(1, Math.floor(l.rect.height / l.row) - 1) : 1),
        0,
        l.items.length - 1,
      )
    else return false
    if (l.items[i]?.id === this.s.focusId && !k.startsWith('Page')) return false
    while (l.items[i]?.disabled) i += dir || (k === 'End' ? -1 : 1)
    if (!l.items[i]) return false
    this.cursor = l.items[i].id
    this.reveal(this.cursor)
    this.s.focus(this.cursor)
    return true
  }
  handle(e: UIEvent): boolean {
    if (this.reader.handle(e)) {
      if (e.type === 'focus') this.cursor = e.id
      return true
    }
    const { s } = this
    if (e.type === 'scroll') {
      if (this.list && this.list.limit > 0 && containsPoint(this.list.rect, e.x, e.y)) {
        const d = e.delta || 0
        const lines = Math.sign(d) * Math.max(1, Math.round(Math.abs(d) / this.list.row))
        this.scroll = clamp(this.scroll + lines * this.list.row, 0, this.list.limit)
        return true
      }
      return false
    }
    const pointer = (e.original as PointerEvent)?.pointerId ?? -1
    const f = this.fingers.get(pointer)
    const control = f?.control ?? this.controls.get(e.id)
    if (!control || control.option.disabled) return false
    const { row, track, cell } = control
    if (e.type === 'focus') {
      this.cursor = e.id
      if (e.source !== 'pointer') this.reveal(e.id, 1)
      return true
    }
    if (
      this.screen?.kind === 'inventory' &&
      this.screen.externalDrag &&
      e.source === 'pointer' &&
      this.screen.items.some((o) => o.id === e.id)
    )
      return false
    if (e.type === 'activate' || e.type === 'adjust') {
      const offset = track && e.source === 'pointer' && e.x >= track.left && e.x < midX(track) ? -1 : 1
      if (row) this.adjust(row, e.delta ?? offset, e.source === 'pointer')
      else if (e.type === 'activate') this.send({ id: e.id })
      return true
    }
    if (e.type === 'down') {
      const list = !!(this.list?.limit && containsPoint(this.list.rect, e.x, e.y))
      const kind =
        row?.type === 'range' && track && e.x >= track.left - 5 && e.x <= right(track) + 5 && !list
          ? 'range'
          : 'pending'
      const finger: Finger = {
        x: e.x,
        y: e.y,
        offset: this.scroll,
        list,
        kind,
        control,
      }
      this.fingers.set(pointer, finger)
      if (kind === 'range' && row && track) this.setRange(row, track, e.x, finger)
      return true
    }
    if (!f) return false
    if (e.type === 'cancel' || e.type === 'up') this.fingers.delete(pointer)
    if (e.type === 'cancel') {
      if (f.kind === 'drag') this.dragging = undefined
      return true
    }
    const dx = e.x - f.x,
      dy = e.y - f.y
    if (f.kind === 'pending' && Math.hypot(dx, dy) > 5) {
      if (f.list && Math.abs(dy) > Math.abs(dx)) f.kind = 'scroll'
      else if (cell && !this.dragging) f.kind = 'drag'
      else if (row?.type === 'range' && track) f.kind = 'range'
      if (f.kind !== 'pending') s.suppressActivation(pointer)
    }
    if (f.kind === 'scroll' && this.list) this.scroll = clamp(f.offset - dy, 0, this.list.limit)
    else if (
      row?.type === 'range' &&
      track &&
      (f.kind === 'range' || (e.type === 'up' && f.kind === 'pending' && e.x >= track.left - 5))
    ) {
      this.setRange(row, track, e.x, f)
    } else if (f.kind === 'drag' && cell && this.layout.grid && this.screen?.kind === 'inventory') {
      this.dragging = { item: cell, dx, dy }
      if (e.type === 'up') {
        this.dragging = undefined
        const grid = this.layout.grid
        this.send({
          id: cell.id,
          drop: {
            x: cell.x + Math.round((dx * this.screen.columns) / grid.width),
            y: cell.y + Math.round((dy * this.screen.rows) / grid.height),
          },
        })
      }
    }
    return true
  }
  private setRange(row: UISetting, track: UIRect, x: number, finger: Finger) {
    if (row.type !== 'range') return
    const value = rangeValue(
      row,
      row.min + clamp((x - track.left) / Math.max(1, track.width), 0, 1) * (row.max - row.min),
    )
    if (value === (finger.lastValue ?? row.value)) return
    finger.lastValue = value
    this.send({ id: row.id, value })
  }
  private adjust(row: UISetting, d: number, pointer: boolean) {
    const id = row.id
    if (row.type === 'range') {
      if (!pointer) this.send({ id, value: rangeValue(row, row.value + d * row.step) })
    } else if (row.type === 'toggle') this.send({ id, value: !row.value })
    else if (row.type === 'choice') {
      const a = row.options,
        i = a.findIndex((o) => o.id === row.value)
      if (a.length) this.send({ id, value: a[(i + d + a.length) % a.length].id })
    } else this.send({ id })
  }
}
