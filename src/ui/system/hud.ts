import { wrapText, type UIRect } from '../canvas/index.js'
import type { UIHUD } from './types.js'
import { Paint, midX, midY, bottom, rect, clamp } from './paint.js'

/** Subtitles use a reserved readable width, independent of the physical rendering resolution. */
export function captions(p: Paint, text: string, box: UIRect, scale = 1, background = false, speaker = '') {
  if (!text || !(box.width > 0 && box.height > 0)) return
  const { c, t } = p,
    x = midX(box)
  const size = clamp(Math.max(17, p.k * 31) * clamp(scale, 0.65, 2.15), 13, Math.max(18, box.width * 0.083))
  const step = size * 1.43
  p.font(size, 'font', 0.026)
  const rows = wrapText(
    c,
    (speaker ? speaker + '  ' : '') + text,
    box.width,
    Math.max(1, Math.floor(box.height / step)),
  )
  c.save()
  for (const [i, row] of rows.entries()) {
    const y = bottom(box) - (rows.length - i - 0.5) * step
    c.shadowColor = 'transparent'
    if (background || t.contrast) {
      const w = c.measureText(row).width + size * 0.94
      p.fill(rect(x - w / 2, y - step * 0.51, w, step * 1.02), '#000', 0.8)
    }
    c.shadowColor = '#000'
    c.shadowBlur = size * 0.18
    c.shadowOffsetY = 1
    c.strokeStyle = '#0009'
    c.lineWidth = Math.max(2, size * 0.071)
    c.lineJoin = 'round'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.strokeText(row, x, y)
    p.text(row, x, y, size, t.text, box.width, 'center', 'font', 0.026)
  }
  c.restore()
}

export function hud(p: Paint, q: UIHUD) {
  const { c, bounds: r, t, body, narrow, margin } = p
  const x = midX(r),
    y = midY(r)
  const pad = Math.max(14, margin * 0.6),
    left = r.left + pad,
    top = r.top + pad * 0.69
  c.save()
  c.shadowColor = '#000'
  c.shadowBlur = Math.max(1.6, p.s.dpr * 1.66)
  c.shadowOffsetY = p.s.dpr
  c.shadowColor = '#000e'
  const textWidth = r.width * (narrow ? 0.66 : 0.455)
  p.text(q.title, left, top + body * 0.55, body, t.text, textWidth, 'left', 'font', 0.045)
  if (q.subtitle)
    p.paragraph(
      q.subtitle,
      rect(left, top + (q.title ? body * 1.72 : 0), textWidth, body * 4.7),
      p.small,
      t.text,
    )
  if (q.status)
    p.text(
      q.status,
      r.left + r.width - pad,
      top + body * 0.55,
      p.small,
      t.text,
      r.width * 0.32,
      'right',
      'mono',
      0.07,
    )
  if (q.crosshair || q.progress != null) {
    c.beginPath()
    c.arc(x, y, 2, 0, 2 * Math.PI)
    c.fillStyle = t.text
    c.fill()
    if (q.progress != null && q.progress > 0) {
      c.lineWidth = 2
      c.strokeStyle = t.accent
      c.beginPath()
      c.arc(x, y, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(q.progress, 0, 1))
      c.stroke()
    }
  }
  if (q.prompt) {
    const cy = y + clamp(r.height * 0.07, 29, 58)
    const { label, icon } = q.prompt
    const hint = p.shortcut(q.prompt)
    const px = Math.min(body, Math.max(14, r.height * 0.026))
    p.font(px)
    const words = Math.min(c.measureText(label).width, r.width * 0.66)
    p.font(px * 0.79, 'mono')
    const w = hint ? Math.max(px * 1.2, c.measureText(hint).width + px * 0.61) + px * 0.54 : 0
    const width = words + w + (icon ? px * 1.57 : 0)
    const start = x - width * 0.5
    if (hint) p.keycap(hint, start, cy, px * 0.79, t.text)
    if (icon) p.symbol(icon, start + w + px * 0.51, cy, px * 1.25)
    p.text(label, start + width - words, cy, px, t.text, words + 0.75)
    if (q.prompt.id) p.register(q.prompt, rect(start - 8, cy - 20, width + 16, 40))
  }
  for (const a of q.controls || []) {
    p.register(a, a, false, false)
    const hot = p.active(a.id),
      pressed = p.s.pressed(a.id),
      color = hot ? t.accent : t.text
    const u = midX(a),
      v = midY(a),
      sz = Math.min(a.width, a.height)
    c.save()
    c.globalAlpha = hot ? 0.98 : 0.79
    if (hot) p.spot(u, v, sz * 0.65, t.accent, 0.23)
    if (a.icon) {
      const glyph = clamp(sz * 0.46, 16, 35)
      p.symbol(a.icon, u, v + (pressed ? 1 : 0), glyph, color)
    } else p.text(a.label, u, v, Math.min(body, sz * 0.39), color, a.width - 2, 'center')
    c.restore()
  }
  if (q.notice) p.text(q.notice, x, r.top + r.height * 0.205, body, t.text, r.width * 0.85, 'center')
  c.restore()
  const w = r.width * (narrow ? 0.89 : 0.75)
  captions(
    p,
    q.caption || '',
    rect(x - w / 2, r.top + r.height * 0.59, w, r.height * 0.33),
    q.captionScale,
    q.captionBackground,
    q.speaker,
  )
}
