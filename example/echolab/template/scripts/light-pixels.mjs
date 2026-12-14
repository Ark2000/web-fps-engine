import sharp from 'sharp'
import assert from 'node:assert/strict'

export const width = 960,
  height = 540
export const round = (n) => +n.toFixed(2)
export async function decode(png) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height, info.channels], [width, height, 3])
  return data
}
const yAt = (rgb, i) => (54 * rgb[i] + 183 * rgb[i + 1] + 19 * rgb[i + 2]) / 256
export function sample(rgb, [x, y, w, h], reference) {
  assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height, 'Measurement outside viewport')
  let n = 0,
    edge = 0,
    lifted = 0
  const histogram = new Uint32Array(256)
  let total = 0,
    red = 0,
    blue = 0,
    clip = 0,
    bright = 0
  for (let j = y; j < y + h; j++) {
    for (let i = 3 * (j * width + x), end = i + 3 * w; i < end; i += 3) {
      const l = yAt(rgb, i)
      // Keep the pixels that the target actually covers. Require a visible
      // display-space difference, large enough to reject sensor grain.
      if (reference) {
        const delta = l - yAt(reference, i)
        if (Math.abs(delta) < 10) continue
        if (delta > 18) lifted++
        if (j >= height - 3) edge++
      }
      n++
      histogram[Math.round(l)]++
      total += l
      red += rgb[i]
      blue += rgb[i + 2]
      if (rgb[i] >= 250) clip++
      if (l > 24) bright++
    }
  }
  const percentile = (p) => {
    let left = Math.max(1, n * p)
    return histogram.findIndex((v) => (left -= v) <= 0)
  }
  if (!n && reference) return { n, edge, lifted, y: 0, r: 0, b: 0, p95: 0, clip: 0, bright: 0 }
  assert.ok(n > 0, 'No measurable pixels in ' + [x, y, w, h])
  return {
    n,
    edge,
    lifted,
    y: round(total / n),
    r: round(red / n),
    b: round(blue / n),
    p95: percentile(0.95),
    clip: round((100 * clip) / n),
    bright: round((100 * bright) / n),
  }
}

// A cookie projected outside its near plane can cut an artificial bright
// diagonal across the plain locker door. Count columns with an abrupt jump.
export function splitEdge(rgb) {
  let columns = 0,
    max = 0
  for (let x = 365; x < 575; x++) {
    let best = 0
    for (let y = 240; y < 370; y++) {
      const i = 3 * (y * width + x),
        dy = 3 * width
      const rise = (yAt(rgb, i + dy) + yAt(rgb, i + 2 * dy) - yAt(rgb, i - dy) - yAt(rgb, i - 2 * dy)) / 2
      best = Math.max(best, rise)
    }
    max = Math.max(best, max)
    if (best > 70) columns++
  }
  return { columns, max: round(max) }
}
