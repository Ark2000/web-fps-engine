/**
 * Deterministic procedural stereo impulse responses for `ConvolverNode` reverbs.
 * Same seed, length, decay and sample rate → bit-identical buffer.
 */

export interface EarlyReflections {
  /** Number of discrete taps (default 8). */
  count?: number
  /** Window the taps fall in, seconds (default 0.08). */
  time?: number
  /** Peak tap gain relative to the tail (default 0.6). */
  gain?: number
}

export interface ImpulseOptions {
  /** Tail length in seconds. */
  seconds: number
  /** Exponent of the `(1 - t)^decay` envelope; higher = shorter perceived tail. */
  decay: number
  /** RNG seed (any 32-bit integer). */
  seed?: number
  /** Discrete early reflections (`true` = defaults). */
  early?: boolean | EarlyReflections
  /** Pre-delay before the tail, seconds (default 0). */
  preDelay?: number
  /** One-pole lowpass amount 0..1 over the tail, darkening late energy (default 0). */
  damping?: number
  /** Inter-channel decorrelation 0..1 (default 1: fully independent noise per channel). */
  width?: number
}

/** mulberry32: tiny, fast, deterministic. Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fill two channels with the impulse (exposed for Node tests without an AudioContext). */
export function fillImpulse(left: Float32Array, right: Float32Array, sampleRate: number, o: ImpulseOptions): void {
  const len = left.length
  const rnd = mulberry32(o.seed ?? 1)
  const width = o.width ?? 1
  const pre = Math.min(len, Math.max(0, Math.round((o.preDelay ?? 0) * sampleRate)))
  const tail = Math.max(1, len - pre)
  const damp = Math.min(0.99, Math.max(0, o.damping ?? 0))
  let lpL = 0
  let lpR = 0
  for (let i = 0; i < len; i++) {
    if (i < pre) {
      left[i] = 0
      right[i] = 0
      continue
    }
    const t = (i - pre) / tail
    const env = Math.pow(1 - t, o.decay)
    const a = rnd() * 2 - 1
    const b = rnd() * 2 - 1
    const nl = a
    const nr = a * (1 - width) + b * width
    // Damping grows with time: early tail bright, late tail dark.
    const k = damp * t
    lpL += (nl - lpL) * (1 - k)
    lpR += (nr - lpR) * (1 - k)
    left[i] = lpL * env
    right[i] = lpR * env
  }
  if (o.early) {
    const e: EarlyReflections = o.early === true ? {} : o.early
    const count = Math.max(0, e.count ?? 8)
    const win = Math.max(0.001, e.time ?? 0.08)
    const gain = e.gain ?? 0.6
    for (let n = 0; n < count; n++) {
      const tt = (0.15 + 0.85 * rnd()) * win
      const idx = pre + Math.round(tt * sampleRate)
      if (idx >= len) continue
      const g = gain * (1 - n / Math.max(1, count)) * (rnd() < 0.5 ? -1 : 1)
      const pan = rnd()
      left[idx] += g * (1 - pan * 0.6)
      right[idx] += g * (0.4 + pan * 0.6)
    }
  }
  // Normalize the peak to ~0.9 so wet levels are comparable across settings.
  let peak = 0
  for (let i = 0; i < len; i++) {
    const m = Math.max(Math.abs(left[i]), Math.abs(right[i]))
    if (m > peak) peak = m
  }
  if (peak > 0) {
    const s = 0.9 / peak
    for (let i = 0; i < len; i++) {
      left[i] *= s
      right[i] *= s
    }
  }
}

/** Create a stereo IR buffer on `ctx`. */
export function createImpulse(ctx: BaseAudioContext, o: ImpulseOptions): AudioBuffer {
  const rate = ctx.sampleRate
  const len = Math.max(1, Math.round(Math.max(0.01, o.seconds) * rate))
  const buf = ctx.createBuffer(2, len, rate)
  fillImpulse(buf.getChannelData(0), buf.getChannelData(1), rate, o)
  return buf
}
