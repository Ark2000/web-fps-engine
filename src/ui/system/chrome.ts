import { Paint, rect, right, bottom, midX, midY, clamp } from './paint.js'
import type { UIRect } from '../canvas/index.js'
import type { UIOption } from './types.js'

export function backdrop(p: Paint) {
  const { screen: q, s, c, t } = p
  const r = rect(0, 0, s.width, s.height)
  if (q.transparent || q.kind === 'hud') return
  p.fill(r, t.background)
  if (q.background) p.image(q.background, r, true, 1, q.kind === 'title' ? 0.63 : 0.5)
  else {
    p.spot(r.width * 0.78, r.height * 0.5, r.width * 0.65, t.muted, 0.08)
    p.spot(r.width * 0.18, r.height * 0.84, r.height * 0.7, t.accent, 0.04)
  }
  if (q.kind === 'title') {
    const g = c.createLinearGradient(0, 0, r.width, 0)
    g.addColorStop(0, t.background)
    g.addColorStop(p.narrow ? 0.56 : 0.26, t.background)
    g.addColorStop(p.narrow ? 1 : 0.72, 'transparent')
    p.fill(r, g, p.narrow ? 0.67 : t.contrast ? 0.87 : 0.42)
    const floor = c.createLinearGradient(0, r.height * 0.71, 0, r.height)
    floor.addColorStop(0, 'transparent')
    floor.addColorStop(1, t.background)
    p.fill(r, floor, 0.82)
  } else {
    const g = c.createRadialGradient(
      r.width * 0.66,
      r.height * 0.49,
      3,
      r.width * 0.5,
      r.height * 0.41,
      Math.max(r.width * 0.67, r.height * 0.84),
    )
    g.addColorStop(0, 'transparent')
    g.addColorStop(0.78, t.background)
    g.addColorStop(1, t.background)
    p.fill(r, g, 0.75)
    if (q.background) p.fill(r, t.background, t.contrast ? 0.85 : 0.53)
  }
}

export function horizontal(
  p: Paint,
  list: readonly UIOption[],
  r: UIRect,
  mode: 'tab' | 'action' | 'foot' = 'action',
  align: 'left' | 'center' | 'right' = 'center',
) {
  if (!list.length || r.width < 1) return
  const { t, c, small } = p
  const tab = mode === 'tab'
  let px = Math.min(
    r.height * 0.48,
    mode === 'foot' ? Math.max(small, p.body * 0.81) : p.body * (tab ? 1.09 : 1),
  )
  p.font(px)
  const measure = (o: UIOption) => {
    const glyph = o.icon ? px * 1.6 : 0
    const hint = p.shortcut(o)
    const key = hint ? Math.max(px * 1.5, hint.length * small * 0.61 + small * 0.8) + px * 0.6 : 0
    return Math.max(44, c.measureText(o.label).width + glyph + key + px * (tab ? 3 : 2.2))
  }
  const wanted = list.map(measure),
    total = wanted.reduce((a, b) => a + b, 0)
  const narrow = total > r.width
  const hideKeys = narrow && total > r.width * 1.08
  const hideIcons = narrow && r.width / list.length < px * 3.75
  const widths = narrow
    ? list.map((_, i) => {
        const limit = Math.min(49, r.width / list.length)
        return limit + (Math.max(0, r.width - limit * list.length) * wanted[i]) / total
      })
    : wanted
  let x =
    r.left + (r.width - Math.min(total, r.width)) * (align === 'right' ? 1 : align === 'center' ? 0.5 : 0)
  for (const [i, o] of list.entries()) {
    let w = widths[i]
    const b = rect(x, r.top, w, r.height),
      focus = p.active(o.id),
      pressed = p.s.pressed(o.id)
    p.register(o, b)
    const selected = focus || o.active,
      color = o.disabled ? t.muted : selected ? t.accent : o.warning ? t.warning : t.text
    const y = midY(b) + (pressed ? 2 : 0)
    c.save()
    if (o.disabled) c.globalAlpha *= 0.52
    const hint = hideKeys ? '' : (p.shortcut(o) ?? '')
    const icon = o.icon && !hideIcons ? o.icon : ''
    let size = px
    if (narrow)
      size = Math.max(
        12,
        Math.min(
          px,
          (w - 8) /
            Math.max(1, Array.from(o.label).length * (/[^ -~]/.test(o.label) ? 1 : 0.57) + (icon ? 1.5 : 0)),
        ),
      )
    p.font(size)
    const textWidth = c.measureText(o.label).width
    p.font(small * 0.91, 'mono')
    const keyWidth = hint ? Math.max(small * 1.35, c.measureText(hint).width + small * 0.7) + size * 0.48 : 0
    const glyphWidth = icon ? size * 1.49 : 0
    const available = Math.max(1, w - 5 - keyWidth - glyphWidth)
    let start = midX(b) - (Math.min(textWidth, available) + keyWidth + glyphWidth) * 0.5
    if (hint) p.keycap(hint, start, y, small * 0.91, color)
    start += keyWidth
    if (icon) p.symbol(icon, start + size * 0.54, y, size * 1.1, color)
    p.text(o.label, start + glyphWidth, y, size, color, available, 'left', 'font', tab ? 0.06 : 0)
    if (selected && !o.disabled) {
      p.beam(x + w * 0.05, y + Math.min(r.height * 0.36, size * 0.96), w * 0.9, focus ? 1 : 0.72, 0.5)
      if (tab && o.active) p.diamond(midX(b), y + Math.min(r.height * 0.36, size * 0.96), 4.5, t.accent)
    }
    c.restore()
    x += w
  }
}

export function header(p: Paint) {
  const { screen: q, t, bounds: r, area: a, head, compact, narrow } = p
  const tabs = q.tabs || []
  const band = head - (narrow && tabs.length ? 40 : 0)
  const px = Math.min(band * (q.eyebrow ? 0.47 : 0.53), p.display)
  const y = r.top + band * (q.eyebrow ? 0.62 : 0.51)
  const cap =
    tabs.length && !narrow ? Math.max(a.width * 0.27, p.display * 3) : q.status ? a.width * 0.64 : a.width
  if (q.eyebrow)
    p.text(
      q.eyebrow,
      a.left,
      r.top + band * 0.245,
      Math.min(p.small, band * 0.21),
      t.text,
      cap,
      'left',
      'mono',
      0.32,
    )
  const w = p.text(q.title, a.left, y, px, t.text, cap, 'left', 'display', t.tracking)
  if (q.status)
    p.text(
      q.status,
      right(a),
      r.top + band * 0.47,
      p.body * 0.87,
      t.text,
      a.width * (tabs.length && !narrow ? 0.23 : 0.34),
      'right',
      'mono',
      0.05,
    )
  if (tabs.length) {
    const x = narrow ? a.left : a.left + Math.max(a.width * 0.2, Math.min(cap, w) + p.body * 2)
    const end = right(a) - (q.status && !narrow ? a.width * 0.235 : 0)
    horizontal(
      p,
      tabs,
      rect(
        x,
        narrow
          ? r.top + band
          : y - Math.max(p.input === 'touch' ? 42 : 32, Math.min(band * 0.46, 86 * p.k)) * 0.5,
        end - x,
        narrow ? 44 : Math.max(p.input === 'touch' ? 42 : 32, Math.min(band * 0.46, 86 * p.k)),
      ),
      'tab',
      'right',
    )
  }
  p.beam(a.left - p.margin * 0.5, a.top - (compact ? 1 : 4), a.width + p.margin, 0.33, 0.3, t.text)
}
export function footer(p: Paint) {
  const { screen: q, t, area: a, foot, compact } = p
  const items = q.footer || []
  if (!items.length && !q.back) return
  const y = bottom(a)
  const reserved = q.back
    ? clamp(p.label * 6.3, Math.min(82, a.width * 0.3), items.length ? Math.max(74, a.width * 0.25) : a.width)
    : 0
  if (q.kind !== 'title' && q.kind !== 'inspect' && q.kind !== 'dialog' && q.kind !== 'error')
    p.beam(a.left, y + 3, a.width, 0.21, 0.59, t.muted)
  const h = Math.min(foot - 2, Math.max(44, p.k * 63)),
    cy = y + foot * (compact ? 0.49 : 0.46)
  const offset = q.kind === 'title' && q.status ? (p.narrow ? 0 : a.width * 0.38) : 0
  horizontal(
    p,
    items,
    rect(a.left + offset - 7, cy - h / 2, a.width - reserved - offset + 7, h),
    'foot',
    q.kind === 'title' ? 'right' : 'left',
  )
  if (q.back) horizontal(p, [q.back], rect(right(a) - reserved, cy - h / 2, reserved + 5, h), 'foot', 'right')
}
