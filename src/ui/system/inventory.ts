import type { UIInventory, UIInspect, UIGridItem } from './types.js'
import type { Navigation } from './navigation.js'
import type { UIRect } from '../canvas/index.js'
import { header, horizontal } from './chrome.js'
import { Paint, rect, midX, midY, bottom, right, clamp } from './paint.js'

function brackets(p: Paint, r: UIRect, valid: boolean) {
  const color = valid ? p.t.accent : p.t.warning
  const length = Math.min(r.width * 0.3, r.height * 0.3, p.k * 25)
  p.fill(r, color, 0.065)
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      const x = midX(r) + i * (r.width / 2 - 1),
        y = midY(r) + j * (r.height / 2 - 1)
      p.line(x, y, x - i * length, y, color, 1, 2)
      p.line(x, y, x, y - j * length, color, 1, 2)
      p.spot(x, y, length * 0.93, color, 0.18)
    }
}

function thumbnail(p: Paint, o: UIGridItem, b: UIRect) {
  if (!o.image) return
  const c = p.c
  c.save()
  c.translate(midX(b), midY(b))
  if (o.rotated) c.rotate(Math.PI / 2)
  const w = (o.rotated ? b.height : b.width) * 0.92,
    h = (o.rotated ? b.width : b.height) * 0.92
  c.shadowColor = '#0009'
  c.shadowBlur = 8
  c.shadowOffsetY = 4
  p.image(o.image, rect(-w * 0.5, -h * 0.5, w, h), false)
  c.restore()
}

/** A single calculated grid drives hits, external models and placement feedback. */
export function inventory(p: Paint, n: Navigation, q: UIInventory) {
  header(p)
  const { c, t, area: a, narrow, compact } = p
  const cols = q.columns,
    rows = q.rows
  if (!(cols >= 1 && rows >= 1 && cols <= 256 && rows <= 256)) return
  const scale = Math.min(
    (narrow ? a.width : a.width * 0.635) / cols,
    (a.height * (narrow ? 0.51 : 0.91)) / rows,
  )
  const w = scale * cols,
    h = scale * rows
  const b = rect(
    a.left + ((narrow ? a.width : a.width * 0.635) - w) * 0.5,
    narrow ? a.top + a.height * 0.032 : midY(a) - h * 0.5,
    w,
    h,
  )
  p.layout.grid = b
  const box = (o: { x: number; y: number; w: number; h: number }) =>
    rect(b.left + scale * o.x, b.top + scale * o.y, o.w * scale, o.h * scale)
  const occluded = (x: number, y: number) =>
    q.items.some((o) => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h)
  const ink = t.muted
  const opacity = t.contrast ? 0.68 : 0.24
  for (let i = 0; i <= cols; i++)
    for (let j = 0; j <= rows; j++) {
      const x = b.left + scale * i,
        y = b.top + scale * j
      if (j !== rows && !occluded(i, j + 0.5)) p.line(x, y, x, y + scale, ink, opacity)
      if (i !== cols && !occluded(i + 0.5, j)) p.line(x, y, x + scale, y, ink, opacity)
      if (occluded(i, j)) continue
      const len = Math.min(4 * p.k, scale * 0.041)
      p.line(x - len, y, x + len, y, ink, 0.65)
      p.line(x, y - len, x, y + len, ink, 0.65)
    }
  const current = q.items.find((o) => o.id === q.selected) ?? q.items[0]
  for (const o of q.items) {
    const r = box(o)
    p.register(o, r)
    if (!q.externalDrag) n.controls.get(o.id)!.cell = o
    const focus = p.active(o.id)
    if (o.id === current?.id && !q.target && !n.dragging) brackets(p, r, true)
    else if (focus || o.active) p.fill(r, t.text, 0.09)
    if (n.dragging?.item.id !== o.id) {
      if (o.image) thumbnail(p, o, r)
      else if (!q.transparent) {
        if (o.icon) p.symbol(o.icon, midX(r), midY(r) - scale * 0.1, scale * 0.37, focus ? t.accent : t.text)
        p.text(
          o.label,
          midX(r),
          midY(r) + (o.icon ? scale * 0.25 : 0),
          Math.min(scale * 0.243, p.body),
          t.text,
          r.width - 6,
          'center',
        )
      }
    }
  }
  if (q.target) brackets(p, box(q.target), q.target.valid)
  if (n.dragging) {
    const { item, dx, dy } = n.dragging
    const dest = {
      ...item,
      x: item.x + Math.round(dx / scale),
      y: item.y + Math.round(dy / scale),
    }
    const valid =
      dest.x >= 0 &&
      dest.y >= 0 &&
      dest.x + item.w <= cols &&
      dest.y + item.h <= rows &&
      !q.items.some(
        (o) =>
          o.id !== item.id &&
          o.x < dest.x + item.w &&
          o.x + o.w > dest.x &&
          o.y < dest.y + item.h &&
          o.y + o.h > dest.y,
      )
    brackets(p, box(dest), valid)
    const r = box(item)
    r.left += dx
    r.top += dy
    if (item.image) thumbnail(p, item, r)
    else p.text(item.label, midX(r), midY(r), p.body, t.text, r.width, 'center')
  }
  if (!current) return
  const d = narrow
    ? rect(a.left, bottom(b) + a.height * 0.028, a.width, bottom(a) - bottom(b) - a.height * 0.028)
    : rect(a.left + a.width * 0.685, a.top + a.height * 0.043, a.width * 0.315, a.height * 0.94)
  const line = q.actions?.length ? Math.max(43, p.body * 2.35) : 0
  const statsHeight = q.stats?.length ? Math.max(19, p.small * 1.97) : 0
  const py = bottom(d) - line - statsHeight
  const narrowHeight = Math.min(py - d.top, d.width * 0.39)
  const narrowStart = d.top + Math.max(0, (py - d.top - narrowHeight) * 0.365)
  const preview = narrow
    ? rect(d.left, narrowStart, d.width * 0.34, narrowHeight)
    : rect(d.left, d.top, d.width, clamp(py - d.top - p.body * 6, 0, (py - d.top) * 0.56))
  p.layout.preview = preview
  const image = q.preview || current.image
  if (image) {
    c.save()
    c.translate(midX(preview), midY(preview))
    c.rotate(-0.14)
    p.image(
      image,
      rect(-preview.width * 0.456, -preview.height * 0.44, preview.width * 0.912, preview.height * 0.88),
      false,
    )
    c.restore()
  }
  const x = narrow ? right(preview) + p.small : d.left
  const y = narrow
    ? narrowStart + clamp((preview.height - p.body * (current.detail ? 5 : 2)) * 0.34, 0, p.body * 1.6)
    : bottom(preview) + p.body * 0.45
  const width = right(d) - x,
    fs = narrow ? p.label * 1.27 : Math.min(p.display * 0.71, p.label * 1.7)
  p.text(current.label, x, y + fs * 0.5, fs, t.text, width, 'left', 'display', t.tracking)
  p.diamond(x + 4, y + fs * 1.38, Math.max(5, p.k * 7))
  p.beam(x, y + fs * 1.38, width, 0.65, 0.16)
  p.paragraph(
    current.detail,
    rect(x, y + fs * 1.82, width, py - y - fs * 1.82),
    p.body * 0.94,
    t.text,
    false,
    1.46,
  )
  if (q.stats?.length) {
    const width = d.width / q.stats.length
    for (const [i, stat] of q.stats.entries())
      p.text(
        stat.label + ' ' + stat.value,
        d.left + width * (i + 0.5),
        py + statsHeight * 0.45,
        p.small * 0.93,
        t.muted,
        width - 4,
        'center',
      )
  }
  if (q.actions)
    horizontal(p, q.actions, rect(d.left - 5, bottom(d) - line, d.width + 10, line), 'action', 'left')
}

export function inspect(p: Paint, q: UIInspect) {
  const { bounds: r, t, area: a, narrow, c } = p
  const fs = Math.min(p.display * 0.79, q.title.length > 12 ? a.width * 0.053 : p.display)
  const top = r.top + p.head * 0.56
  p.text(q.title, a.left, top, fs, t.text, a.width * (narrow ? 0.72 : 0.5), 'left', 'display', t.tracking)
  p.text(q.eyebrow, a.left, top - fs * 0.91, p.small, t.text, a.width * 0.53, 'left', 'mono', 0.27)
  p.text(q.status, right(a), top, p.small, t.muted, a.width * 0.27, 'right', 'mono', 0.05)
  p.diamond(a.left + 4, top + fs * 0.83, p.small * 0.36)
  p.beam(a.left, top + fs * 0.83, a.width * (narrow ? 0.77 : 0.46), 0.85, 0.24)
  const b = rect(a.left, a.top, a.width, a.height - (q.subtitle ? Math.max(39, p.body * 2.6) : 0))
  p.layout.specimen = b
  if (q.gesture) p.s.add({ ...q.gesture, ...b, focusable: false })
  c.save()
  c.translate(midX(b), midY(b))
  const distance = Math.min(b.width * 0.47, b.height * 0.825)
  for (const d of [-1, 1]) {
    c.save()
    if (d < 0) c.rotate(Math.PI)
    const v = p.time * 0.52,
      a = 0.12 + Math.sin(v) * 0.048
    c.beginPath()
    c.arc(0, 0, distance, a - 0.32, a + 0.32)
    c.strokeStyle = t.muted
    c.globalAlpha = 0.43
    c.lineWidth = 1
    c.stroke()
    c.globalAlpha = 1
    p.diamond(distance * Math.cos(a), distance * Math.sin(a), p.small * 0.32, t.accent, true)
    c.restore()
  }
  const scale = q.scale ?? 1
  c.rotate(q.rotation || 0)
  c.scale(scale, scale)
  p.image(q.image, rect(-b.width * 0.42, -b.height * 0.43, b.width * 0.84, b.height * 0.86), false)
  c.restore()
  if (q.subtitle) {
    const y = bottom(b) + (bottom(a) - bottom(b)) * 0.5
    const w = p.text(q.subtitle, midX(b), y, p.body, t.text, a.width * 0.87, 'center', 'font', 0.065)
    const l = Math.min(a.width * 0.115, (a.width - w) / 2 - p.body)
    if (l > 5) {
      p.beam(midX(b) - w / 2 - p.body - l, y, l, 0.52, 0.87)
      p.beam(midX(b) + w / 2 + p.body, y, l, 0.52, 0.13)
    }
  }
}
