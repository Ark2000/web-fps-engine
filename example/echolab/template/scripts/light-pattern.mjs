import assert from 'node:assert/strict'
import { round } from './light-pixels.mjs'

export const w = 320,
  h = 180
export const avg = (values) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length)
export const percentile = (values, q) => {
  const a = [...values].sort((a, b) => a - b)
  return a[Math.floor((a.length - 1) * q)] ?? 0
}

// Display luminance after tone mapping. The reference comes from the same
// camera, circuit and exposure. Omit independently glowing indicators.
export function pattern(rgb, reference) {
  assert.equal(rgb.length, w * h * 3)
  assert.equal(reference.length, rgb.length)
  const y = (a, i) => (54 * a[i] + 183 * a[i + 1] + 19 * a[i + 2]) / 256
  const core = [],
    wide = [],
    detail = [],
    high = [],
    bands = Array.from({ length: 22 }, () => [])
  for (let py = 2; py < h - 2; py++)
    for (let px = 2; px < w - 2; px++) {
      const i = (py * w + px) * 3
      const r = Math.hypot(px - w / 2 + 0.5, py - h / 2 + 0.5)
      const v = y(rgb, i),
        b = y(reference, i)
      if (b > 100) continue
      const gain = v - b
      if (r < 88) bands[Math.floor(r / 4)].push(gain)
      if (r >= 36) continue
      if (r < 12) core.push({ v, gain })
      wide.push({ v, gain })
      if (rgb[i] >= 250) high.push(v)
      if (r < 25) {
        // Symmetric second differences remove a smooth beam gradient.
        const dx = Math.abs(2 * v - y(rgb, i - 6) - y(rgb, i + 6)) / 2
        const dy = Math.abs(2 * v - y(rgb, i - 6 * w) - y(rgb, i + 6 * w)) / 2
        detail.push(Math.max(dx, dy))
      }
    }
  const percent = (a, f) => round((a.filter(f).length * 100) / Math.max(a.length, 1))
  const eligible = (s) => s.gain >= 12 && s.v > 18 && s.v < 241
  const curve = bands.map((a) => round(percentile(a, 0.5)))
  const fall = curve.slice(1).map((v, i) => curve[i] - v)
  return {
    samples: core.length,
    centre: round(avg(core.map((s) => s.v))),
    gain: round(avg(core.map((s) => s.gain))),
    fill: percent(core, eligible),
    area: percent(wide, eligible),
    redClip: round((100 * high.length) / Math.max(1, wide.length)),
    highlight: percent(wide, (p) => p.v >= 241),
    detail: round(percentile(detail, 0.75)),
    radius50: round((4 * curve.filter((v) => v >= curve[0] * 0.5).length) / h),
    abrupt: round(Math.max(...fall)),
    curve,
  }
}
