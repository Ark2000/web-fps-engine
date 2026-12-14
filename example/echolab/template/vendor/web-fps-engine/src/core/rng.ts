export const PI = Math.PI
export const TAU = Math.PI * 2
export const HALF_PI = Math.PI * 0.5

export function clamp(v: number, lo = 0, hi = 1): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function damp(a: number, b: number, lambda: number, dt: number): number {
  return b + (a - b) * Math.exp(-lambda * dt)
}

export function ease(t: number): number {
  const c = clamp(t, 0, 1)
  return c * c * (3 - 2 * c)
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

export interface Rng {
  (): number
  range(lo: number, hi: number): number
  int(lo: number, hi: number): number
  pick<T>(arr: readonly T[]): T
}

export function createRng(seed = 1949): Rng {
  let s = seed | 0
  const next = (() => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }) as Rng
  next.range = (lo: number, hi: number) => lo + (hi - lo) * next()
  next.int = (lo: number, hi: number) => Math.floor(lo + (hi - lo + 1) * next())
  next.pick = <T>(arr: readonly T[]) => arr[Math.floor(next() * arr.length)]
  return next
}

export function createLcg(seed = 15773): (lo?: number, hi?: number) => number {
  let s = seed >>> 0
  return (lo = 0, hi = 1) => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return lo + (s / 4294967296) * (hi - lo)
  }
}
