/** Local logical pixels. Right and bottom edges are exclusive, like canvas pixels. */
export interface UIRect {
  left: number
  top: number
  width: number
  height: number
}

export interface UIInsets {
  left?: number
  right?: number
  top?: number
  bottom?: number
}

export function containsPoint(r: UIRect, x: number, y: number): boolean {
  return x >= r.left && y >= r.top && x < r.left + r.width && y < r.top + r.height
}

/** Empty intersections have zero area, including at a shared edge. */
export function intersectRects(a: UIRect, b: UIRect): UIRect {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.left + a.width, b.left + b.width)
  const bottom = Math.min(a.top + a.height, b.top + b.height)
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

function margin(n = 0): number {
  return Number.isFinite(n) ? Math.max(0, n) : 0
}

export function insetRect(r: UIRect, padding: UIInsets | number): UIRect {
  const p = typeof padding === 'number' ? { left: padding, right: padding, top: padding, bottom: padding } : padding
  const dx = Math.min(r.width, margin(p.left))
  const dy = Math.min(r.height, margin(p.top))
  return {
    left: r.left + dx,
    top: r.top + dy,
    width: Math.max(0, r.width - dx - margin(p.right)),
    height: Math.max(0, r.height - dy - margin(p.bottom)),
  }
}

export interface UIBoxStyle {
  fill?: CanvasRenderingContext2D['fillStyle']
  stroke?: CanvasRenderingContext2D['strokeStyle']
  lineWidth?: number
  radius?: number
}

/** Draw a panel or rule. Its stroke and corner radii always fit inside the supplied bounds. */
export function drawBox(ctx: CanvasRenderingContext2D, bounds: UIRect, style: UIBoxStyle): void {
  const width = style.stroke ? Math.max(0, style.lineWidth ?? 1) : 0
  const r = insetRect(bounds, width / 2)
  if (!(r.width > 0 && r.height > 0)) return
  ctx.save()
  try {
    ctx.beginPath()
    const radius = Math.max(0, (style.radius ?? 0) - width / 2)
    if (radius) ctx.roundRect(r.left, r.top, r.width, r.height, radius)
    else ctx.rect(r.left, r.top, r.width, r.height)
    if (style.fill) {
      ctx.fillStyle = style.fill
      ctx.fill()
    }
    if (style.stroke && width) {
      ctx.lineWidth = width
      ctx.strokeStyle = style.stroke
      ctx.stroke()
    }
  } finally {
    ctx.restore()
  }
}
