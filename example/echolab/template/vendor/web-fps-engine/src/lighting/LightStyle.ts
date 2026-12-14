/**
 * WFE rhythmic light modulation patterns: a compact letter-encoded intensity track sampled at `hz`.
 * `'a'` = 0.0 (dark), `'m'` = 1.0 (normal), `'z'` = 2.0 (overbright) — piecewise linear between.
 */

export const LIGHTSTYLE_PRESETS = {
  /** 0 — steady. */
  normal: 'm',
  /** 1 — FLICKER (first variety). */
  flicker_a: 'mmnmmommommnonmmonqnmmo',
  /** 6 — FLICKER (second variety). */
  flicker_b: 'nmonqnmomnmomomno',
  /** 11 — SLOW PULSE NOT FADE TO BLACK. */
  slow_pulse: 'abcdefghijklmnopqrrqponmlkjihgfedcba',
  /** 2 — SLOW STRONG PULSE. */
  strong_pulse: 'abcdefghijklmnopqrstuvwxyzyxwvutsrqponmlkjihgfedcba',
  /** 5 — GENTLE PULSE. */
  gentle_pulse: 'jklmnopqrstuvwxyzyxwvutsrqponmlkj',
  /** 3 — CANDLE (first variety). */
  candle: 'mmmmmaaaaammmmmaaaaaabcdefgabcdefg',
  /** 7 — CANDLE (second variety). */
  candle_b: 'mmmaaaabcdefgmmmmaaaammmaamm',
  /** 10 — FLUORESCENT FLICKER. */
  fluorescent_bad: 'mmamammmmammamamaaamammma',
  /** A tube on its last legs: long stable stretches, stutters, and dead gaps. */
  fluorescent_dying: 'mmmmmmmmmmmmmmamaaaaaaaaaabmamaammmmmmmmmmmaaaaaaaaaaaaaaaaammamaaaaaaaabm',
  /** 4 — FAST STROBE. */
  strobe: 'mamamamamama',
  /** 9 — SLOW STROBE. */
  slow_strobe: 'aaaaaaaazzzzzzzz',
  /** Rotating emergency beacon sweep (best with `smooth: true`). */
  emergency_beacon: 'aaaaaaaabdhmrwzzwrmhdbaaaaaaaaaa',
  /** Brown-out, overload spike, dropout, recovery. */
  power_surge: 'mmmmmmmmmmmmmmmmnopqrstuvwxyzzzzyxwtqmhcaaaaaaaaabcdefghijklmmmmm',
  off: 'a',
} as const

export type LightStylePreset = keyof typeof LIGHTSTYLE_PRESETS

export interface LightStyleOptions {
  /** Letters per second (default 10, like Source). */
  hz?: number
  /** Interpolate between letters instead of stepping (default false). */
  smooth?: boolean
  /** Output multiplier (default 1). */
  intensity?: number
  /** Time offset in seconds, to desync identical fixtures. */
  phase?: number
}

const cache = new Map<string, Float32Array>()

/** Map one lightstyle letter to brightness: a=0, m=1, z=2. */
export function lightStyleLetter(c: string | number): number {
  const code = typeof c === 'number' ? c : c.charCodeAt(0)
  const i = code - 97
  if (i < 0 || i > 25) throw new Error(`wfe: invalid lightstyle letter '${String.fromCharCode(code)}' (expected a–z)`)
  return i <= 12 ? i / 12 : 1 + (i - 12) / 13
}

/** Parse (and cache) a pattern into brightness values. */
export function parseLightStyle(pattern: string): Float32Array {
  let v = cache.get(pattern)
  if (v) return v
  if (pattern.length === 0) throw new Error('wfe: empty lightstyle pattern')
  v = new Float32Array(pattern.length)
  for (let i = 0; i < pattern.length; i++) v[i] = lightStyleLetter(pattern.charCodeAt(i))
  cache.set(pattern, v)
  return v
}

/** Resolve a preset name or a raw pattern string. */
export function resolveLightStyle(p: string): string {
  return (LIGHTSTYLE_PRESETS as Record<string, string>)[p] ?? p
}

/** Pure sampler: brightness of `pattern` at `time` seconds. */
export function sampleLightStyle(pattern: string | Float32Array, time: number, hz = 10, smooth = false): number {
  const v = typeof pattern === 'string' ? parseLightStyle(resolveLightStyle(pattern)) : pattern
  const n = v.length
  if (n === 1) return v[0]
  const f = Math.max(0, time) * hz
  const i0 = Math.floor(f) % n
  if (!smooth) return v[i0]
  const i1 = (i0 + 1) % n
  const t = f - Math.floor(f)
  return v[i0] + (v[i1] - v[i0]) * t
}

export class LightStyle {
  hz: number
  smooth: boolean
  intensity: number
  phase: number
  private _pattern = 'm'
  private _name = 'normal'
  private values: Float32Array = parseLightStyle('m')

  constructor(pattern: LightStylePreset | string = 'normal', o: LightStyleOptions = {}) {
    this.hz = o.hz ?? 10
    this.smooth = o.smooth ?? false
    this.intensity = o.intensity ?? 1
    this.phase = o.phase ?? 0
    this.set(pattern)
  }

  /** Preset name, or the raw pattern for custom styles. */
  get name(): string {
    return this._name
  }

  get pattern(): string {
    return this._pattern
  }

  /** Switch to a preset name or custom pattern string (validated). */
  set(p: LightStylePreset | string): this {
    const pattern = resolveLightStyle(p)
    this.values = parseLightStyle(pattern)
    this._pattern = pattern
    this._name = p
    return this
  }

  /** Brightness at `time` seconds, including `intensity` and `phase`. Zero allocations. */
  sample(time: number): number {
    return sampleLightStyle(this.values, time + this.phase, this.hz, this.smooth) * this.intensity
  }

  /** Loop period in seconds. */
  get period(): number {
    return this.values.length / this.hz
  }

  static presets(): LightStylePreset[] {
    return Object.keys(LIGHTSTYLE_PRESETS) as LightStylePreset[]
  }
}
