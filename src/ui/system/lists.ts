import { idx, Paint, rect, right, bottom, midX, midY, clamp } from './paint.js'
import { header, horizontal } from './chrome.js'
import type { Navigation } from './navigation.js'
import type { UIOption, UIMenu, UIDialog } from './types.js'
import type { UIRect } from '../canvas/index.js'

export function listRows(
  p: Paint,
  n: Navigation,
  items: readonly UIOption[],
  r: UIRect,
  h: number,
  paint: (o: UIOption, b: UIRect, i: number) => void,
) {
  if (!items.length || !r.height || h <= 0) return
  if (items.length * h > r.height) h = r.height / Math.max(1, Math.floor(r.height / h + 1e-6))
  const offset = n.setList(items, r, h)
  const first = clamp(Math.floor(offset / h + 1e-6), 0, items.length - 1),
    last = Math.min(items.length, Math.ceil((offset + r.height) / h - 1e-6))
  p.s.clip(r, () => {
    for (let i = first; i < last; i++) {
      const box = rect(r.left, r.top + i * h - offset, r.width, h)
      p.c.save()
      if (items[i].disabled) p.c.globalAlpha *= 0.48
      paint(items[i], box, i)
      p.c.restore()
    }
  })
  if (n.list?.limit) {
    const x = right(r) + Math.max(4, p.k * 9),
      length = Math.min(r.height, Math.max(16, (r.height * r.height) / (r.height + n.list.limit)))
    const y = r.top + ((r.height - length) * offset) / n.list.limit
    p.line(x, r.top, x, bottom(r), p.t.muted, 0.3)
    p.line(x, y, x, y + length, p.t.accent, 0.9, 2)
  }
}
export function optionRow(p: Paint, o: UIOption, b: UIRect, i: number, mode: 'menu' | 'save' | 'journal') {
  const { t, k, c } = p
  const focus = p.active(o.id),
    on = !o.disabled && (focus || o.active || o.id === p.screen.selected)
  const px = Math.min(mode === 'journal' ? p.body * 1.07 : p.label * 1.072, b.height * 0.49)
  const pad = Math.max(9, px * 0.64),
    left = b.left + pad
  const down = p.s.pressed(o.id)
  const color = on ? t.accent : o.warning ? t.warning : t.text
  const y = midY(b) + (down ? 2 : 0)
  p.register(o, b)
  if (on) {
    const strength = focus ? 1 : 0.65
    p.beam(
      b.left,
      midY(b) + (o.detail ? b.height * 0.427 : Math.min(px * 0.79, b.height * 0.39)),
      b.width,
      strength,
      0.41 + (t.reducedMotion ? 0 : Math.sin(p.time * 1.7) * 0.04),
    )
    p.spot(left, y, px, t.accent, down ? 0.4 : 0.14)
    p.diamond(left, y, Math.max(5, k * 8), t.accent, !focus)
    if (down) p.fill(rect(b.left, midY(b) - px * 0.7, b.width * 0.62, px * 1.4), t.accent, 0.07)
  }
  let x = left + Math.max(15, px * 1.05)
  const index = o.index ?? idx(i)
  if (index) {
    p.text(
      index,
      x,
      y,
      Math.min(px * 0.73, p.small),
      on ? t.accent : t.muted,
      px * 1.58,
      'left',
      'mono',
      0.12,
    )
    x += px * 1.84
  }
  if (mode === 'journal') {
    p.line(x - px * 0.36, y - px * 0.45, x - px * 0.36, y + px * 0.45, color, 0.46)
    x += px * 0.56
  }
  if (o.image) {
    const h = b.height * 0.655,
      w = Math.min(b.width * 0.24, h * 1.79)
    p.image(o.image, rect(x, y - h / 2, w, h))
    x += w + pad
  } else if (o.icon) {
    p.symbol(o.icon, x + px * 0.5, y, px, color)
    x += px * 1.56
  }
  const margin = mode === 'menu' ? Math.min(50, b.width * 0.076) : p.small
  if (focus && !t.reducedMotion) x += Math.min(3, k * 3)
  let avail = right(b) - x - margin
  if (o.completed) {
    p.symbol('check', right(b) - margin - px * 0.5, y, px * 0.82, t.accent)
    avail -= px * 1.3
  }
  if (o.hint && avail > px * 6) {
    const rightWidth = Math.min(avail * 0.37, p.small * o.hint.length)
    p.text(o.hint, x + avail, y, p.small, t.muted, rightWidth, 'right', 'mono')
    avail -= rightWidth + p.small
  }
  if (o.detail && b.height > px * 1.67) {
    p.text(o.label, x, y - px * 0.4, px * 0.89, color, avail, 'left', 'font', 0.045)
    p.text(o.detail, x, y + px * 0.52, Math.min(px * 0.61, p.small), on ? t.text : t.muted, avail)
  } else {
    c.shadowColor = '#000'
    c.shadowBlur = 5
    p.text(o.label, x, y, px, color, avail, 'left', mode === 'journal' ? 'display' : 'font', 0.083)
  }
}

export function menu(p: Paint, n: Navigation, q: UIMenu) {
  const { area: a, bounds: r, narrow, compact, t, k } = p
  const title = q.kind === 'title',
    saves = q.kind === 'saves',
    items = q.items || []
  const pad = title && !narrow ? r.width * 0.034 : 0
  const left = a.left + pad
  let start = a.top
  if (title) {
    const x = left,
      y = r.top + r.height * (narrow ? 0.175 : 0.17)
    const fs = Math.min(r.height * 0.091, r.width * (narrow ? 0.103 : 0.058))
    const w = p.text(
      q.title,
      x,
      y,
      fs,
      t.text,
      a.width * (narrow ? 0.9 : 0.62),
      'left',
      'display',
      t.tracking * 1.6,
      500,
    )
    if (q.emblem) p.image(q.emblem, rect(x + w + fs * 0.34, y - fs * 0.5, fs * 1.4, fs), false)
    p.text(
      q.eyebrow,
      x + 1,
      y + fs * 0.81,
      Math.max(11, fs * 0.245),
      t.text,
      a.width * (narrow ? 1 : 0.6),
      'left',
      'display',
      0.62,
    )
    if (q.subtitle) p.text(q.subtitle, x, y + fs * 1.56, p.small, t.muted, a.width * 0.8)
    if (q.status)
      p.text(
        q.status,
        a.left,
        narrow && q.footer?.length ? r.top + 2 * p.small : bottom(a) + p.foot * 0.46,
        p.small,
        t.text,
        a.width * (narrow ? 0.58 : 0.36),
        'left',
        'mono',
        0.145,
      )
    start = r.top + r.height * (narrow ? 0.39 : 0.34)
  } else header(p)
  const showDetail = !!(q.body || q.image || q.subtitle) && !title
  const reserve = showDetail && narrow ? Math.min(125, a.height * 0.25) : 0
  const topY = start + (saves ? 0.07 : !title ? 0.082 : 0) * a.height
  const height = bottom(a) - topY - reserve
  const width = narrow
    ? a.width
    : saves && !showDetail
      ? a.width * 0.86
      : title
        ? a.width * 0.461
        : a.width * (showDetail ? 0.474 : 0.61)
  const idealH = clamp(
    r.height * (saves ? 0.147 : title ? 0.082 : 0.091),
    compact ? 36 : 46,
    k * (saves ? 130 : 88),
  )
  const h = Math.max(compact ? 35 : 44, Math.min(idealH, height / Math.max(1, items.length)))
  const y = topY + (!title ? Math.max(0, (height - h * items.length) * 0.23) : 0)
  const inset = Math.min(p.margin + pad, p.label * 0.9)
  const box = rect(
    left - inset,
    y,
    Math.min(a.width + inset, width + inset),
    Math.min(h * items.length, bottom(a) - y - reserve),
  )
  listRows(p, n, items, box, h, (o, b, i) => optionRow(p, o, b, i, saves ? 'save' : 'menu'))
  if (showDetail) {
    const d = narrow
      ? rect(a.left, bottom(a) - reserve + 6, a.width, reserve - 6)
      : rect(a.left + a.width * 0.627, a.top + a.height * 0.145, a.width * 0.36, a.height * 0.755)
    let y = d.top
    if (!narrow && q.image) {
      const height = d.height * 0.42
      p.image(q.image, rect(d.left, d.top, d.width, height))
      y += height + p.body
    } else if (!narrow) y += d.height * 0.236
    if (q.subtitle) {
      p.diamond(d.left + p.small * 0.4, y + p.small * 0.5, p.small * 0.54, t.accent, true)
      p.text(
        q.subtitle,
        d.left + p.small * 1.7,
        y + p.small * 0.5,
        p.small,
        t.accent,
        d.width - p.small * 2,
        'left',
        'font',
        0.14,
      )
      y += p.small * 1.8
    }
    const [subject, ...rest] = (q.body || '').split('\n')
    const fs = narrow ? p.body * 1.14 : p.label * 1.4
    p.text(subject, d.left, y + fs * 0.54, fs, t.text, d.width, 'left', 'display', 0.06)
    y += fs * 1.66
    p.paragraph(rest.join('\n'), rect(d.left, y, d.width, bottom(d) - y), p.body * 0.89, t.text)
  }
}

export function dialog(p: Paint, q: UIDialog) {
  const { bounds: r, t, area: a } = p
  const cx = midX(r),
    width = Math.min(a.width, Math.max(r.width * 0.46, 640 * p.k))
  const fs = Math.min(p.display * 0.84, width * 0.116)
  const y = r.top + r.height * 0.38
  const color = q.kind === 'error' ? t.warning : t.accent
  if (q.eyebrow) p.text(q.eyebrow, cx, y - fs * 1.14, p.small, color, width, 'center', 'mono', 0.28)
  p.text(q.title, cx, y, fs, t.text, width, 'center', 'display', t.tracking)
  const message = rect(
    cx - width * 0.48,
    y + fs * 0.95,
    width * 0.96,
    Math.max(0, bottom(a) - y - fs * 1.07 - 64 * p.k),
  )
  const h = p.paragraph(q.subtitle, message, p.body, t.text, true)
  const band = message.top + h + Math.min(32 * p.k, r.height * 0.049)
  if (q.kind === 'loading' && q.progress != null) {
    const start = cx - width * 0.36
    p.line(start, band, cx + width * 0.36, band, t.muted, 0.38)
    p.beam(start, band, width * 0.72 * clamp(q.progress, 0, 1), 1, 0.88)
  } else p.beam(cx - width * 0.5, band, width, 0.86, 0.5, color)
  const items = q.items || []
  horizontal(p, items, rect(cx - width / 2, band + p.small * 0.5, width, Math.max(44, 72 * p.k)))
}
