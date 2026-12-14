export const qualityLabels = { low: 'low', medium: 'medium', high: 'high', ultra: 'ultra' }
export const ranges = {
  vignette: [0, 1],
  mirrorScale: [0.125, 1],
  scale: [0.5, 1.5],
  hudDpr: [1, 3],
  grain: [0, 1],
  lens: [0, 1],
}
export const effects = ['mirror', 'shadows', 'bump', 'ao', 'beam', 'aberration', 'autoExposure', 'bloom']
export function cleanGraphics(values) {
  const result = {}
  for (const key of effects) if (typeof values?.[key] === 'boolean') result[key] = values[key]
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const n = values?.[key]
    if (Number.isFinite(n) && n >= min && n <= max) result[key] = n
  }
  if (typeof values?.finePost === 'boolean') result.finePost = values.finePost
  return result
}

export function resolveQuality(s, o) {
  const full = s.quality === 'high' || s.quality === 'ultra'
  const scale =
    s.quality === 'low'
      ? 2 / 3
      : s.quality === 'ultra' && !o.mobile && !o.native
        ? 1.14
        : s.quality === 'high' && o.quality === 'low'
          ? 0.765
          : 1
  const p = {
    scale: o.mobile && s.quality === 'high' ? 0.932 : scale,
    vignette: s.film ? 0.46 : 0.155,
    mirrorScale: s.quality === 'ultra' ? 0.5 : s.quality === 'medium' ? 0.25 : 0.3125,
    finePost: s.quality === 'ultra',
    hudDpr: full ? 2.5 : 1.5,
    mirror: full,
    shadows: full,
    bump: full,
    ao: full,
    beam: full,
    aberration: full,
    autoExposure: full && s.autoExposure,
    bloom: full && s.bloom,
    grain: full ? s.grain : 0,
    lens: full ? s.lens : 0,
    ...s.graphics,
  }
  p.direct = !full && !effects.some((key) => p[key]) && !p.grain && !p.lens
  return p
}
