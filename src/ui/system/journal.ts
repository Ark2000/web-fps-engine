import type { UIJournal, UIMapData } from './types.js'
import type { Navigation } from './navigation.js'
import type { UIRect } from '../canvas/index.js'
import { header, horizontal } from './chrome.js'
import { listRows, optionRow } from './lists.js'
import { Paint, rect, midX, midY, bottom, clamp } from './paint.js'

function mapView(p: Paint, map: UIMapData, r: UIRect) {
  const { t, c } = p
  const scale = Math.min((r.width - 12) / map.width, (r.height - 12) / map.height)
  if (!(scale > 0)) return
  const b = rect(
    midX(r) - scale * map.width * 0.5,
    midY(r) - scale * map.height * 0.5,
    map.width * scale,
    map.height * scale,
  )
  p.layout.map = b
  const x = (v: number) => b.left + scale * v,
    y = (v: number) => b.top + scale * v
  p.image(map.image, b)
  c.save()
  c.lineWidth = 1
  for (const [l, h, w, d] of map.rooms || []) {
    const a = rect(x(l), y(h), w * scale, d * scale)
    p.fill(a, t.muted, 0.063)
    c.strokeStyle = t.text
    c.globalAlpha = 0.71
    c.strokeRect(a.left, a.top, a.width, a.height)
    c.globalAlpha = 0.37
    c.strokeRect(a.left + 2.4, a.top + 2.4, a.width - 4.8, a.height - 4.8)
    c.globalAlpha = 1
  }
  for (const [l, h, w, d] of map.objects || []) {
    p.fill(rect(x(l), y(h), w * scale, d * scale), t.muted, 0.107)
    c.strokeStyle = t.muted
    c.globalAlpha = 0.55
    c.strokeRect(x(l), y(h), w * scale, d * scale)
    c.globalAlpha = 1
    if (w * scale > 15 && d * scale > 14) {
      for (let j = 4; j < Math.min(w, d) * scale - 1; j += 4)
        p.line(x(l) + j, y(h), x(l), y(h) + j, t.text, 0.19)
    }
  }
  c.setLineDash([1.5, 4])
  for (const [l, h, u, v] of map.paths || []) p.line(x(l), y(h), x(u), y(v), t.text, 0.91, 1.25)
  c.restore()
  if (map.player) {
    const a = map.player
    c.save()
    c.translate(x(a.x), y(a.y))
    c.rotate(a.angle)
    c.fillStyle = t.text
    c.strokeStyle = t.background
    c.lineWidth = 1.4
    const z = clamp(p.small * 0.57, 7, 14)
    c.beginPath()
    c.moveTo(0, -z * 1.4)
    c.lineTo(z, z)
    c.lineTo(0, z * 0.56)
    c.lineTo(-z, z)
    c.closePath()
    c.stroke()
    c.fill()
    c.restore()
  }
  for (const o of map.markers || []) {
    const u = x(o.x),
      v = y(o.y)
    const focus = p.active(o.id) || o.active
    const color = focus ? t.accent : t.text
    const size = Math.max(13, p.small * 1.03)
    if (focus) p.spot(u, v, size * 2.14, color, 0.4)
    p.diamond(u, v, size * (o.index ? 1.23 : 0.69), t.background)
    p.diamond(u, v, size * (o.index ? 1.27 : 0.72), color, true)
    if (o.index) p.text(o.index, u, v, Math.max(10, size * 0.71), color, size * 1.25, 'center', 'mono')
    else if (focus) p.diamond(u, v, size * 0.32, color)
    const side = Math.max(25, size * 1.96)
    p.register(o, rect(u - side / 2, v - side / 2, side, side))
  }
}

export function journal(p: Paint, n: Navigation, q: UIJournal) {
  header(p)
  const { t, area: a, narrow, compact } = p
  const items = q.items || [],
    actions = q.actions || []
  const pad = compact ? 5 : Math.min(27 * p.k, a.height * 0.06)
  const cols = items.length > 0,
    listHeight = narrow ? Math.min(a.height * 0.395, 280) : a.height - 2 * pad
  const list = rect(a.left - 5, a.top + pad, narrow ? a.width : a.width * 0.393, listHeight)
  const d = cols
    ? narrow
      ? rect(a.left, bottom(list) + pad, a.width, bottom(a) - bottom(list) - pad * 1.25)
      : rect(a.left + a.width * 0.449, a.top + pad, a.width * 0.547, a.height - pad * 1.33)
    : rect(a.left, a.top + pad, a.width, a.height - pad * 1.54)
  if (cols) {
    const h = clamp(
      list.height / items.length,
      compact ? 35 : Math.max(44, p.body * 2.08),
      Math.max(51, 69 * p.k),
    )
    listRows(p, n, items, list, h, (o, b, i) => optionRow(p, o, b, i, 'journal'))
  }
  const actionHeight = actions.length ? Math.max(41, Math.min(d.height * 0.186, p.label * 2.31)) : 0
  const room = d.height - actionHeight
  const fs = Math.min(p.display * 0.68, Math.max(p.body * 1.2, room * 0.134))
  const item = items.find((o) => o.id === (q.selected || p.hot)) ?? items[0]
  const info = q.heading ?? item?.label
  const body = q.body || item?.detail
  const subtitle = q.subtitle
  const caption = q.caption
  const hasImage = (q.kind === 'map' && q.map) || q.image
  const captionHeight = caption ? p.small * 1.95 : 0
  const minText =
    (subtitle ? p.small * 1.84 : 0) +
    (info ? fs * 1.52 : 0) +
    (body ? p.body * (narrow ? 3.97 : 4.42) : 0) +
    captionHeight
  const pictureH = hasImage ? Math.max(q.map ? room * 0.48 : 0, Math.min(room * 0.65, room - minText)) : 0
  let y = d.top
  if (pictureH > 20) {
    const pic = rect(d.left, y, d.width, pictureH)
    if (q.kind === 'map' && q.map) mapView(p, q.map, pic)
    else if (q.image) {
      const c = p.c
      c.save()
      c.filter = 'saturate(0.62)'
      p.image(q.image, pic)
      c.restore()
      const g = c.createLinearGradient(d.left, bottom(pic) - pic.height * 0.39, d.left, bottom(pic))
      g.addColorStop(0, 'transparent')
      g.addColorStop(1, t.background)
      p.fill(rect(pic.left, bottom(pic) - pic.height * 0.39, pic.width, pic.height * 0.39), g, 0.76)
    }
    y += pic.height + Math.min(15 * p.k, p.body * 0.62)
  }
  if (subtitle) {
    p.text(subtitle, d.left, y + p.small * 0.61, p.small, t.accent, d.width, 'left', 'font', 0.06)
    y += p.small * 1.86
  }
  if (info) {
    const width = p.text(
      info,
      d.left,
      y + fs * 0.52,
      fs,
      t.text,
      d.width,
      'left',
      'display',
      t.tracking * 0.73,
    )
    p.beam(d.left + width + fs * 0.35, y + fs * 0.63, d.width - width - fs * 0.35, 0.38, 0.32, t.text)
    y += fs * 1.45
  }
  const remaining = bottom(d) - actionHeight - y
  const endY = bottom(d) - actionHeight
  const showCaption = remaining > captionHeight + p.body * 3 || !body
  n.reader.draw(
    p,
    body,
    rect(d.left, y, d.width, remaining - (showCaption ? captionHeight : 0)),
    Math.max(13, p.body * 0.92),
    q.bodyId || '@wfe/body',
    info || q.title,
  )
  if (showCaption && caption) {
    p.diamond(d.left + 6, endY - captionHeight * 0.56, 6)
    p.text(
      caption,
      d.left + p.small * 1.21,
      endY - captionHeight * 0.56,
      p.small,
      t.accent,
      d.width - p.small * 1.28,
    )
  }
  if (actions.length)
    horizontal(p, actions, rect(d.left - 6, endY, d.width + 10, actionHeight), 'action', 'left')
}
