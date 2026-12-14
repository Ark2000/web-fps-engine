import { fitText, wrapText, type CanvasSurface, type UIRect } from '../canvas/index.js'
import type { UIOption, UITheme, UIScreen, UISystemLayout } from './types.js'
import { drawUIGlyph } from './ink.js'
export const rect = (left: number, top: number, width: number, height: number): UIRect => ({
  left,
  top,
  width: Math.max(0, width),
  height: Math.max(0, height),
})
export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(n, b))
export const idx = (i: number) => String(i + 1).padStart(2, '0')
export const midX = (r: UIRect) => r.left + r.width * 0.5
export const midY = (r: UIRect) => r.top + r.height * 0.5
export const right = (r: UIRect) => r.left + r.width
export const bottom = (r: UIRect) => r.top + r.height
type Fill = string | CanvasGradient
type Face = 'font' | 'mono' | 'display'

/** A frame-local design grid. All interactive layout happens in logical surface pixels. */
export class Paint {
  c: CanvasRenderingContext2D
  bounds: UIRect
  k: number
  small: number
  body: number
  label: number
  display: number
  margin: number
  narrow: boolean
  compact: boolean
  head: number
  foot: number
  area: UIRect
  constructor(
    readonly s: CanvasSurface,
    readonly t: UITheme,
    readonly screen: UIScreen,
    readonly layout: UISystemLayout,
    readonly time: number,
    readonly hot: string,
    readonly input: NonNullable<UIScreen['input']>,
    readonly register: (item: UIOption, r: UIRect, adjust?: boolean, focus?: boolean) => void,
  ) {
    const r = (this.bounds = s.safeArea)
    const w = r.width,
      h = r.height
    this.c = s.ctx
    this.narrow = w < 510 || (w < 660 && h > 480) || w < h * 0.98
    this.compact = h < 510
    const k = (this.k = clamp(Math.min(w / 1540, h / 860), 0.59, 1.8))
    const scale = t.scale
    this.small = Math.max(12, k * 17) * Math.pow(scale, 0.74)
    this.body = Math.max(15, k * 22) * scale
    this.label = Math.max(17, k * 27) * scale
    this.display = Math.max(28, Math.min(w * 0.083, h * 0.082)) * Math.pow(scale, 0.3)
    this.margin = clamp(w * (this.narrow ? 0.054 : 0.055), 14, 125)
    const tabs = screen.tabs?.length
    this.head =
      Math.min(this.narrow ? 100 : h * 0.25, Math.max(this.compact ? 53 : 80, h * 0.17)) +
      (this.narrow && tabs ? 44 : 0)
    this.foot = Math.min(this.narrow ? 72 : h * 0.21, Math.max(this.compact ? 48 : 57, h * 0.116))
    this.area = rect(r.left + this.margin, r.top + this.head, w - this.margin * 2, h - this.head - this.foot)
  }
  shortcut(o: UIOption) {
    return this.input === 'gamepad' ? o.padHint : this.input === 'keyboard' ? o.hint : undefined
  }
  active(id: string) {
    return this.hot === id || this.s.pressed(id)
  }
  font(px: number, face: Face = 'font', tracking = 0, weight = 400) {
    this.c.font = weight + ' ' + Math.max(1, px).toFixed(2) + 'px ' + this.t[face]
    this.c.letterSpacing = tracking * px + 'px'
  }
  text(
    str: string | undefined,
    x: number,
    y: number,
    px: number,
    color: Fill = this.t.text,
    max = Infinity,
    align: CanvasTextAlign = 'left',
    face: Face = 'font',
    tracking = 0,
    weight = 400,
  ) {
    if (!str || !(max > 0)) return 0
    const c = this.c
    this.font(px, face, tracking, weight)
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillStyle = color
    let w = c.measureText(str).width
    if (w > max) {
      const scale = Math.max(0.79, max / w)
      this.font(px * scale, face, tracking, weight)
      str = fitText(c, str, max)
      w = c.measureText(str).width
    }
    if (this.screen.kind === 'hud' && c.shadowOffsetY !== 0) {
      c.save()
      c.strokeStyle = '#0009'
      c.lineWidth = Math.max(1.6, px * 0.088)
      c.lineJoin = 'round'
      c.strokeText(str, x, y)
      c.restore()
    }
    c.fillText(str, x, y)
    return w
  }
  paragraph(
    str: string | undefined,
    r: UIRect,
    px = this.body,
    color = this.t.text,
    center = false,
    leading = 1.56,
  ) {
    if (!str || r.width < 1 || r.height < px * 0.95) return 0
    this.font(px)
    const line = px * leading
    const rows = wrapText(this.c, str, r.width, Math.max(1, 1 + Math.floor((r.height - px) / line)))
    for (const [i, row] of rows.entries())
      this.text(
        row,
        center ? midX(r) : r.left,
        r.top + px * 0.56 + line * i,
        px,
        color,
        r.width,
        center ? 'center' : 'left',
      )
    return Math.max(0, (rows.length - 1) * line + px)
  }
  fill(r: UIRect, color: Fill, alpha = 1) {
    const c = this.c,
      opacity = c.globalAlpha
    c.fillStyle = color
    c.globalAlpha = opacity * alpha
    c.fillRect(r.left, r.top, r.width, r.height)
    c.globalAlpha = opacity
  }
  line(x: number, y: number, u: number, v: number, color: Fill = this.t.text, alpha = 1, weight = 1) {
    const c = this.c,
      opacity = c.globalAlpha
    c.strokeStyle = color
    c.globalAlpha = opacity * alpha
    c.lineWidth = weight
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(u, v)
    c.stroke()
    c.globalAlpha = opacity
  }
  diamond(x: number, y: number, d: number, color = this.t.accent, empty = false) {
    const c = this.c
    c.save()
    c.translate(x, y)
    c.rotate(Math.PI / 4)
    if (empty) {
      c.strokeStyle = color
      c.lineWidth = 1.1
      c.strokeRect(-d / 2, -d / 2, d, d)
    } else {
      c.fillStyle = color
      c.fillRect(-d / 2, -d / 2, d, d)
    }
    c.restore()
  }
  /** Narrow spectral highlight: quadratic falloff from a white core to a tapered hairline. */
  beam(x: number, y: number, w: number, strength = 1, peak = 0.43, color = this.t.accent) {
    if (w <= 0) return
    const c = this.c
    c.save()
    c.globalAlpha *= strength
    const q = clamp(peak, 0.1, 0.9),
      hotspot = x + q * w
    const g = c.createLinearGradient(x, y, x + w, y)
    g.addColorStop(0, 'transparent')
    g.addColorStop(q * 0.57, color)
    g.addColorStop(q - 0.056, color)
    g.addColorStop(q, '#fffced')
    g.addColorStop(q + 0.06, color)
    g.addColorStop(1, 'transparent')
    const h = this.t.contrast ? 2.3 : Math.max(1, this.k * 1.4)
    c.fillStyle = g
    c.beginPath()
    c.moveTo(x, y - 0.3)
    c.lineTo(hotspot - w * 0.08, y - 0.61 * h)
    c.lineTo(hotspot, y - h)
    c.lineTo(hotspot + w * 0.06, y - 0.6 * h)
    c.lineTo(x + w, y)
    c.lineTo(hotspot + w * 0.06, y + 0.5 * h)
    c.lineTo(hotspot, y + h)
    c.lineTo(hotspot - w * 0.08, y + 0.56 * h)
    c.lineTo(x, y + 0.3)
    c.closePath()
    c.fill()
    c.translate(hotspot, y)
    c.scale(w * 0.4, Math.max(9, this.k * 19))
    const halo = c.createRadialGradient(0, 0, 0, 0, 0, 1)
    halo.addColorStop(0, color)
    halo.addColorStop(1, 'transparent')
    c.globalAlpha *= 0.25
    c.fillStyle = halo
    c.fillRect(-1, -1, 2, 2)
    c.restore()
  }
  spot(x: number, y: number, r: number, color: string, amount: number) {
    const c = this.c,
      g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'transparent')
    this.fill(rect(x - r, y - r, r * 2, r * 2), g, amount)
  }
  symbol(name: string, x: number, y: number, size: number, color = this.t.text) {
    if (this.screen.kind === 'hud') drawUIGlyph(this.c, name, x, y, size, '#000b', 3)
    return drawUIGlyph(this.c, name, x, y, size, color)
  }
  keycap(key: string, x: number, y: number, px: number, color: string) {
    const c = this.c
    this.font(px, 'mono')
    const w = Math.max(px * 1.44, c.measureText(key).width + px * 0.75),
      h = px * 1.38
    c.save()
    c.strokeStyle = color
    c.lineWidth = 1
    c.beginPath()
    c.roundRect(x, y - h / 2, w, h, Math.min(3, h * 0.12))
    c.stroke()
    this.text(key, x + w / 2, y + 0.04 * px, px, color, w - 3, 'center', 'mono')
    c.restore()
    return w
  }
  image(img: CanvasImageSource | undefined, r: UIRect, cover = true, alpha = 1, ax = 0.5, ay = 0.5) {
    if (!img || r.width <= 0 || r.height <= 0) return
    const c = this.c
    const source = img as HTMLImageElement & HTMLVideoElement & VideoFrame
    const w = source.naturalWidth || source.videoWidth || source.displayWidth || Number(source.width)
    const h = source.naturalHeight || source.videoHeight || source.displayHeight || Number(source.height)
    if (!w || !h) return
    const scale = cover ? Math.max(r.width / w, r.height / h) : Math.min(r.width / w, r.height / h)
    c.save()
    c.globalAlpha *= alpha
    if (cover)
      c.drawImage(
        img,
        (w - r.width / scale) * ax,
        (h - r.height / scale) * ay,
        r.width / scale,
        r.height / scale,
        r.left,
        r.top,
        r.width,
        r.height,
      )
    else
      c.drawImage(
        img,
        r.left + (r.width - w * scale) * ax,
        r.top + (r.height - h * scale) * ay,
        w * scale,
        h * scale,
      )
    c.restore()
  }
}
