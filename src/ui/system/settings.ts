import type { UISettings, UISetting } from './types.js'
import { Paint, rect, midX, midY, right, bottom, idx, clamp } from './paint.js'
import { header } from './chrome.js'
import { listRows } from './lists.js'
import type { Navigation } from './navigation.js'
import type { UIRect } from '../canvas/index.js'

function diagram(p: Paint, r: UIRect, icon: string, ratio: number) {
  const { c, t } = p,
    x = midX(r),
    y = midY(r)
  const scale = Math.min(r.width / 440, r.height / 302)
  if (scale <= 0) return
  c.save()
  c.translate(x, y)
  c.scale(scale, scale)
  p.spot(-42, -16, 182, t.muted, 0.08)
  p.beam(-214, 0, 428, 0.36, 0.23, t.text)
  if (icon === 'sound') {
    for (let m = 0; m < 6; m++) {
      c.strokeStyle = m === 0 ? t.accent : t.muted
      c.globalAlpha = m ? 0.17 : 0.9
      c.lineWidth = m ? 1 : 1.55
      c.beginPath()
      const a = p.time * 0.43
      for (let i = -190; i <= 190; i++) {
        const v = i / 190
        c.lineTo(
          i,
          Math.pow(1 - v * v, 2) *
            (Math.sin(i * 0.067 + a + m * 0.47) + 0.56 * Math.cos(i * 0.12 - a) + 0.23 * Math.sin(i * 0.19)) *
            58 *
            (0.3 + 0.86 * ratio),
        )
      }
      c.stroke()
    }
  } else if (icon === 'camera') {
    for (let i = 6; i >= 0; i--) {
      const position = [-104, -79, -31, 4, 42, 98, 139][i]
      const height = [131, 126, 121, 109, 94, 62, 43][i]
      const w = height * [0.36, 0.36, 0.25, 0.36, 0.41, 0.28, 0.35][i]
      const v = position + ((ratio - 0.5) * 16 * (i - 3)) / 3
      const g = c.createLinearGradient(v - w, -height * 0.4, v + w, height * 0.55)
      g.addColorStop(0, '#fff8d21f')
      g.addColorStop(0.29, '#72829313')
      g.addColorStop(0.65, '#04070b45')
      g.addColorStop(1, '#d1e7fb16')
      c.beginPath()
      c.ellipse(v, 0, w, height, 0.035, 0, Math.PI * 2)
      c.fillStyle = g
      c.fill()
      c.strokeStyle = t.muted
      c.globalAlpha = i === 0 ? 0.79 : 0.26
      c.lineWidth = 1
      c.stroke()
      c.globalAlpha = 1
      if (i === 0 || i === 4) {
        c.beginPath()
        c.ellipse(v + 4, 0, w - 2, height - 2, 0.035, Math.PI * 0.66, Math.PI * 1.43)
        c.strokeStyle = t.text
        c.globalAlpha = 0.45
        c.stroke()
        c.globalAlpha = 1
        p.spot(v - w, -height * 0.18, 22, t.text, 0.42)
        p.spot(v - w, -height * 0.18, 7, t.text, 0.95)
      }
    }
    p.diamond(191, 0, 7, t.text, true)
  } else {
    const target = icon === 'controls'
    const glow = ratio * 32
    for (let i = 0; i < 4; i++) {
      const r = 61 + i * 19.5 + i * glow * 0.23
      c.lineWidth = 1
      c.strokeStyle = t.muted
      c.globalAlpha = 0.36 - i * 0.05
      c.beginPath()
      if (target) c.arc(0, 0, r, 0, Math.PI * 2)
      else c.rect(-1.34 * r, -0.775 * r, r * 2.68, r * 1.55)
      c.stroke()
    }
    c.globalAlpha = 1
    for (let i = 0; i < (target ? 60 : 31); i++) {
      if (target) {
        c.rotate(Math.PI / 30)
        p.line(0, 104, 0, 104 + (i % 5 === 0 ? 12 : 5), i < ratio * 60 ? t.accent : t.muted, 0.63)
      } else {
        const x = -147 + 9.8 * i
        p.line(x, 65, x + 5, 65, t.muted, 0.55)
        p.line(x, -65, x + 5, -65, t.muted, 0.55)
      }
    }
    p.symbol(icon || 'display', 0, 0, 56, t.text)
    p.spot(0, 0, 45, t.text, 0.14)
  }
  c.restore()
}

function setting(p: Paint, n: Navigation, row: UISetting, r: UIRect, i: number) {
  const { t, k, narrow } = p
  const selected = p.active(row.id) || !!row.active
  const color = selected ? t.accent : t.text
  let px = Math.min(p.label * 1.02, r.height * 0.45)
  if (narrow) px = Math.min(px, r.width * 0.05)
  const cy = midY(r) + (p.s.pressed(row.id) ? 1.5 : 0)
  const pad = px * 0.69
  const left = r.left + pad + (narrow ? 0 : 2.09 * px)
  const x = right(r) - pad,
    w = r.width * (narrow ? 0.47 : 0.49)
  const track = rect(x - w, cy - r.height * 0.5, w, r.height)
  const adjustable = ['range', 'toggle', 'choice'].includes(row.type)
  p.register(row, r, adjustable)
  const control = n.controls.get(row.id)!
  control.row = row
  control.track = track
  if (selected) {
    p.beam(r.left, midY(r) + Math.min(r.height * 0.39, px * 0.91), r.width)
    p.spot(r.left + r.width * 0.27, midY(r), px * 2.05, t.accent, 0.062)
    if (narrow) p.diamond(r.left + 4, midY(r), 5)
  }
  if (!narrow)
    p.text(
      row.index ?? idx(i),
      r.left + pad,
      cy,
      p.small,
      selected ? t.accent : t.muted,
      1.55 * px,
      'left',
      'mono',
      0.09,
    )
  p.text(row.label, left, cy, px, color, track.left - left - px * 0.46, 'left', 'font', 0.045)
  if (row.type === 'range') {
    const v = row.format ? row.format(row.value) : String(row.value) + (row.unit || '')
    p.font(px * 0.83, 'mono')
    const labelWidth = Math.min(w * 0.48, Math.max(px * 2.3, p.c.measureText(v).width + px * 0.33))
    const lineWidth = track.width - labelWidth - px * 0.65
    const m = clamp((row.value - row.min) / (row.max - row.min || 1), 0, 1)
    const u = track.left + m * lineWidth
    track.width = lineWidth
    p.line(track.left, cy, track.left + lineWidth, cy, t.muted, 0.46, 1.4)
    p.line(track.left, cy, u, cy, color, 0.92, 1.6)
    if (selected) p.spot(u, cy, px, t.accent, 0.24)
    p.diamond(u, cy, px * 0.325, color)
    p.text(v, x, cy, px * 0.87, color, labelWidth, 'right', 'mono')
  } else if (row.type === 'choice' || row.type === 'toggle') {
    const title =
      row.type === 'choice'
        ? (row.options.find((o) => o.id === row.value)?.label ?? row.value)
        : (row.labels?.[row.value ? 1 : 0] ?? (row.value ? 'I' : 'O'))
    const width = Math.min(w, Math.max(px * 6.76, p.body * (title.length + 3)))
    p.symbol('left', x - width + px * 0.4, cy, px * 0.88, color)
    p.symbol('right', x - px * 0.35, cy, px * 0.88, color)
    p.text(title, x - width * 0.5, cy, px * 0.9, color, width - 2 * px, 'center', 'font', 0.05)
    track.left = x - width
    track.width = width
  } else if (row.type === 'binding') {
    const size = Math.min(px * 0.76, p.body)
    if (row.listening) {
      p.text(row.value, x, cy, size, t.accent, w, 'right', 'mono', 0.05)
    } else {
      p.font(size, 'mono')
      const len = p.c.measureText(row.value).width
      if (len + size < w) p.keycap(row.value, x - Math.max(size * 1.44, len + size * 0.75), cy, size, color)
      else p.text(row.value, x, cy, size, color, w, 'right', 'mono')
    }
    if (row.hint && w > px * 5) p.text(row.hint, track.left, cy, p.small, t.muted, Math.max(0, w * 0.53))
  } else {
    if (row.value) p.text(row.value, x - px, cy, px * 0.89, color, w - px, 'right')
    p.symbol('right', x - px * 0.33, cy, px * 0.89, color)
  }
}

export function settings(p: Paint, n: Navigation, q: UISettings) {
  header(p)
  const { area: a, narrow, compact, k, body, t } = p,
    rows = q.rows
  const active = rows.find((o) => o.id === p.hot) ?? rows.find((o) => o.id === q.selected) ?? rows[0]
  const icon = q.tabs?.find((o) => o.active)?.icon || 'display'
  const inset = Math.min(k * 20, a.width * 0.03)
  const band = compact ? 5 : Math.max(8, a.height * 0.064)
  const reserve = narrow && rows.some((row) => row.detail) ? clamp(body * 3.35, 40, a.height * 0.24) : 0
  const h = a.height - band * 1.45 - reserve
  const rowHeight = clamp(
    h / Math.max(1, rows.length),
    compact ? 39 : Math.max(45, p.body * 2.22),
    Math.max(52, 80 * k),
  )
  const total = Math.min(h, rowHeight * rows.length)
  const r = rect(
    a.left - inset,
    a.top + band + (h - total) * 0.39,
    narrow ? a.width + inset : a.width * 0.568,
    total,
  )
  listRows(p, n, rows, r, rowHeight, (_, b, i) => setting(p, n, rows[i], b, i))
  if (!active) return
  const detail = active.detail || q.subtitle
  if (!narrow) {
    const d = rect(a.left + a.width * 0.659, a.top + a.height * 0.103, a.width * 0.335, a.height * 0.817)
    const diagramBox = rect(d.left, d.top, d.width, d.height * 0.655)
    const ratio =
      active.type === 'range'
        ? clamp((active.value - active.min) / (active.max - active.min || 1), 0, 1)
        : 0.58
    if (active.image || q.image) p.image(active.image || q.image, diagramBox, false)
    else diagram(p, diagramBox, icon, ratio)
    const y = bottom(diagramBox) + p.small * 0.71
    p.paragraph(detail, rect(d.left, y, d.width, bottom(a) - y), p.body * 0.96, t.text)
  } else if (reserve)
    p.paragraph(detail, rect(a.left, bottom(a) - reserve + 6, a.width, reserve - 6), p.body * 0.93, t.muted)
}
