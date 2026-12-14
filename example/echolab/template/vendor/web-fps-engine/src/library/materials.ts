/**
 * WFE material library — 18 procedural PBR materials with the engine's "analog-tactile" signature.
 *
 * Every material shares two TSL layers on top of its procedural albedo / roughness-metalness / normal maps:
 *
 *  1. World-space micro-grain: fine 3D value noise in world meters modulates albedo and roughness, so surfaces
 *     never read as perfectly clean CG, and the grain stays continuous across separate meshes and brushes.
 *  2. Floor-height damp & grime: below `weathering.height` (default 0.45 m) above `weathering.floorLevel`,
 *     patchy moisture/dust darkens albedo and shifts roughness (wet → glossier, dust → chalkier). Upward-facing
 *     surfaces also collect faint low-frequency puddling. Every room picks up a grounded base line.
 *
 * Textures are generated from pure, deterministic pixel recipes (`generateMaterialPixels`). In a browser they
 * upload through a canvas (`CanvasTexture`); in headless Node they fall back to `THREE.DataTexture`.
 *
 * UV convention: one UV unit = one meter (matches `SceneBuilder` / `applyWorldUVs`). Each texture covers
 * `tileMeters` and is repeated accordingly through `texture.repeat`.
 */
import * as THREE from 'three/webgpu'
import {
  clamp,
  float,
  materialColor,
  materialRoughness,
  mix,
  mx_noise_float,
  normalWorld,
  positionWorld,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl'

export type MaterialName =
  | 'concrete'
  | 'concrete_grime'
  | 'plaster_aged'
  | 'ceramic_tile'
  | 'rusted_steel'
  | 'brushed_metal'
  | 'hazard_stripe'
  | 'aged_wood'
  | 'asphalt_wet'
  | 'industrial_glass'
  | 'emissive_tube'
  | 'cardboard_paper'
  | 'polished_marble'
  | 'terrazzo_floor'
  | 'shutter_metal'
  | 'mall_wood'
  | 'cinema_carpet'
  | 'parking_concrete'

/** Acoustic surface tags carried in `material.userData.surface` (see `footstepPresetFor` in `sfx.ts`). */
export type SurfaceTag =
  | 'concrete'
  | 'plaster'
  | 'tile'
  | 'metal'
  | 'wood'
  | 'asphalt'
  | 'glass'
  | 'cardboard'
  | 'gravel'
  | 'water'
  | 'carpet'

export const MATERIAL_NAMES: readonly MaterialName[] = [
  'concrete',
  'concrete_grime',
  'plaster_aged',
  'ceramic_tile',
  'rusted_steel',
  'brushed_metal',
  'hazard_stripe',
  'aged_wood',
  'asphalt_wet',
  'industrial_glass',
  'emissive_tube',
  'cardboard_paper',
  'polished_marble',
  'terrazzo_floor',
  'shutter_metal',
  'mall_wood',
  'cinema_carpet',
  'parking_concrete',
]

interface Recipe {
  surface: SurfaceTag
  /** Meters covered by one texture tile. */
  tile: number
  /** Normal map strength. */
  bump: number
  /** Floor damp/grime susceptibility 0..1. */
  weather: number
  /** World micro-grain strength 0..1. */
  grain: number
  /** Material scalar multipliers (the maps carry the detail). */
  roughness: number
  metalness: number
  transparent?: boolean
  emissive?: number
  emissiveIntensity?: number
  /** Pixel recipe: writes linear-ish albedo (0..1), roughness, metalness, height, alpha into `out`. */
  pixel: (u: number, v: number, n: TileNoise, out: PixelOut) => void
}

export interface PixelOut {
  r: number
  g: number
  b: number
  rough: number
  metal: number
  height: number
  alpha: number
}

// ============================================================================================ tileable noise

/** Deterministic tileable 2D value noise / fBm over the unit square (periodic at every integer frequency). */
export class TileNoise {
  private readonly perm: Uint16Array
  private readonly vals: Float32Array

  constructor(seed: number) {
    let s = (seed | 0) ^ 0x9e3779b9
    const rnd = (): number => {
      s = (s + 0x6d2b79f5) | 0
      let t = Math.imul(s ^ (s >>> 15), 1 | s)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    this.perm = new Uint16Array(512)
    this.vals = new Float32Array(256)
    const p = new Uint16Array(256)
    for (let i = 0; i < 256; i++) {
      p[i] = i
      this.vals[i] = rnd()
    }
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      const t = p[i]
      p[i] = p[j]
      p[j] = t
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]
  }

  private lattice(ix: number, iy: number): number {
    return this.vals[this.perm[(this.perm[ix & 255] + (iy & 255)) & 511]]
  }

  /** Value noise in [0,1], periodic with period `freq` lattice cells across the unit square. */
  value(u: number, v: number, freq: number, fx = freq, ox = 0, oy = 0): number {
    const fy = freq
    const x = u * fx + ox
    const y = v * fy + oy
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const tx = x - x0
    const ty = y - y0
    const sx = tx * tx * (3 - 2 * tx)
    const sy = ty * ty * (3 - 2 * ty)
    const px = Math.max(1, Math.round(fx))
    const py = Math.max(1, Math.round(fy))
    const ax = ((x0 % px) + px) % px
    const ay = ((y0 % py) + py) % py
    const bx = (ax + 1) % px
    const by = (ay + 1) % py
    const a = this.lattice(ax, ay)
    const b = this.lattice(bx, ay)
    const c = this.lattice(ax, by)
    const d = this.lattice(bx, by)
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
  }

  /** Tileable fBm in [0,1] (integer base frequency, lacunarity 2). */
  fbm(u: number, v: number, freq: number, octaves = 4, gain = 0.5, stretchX = 1): number {
    let sum = 0
    let amp = 0.5
    let norm = 0
    let f = freq
    for (let o = 0; o < octaves; o++) {
      sum += this.value(u, v, f, f * stretchX, o * 17.3, o * 31.7) * amp
      norm += amp
      amp *= gain
      f *= 2
    }
    return sum / norm
  }

  /** Ridged fBm in [0,1] (crack / vein lines near 1). */
  ridge(u: number, v: number, freq: number, octaves = 3): number {
    const n = this.fbm(u, v, freq, octaves)
    return 1 - Math.abs(n * 2 - 1)
  }

  /** Hash of an integer cell, in [0,1). */
  cell(ix: number, iy: number): number {
    return this.lattice(ix * 7 + 3, iy * 13 + 5)
  }
}

const sat = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)
const sstep = (a: number, b: number, x: number): number => {
  const t = sat((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

function setRGB(o: PixelOut, r: number, g: number, b: number): void {
  o.r = r
  o.g = g
  o.b = b
}

// ============================================================================================ recipes

const RECIPES: Record<MaterialName, Recipe> = {
  concrete: {
    surface: 'concrete',
    tile: 2,
    bump: 1.6,
    weather: 1,
    grain: 1,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const m = n.fbm(u, v, 4, 5)
      const fine = n.value(u, v, 64)
      const pores = sstep(0.78, 0.9, n.value(u, v, 96, 96, 5.1, 2.3))
      // Faint horizontal formwork seams every half tile.
      const seam = sstep(0.985, 1, Math.cos(v * Math.PI * 4) * 0.5 + 0.5) * 0.4
      const g = 0.46 + (m - 0.5) * 0.18 + (fine - 0.5) * 0.05 - pores * 0.12 - seam * 0.08
      setRGB(o, g * 1.0, g * 0.985, g * 0.955)
      o.rough = 0.86 + (fine - 0.5) * 0.1 + pores * 0.08
      o.metal = 0
      o.height = m * 0.6 + fine * 0.25 - pores * 0.5 - seam * 0.3
      o.alpha = 1
    },
  },
  concrete_grime: {
    surface: 'concrete',
    tile: 2,
    bump: 1.8,
    weather: 1,
    grain: 1,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const m = n.fbm(u, v, 4, 5)
      const fine = n.value(u, v, 64)
      // Vertical run-off streaks: stretched noise, stronger toward the bottom of the tile.
      const streak = n.fbm(u, v, 2, 3, 0.55, 12)
      const runoff = sstep(0.45, 0.8, streak) * (0.45 + 0.55 * (1 - v))
      const blotch = sstep(0.55, 0.75, n.fbm(u, v, 3, 4, 0.6))
      const g = 0.38 + (m - 0.5) * 0.16 + (fine - 0.5) * 0.05 - runoff * 0.14 - blotch * 0.1
      setRGB(o, g * 0.98, g * 0.97, g * 0.9)
      o.rough = 0.9 - runoff * 0.12 + (fine - 0.5) * 0.08
      o.metal = 0
      o.height = m * 0.7 + fine * 0.3 - blotch * 0.2
      o.alpha = 1
    },
  },
  plaster_aged: {
    surface: 'plaster',
    tile: 2,
    bump: 0.9,
    weather: 0.9,
    grain: 0.8,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const m = n.fbm(u, v, 3, 5)
      const stain = sstep(0.55, 0.8, n.fbm(u, v, 2, 4, 0.6))
      const crack = sstep(0.93, 0.985, n.ridge(u, v, 3, 4))
      const trowel = n.fbm(u, v, 8, 2, 0.5, 0.35)
      const base = 0.76 + (m - 0.5) * 0.08 + (trowel - 0.5) * 0.04
      setRGB(o, base * (1 - stain * 0.06), base * (0.97 - stain * 0.1), base * (0.89 - stain * 0.2))
      o.r -= crack * 0.25
      o.g -= crack * 0.25
      o.b -= crack * 0.24
      o.rough = 0.82 + (trowel - 0.5) * 0.08
      o.metal = 0
      o.height = trowel * 0.5 + m * 0.3 - crack * 0.9
      o.alpha = 1
    },
  },
  ceramic_tile: {
    surface: 'tile',
    tile: 1,
    bump: 2.2,
    weather: 0.85,
    grain: 0.5,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // 4×4 tiles of 25 cm with 4 mm grout.
      const tu = u * 4
      const tv = v * 4
      const ix = Math.floor(tu)
      const iy = Math.floor(tv)
      const fu = tu - ix
      const fv = tv - iy
      const edge = Math.min(fu, 1 - fu, fv, 1 - fv) * 0.25
      const grout = 1 - sstep(0.002, 0.0045, edge)
      const bevel = sstep(0.002, 0.012, edge)
      const tint = n.cell(ix, iy)
      const glaze = n.fbm(u, v, 8, 2)
      const dirt = n.fbm(u, v, 6, 3)
      const tr = 0.7 + (tint - 0.5) * 0.04
      const r = lerp(tr * 0.97, 0.3 + dirt * 0.06, grout)
      const g = lerp(tr * 1.04, 0.29 + dirt * 0.05, grout)
      const b = lerp(tr * 0.99, 0.26 + dirt * 0.04, grout)
      setRGB(o, r + (glaze - 0.5) * 0.02, g + (glaze - 0.5) * 0.02, b + (glaze - 0.5) * 0.02)
      o.rough = lerp(0.18 + (glaze - 0.5) * 0.08 + tint * 0.05, 0.92, grout)
      o.metal = 0
      o.height = bevel * 0.8 + glaze * 0.05
      o.alpha = 1
    },
  },
  rusted_steel: {
    surface: 'metal',
    tile: 1.5,
    bump: 1.4,
    weather: 0.9,
    grain: 0.9,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const rustField = n.fbm(u, v, 3, 5, 0.55)
      const rust = sstep(0.42, 0.62, rustField)
      const flake = n.value(u, v, 48)
      const pit = sstep(0.8, 0.92, n.value(u, v, 80, 80, 3.3, 9.1)) * rust
      const mill = n.fbm(u, v, 6, 2, 0.5, 6)
      const sr = 0.5 + (mill - 0.5) * 0.06
      const rr = 0.36 + (flake - 0.5) * 0.12
      setRGB(o, lerp(sr, rr, rust), lerp(sr * 1.01, rr * 0.52, rust), lerp(sr * 1.03, rr * 0.27, rust))
      o.r -= pit * 0.12
      o.g -= pit * 0.08
      o.b -= pit * 0.05
      o.rough = lerp(0.38 + (mill - 0.5) * 0.1, 0.88 + (flake - 0.5) * 0.08, rust)
      o.metal = lerp(1, 0.05, rust)
      o.height = rust * 0.5 + flake * rust * 0.3 - pit * 0.6
      o.alpha = 1
    },
  },
  brushed_metal: {
    surface: 'metal',
    tile: 1,
    bump: 0.6,
    weather: 0.6,
    grain: 0.4,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // Anisotropic brushing along U: very high frequency across V, low along U.
      const brush = n.value(u, v, 256, 4) * 0.6 + n.value(u, v, 128, 2, 7.7, 1.3) * 0.4
      const smudge = n.fbm(u, v, 3, 3)
      const g = 0.62 + (brush - 0.5) * 0.08 - smudge * 0.04
      setRGB(o, g * 0.99, g, g * 1.02)
      o.rough = 0.3 + (brush - 0.5) * 0.12 + sstep(0.6, 0.8, smudge) * 0.15
      o.metal = 1
      o.height = brush * 0.4
      o.alpha = 1
    },
  },
  hazard_stripe: {
    surface: 'metal',
    tile: 1,
    bump: 1.2,
    weather: 1,
    grain: 0.8,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // Diagonal stripes, 4 per meter (tileable because the slope is integer).
      const s = (u + v) * 4
      const f = s - Math.floor(s)
      const stripe = f < 0.5 ? 1 : 0
      const wearField = n.fbm(u, v, 6, 4, 0.6)
      const chip = sstep(0.66, 0.72, wearField + n.value(u, v, 48) * 0.15)
      const scuff = n.fbm(u, v, 12, 2, 0.5, 4)
      const pr = stripe ? 0.78 : 0.06
      const pg = stripe ? 0.56 : 0.06
      const pb = stripe ? 0.05 : 0.06
      const dirt = 1 - (scuff - 0.5) * 0.15
      setRGB(o, lerp(pr * dirt, 0.42, chip), lerp(pg * dirt, 0.42, chip), lerp(pb * dirt, 0.44, chip))
      o.rough = lerp(0.55 + (scuff - 0.5) * 0.15, 0.45, chip)
      o.metal = chip
      o.height = (1 - chip) * 0.4 + scuff * 0.1
      o.alpha = 1
    },
  },
  aged_wood: {
    surface: 'wood',
    tile: 1,
    bump: 1.5,
    weather: 1,
    grain: 0.8,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // Five 20 cm planks running along U.
      const pv = v * 5
      const plank = Math.floor(pv)
      const fv = pv - plank
      const gap = 1 - sstep(0.0, 0.025, Math.min(fv, 1 - fv))
      const tint = n.cell(plank, 1)
      const off = tint * 3
      const warp = n.fbm(u, v, 2, 3) * 3
      const rings = Math.sin((fv * 6 + warp + off) * Math.PI * 2 + n.value(u, v, 8, 1, off, 0) * 4) * 0.5 + 0.5
      const fibre = n.value(u, v, 192, 6, off, 0)
      // Butt joints: each plank has an offset end seam within the tile.
      const jointU = (u + tint) % 1
      const joint = 1 - sstep(0.0, 0.006, Math.min(jointU, 1 - jointU))
      const wear = n.fbm(u, v, 4, 3)
      const base = 0.34 + (tint - 0.5) * 0.1 + rings * 0.06 + (fibre - 0.5) * 0.05
      const dark = Math.max(gap, joint)
      setRGB(o, lerp(base * 1.0, 0.05, dark), lerp(base * 0.72, 0.04, dark), lerp(base * 0.48, 0.03, dark))
      o.rough = 0.68 + (fibre - 0.5) * 0.12 - sstep(0.6, 0.8, wear) * 0.12 + dark * 0.2
      o.metal = 0
      o.height = 0.6 - dark * 0.8 + rings * 0.12 + fibre * 0.08
      o.alpha = 1
    },
  },
  asphalt_wet: {
    surface: 'asphalt',
    tile: 3,
    bump: 1.7,
    weather: 0.5,
    grain: 1,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const aggregate = n.value(u, v, 160)
      const stones = sstep(0.7, 0.85, n.value(u, v, 90, 90, 1.7, 4.4))
      const puddle = sstep(0.52, 0.6, n.fbm(u, v, 3, 4, 0.55))
      const tar = 0.085 + (aggregate - 0.5) * 0.04 + stones * 0.08
      const wet = 1 - puddle * 0.35
      setRGB(o, tar * wet, tar * wet, tar * 1.04 * wet)
      o.rough = lerp(0.82 + (aggregate - 0.5) * 0.15, 0.04, puddle)
      o.metal = 0
      o.height = lerp(aggregate * 0.5 + stones * 0.5, 0.2, puddle)
      o.alpha = 1
    },
  },
  industrial_glass: {
    surface: 'glass',
    tile: 0.5,
    bump: 0.5,
    weather: 0.7,
    grain: 0.4,
    roughness: 1,
    metalness: 1,
    transparent: true,
    pixel(u, v, n, o) {
      // Wired safety glass: 25 mm square wire mesh, grime collecting toward the bottom edge.
      const wu = (u * 20) % 1
      const wv = (v * 20) % 1
      const wire = 1 - sstep(0.03, 0.07, Math.min(wu, 1 - wu, wv, 1 - wv))
      const grime = n.fbm(u, v, 3, 4) * 0.6 + (1 - v) * 0.1
      const g = 0.55 + grime * 0.1
      setRGB(o, lerp(g * 0.92, 0.32, wire), lerp(g, 0.32, wire), lerp(g * 0.97, 0.33, wire))
      o.rough = lerp(0.06 + grime * 0.18, 0.5, wire)
      o.metal = wire * 0.9
      o.height = wire
      o.alpha = lerp(0.18 + grime * 0.2, 1, wire)
    },
  },
  emissive_tube: {
    surface: 'glass',
    tile: 0.5,
    bump: 0.3,
    weather: 0.3,
    grain: 0.3,
    roughness: 1,
    metalness: 1,
    emissive: 0xfff3e4,
    emissiveIntensity: 3.5,
    pixel(u, v, n, o) {
      // Opal diffuser with faint prismatic ribs.
      const rib = Math.sin(u * Math.PI * 2 * 24) * 0.5 + 0.5
      const haze = n.fbm(u, v, 4, 2)
      const g = 0.86 + rib * 0.05 + (haze - 0.5) * 0.04
      setRGB(o, g, g * 0.99, g * 0.96)
      o.rough = 0.42
      o.metal = 0
      o.height = rib * 0.3
      o.alpha = 1
    },
  },
  cardboard_paper: {
    surface: 'cardboard',
    tile: 0.6,
    bump: 1.0,
    weather: 1,
    grain: 0.6,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const flute = Math.sin(v * Math.PI * 2 * 60) * 0.5 + 0.5
      const fibre = n.value(u, v, 220, 220, 2.2, 8.8)
      const blot = sstep(0.58, 0.78, n.fbm(u, v, 3, 4, 0.6))
      // A strip of packing tape across the middle of the tile.
      const tape = sstep(0.42, 0.425, v) - sstep(0.575, 0.58, v)
      const k = 0.52 + (fibre - 0.5) * 0.06 + flute * 0.02 - blot * 0.08
      setRGB(o, lerp(k * 1.0, 0.62, tape * 0.6), lerp(k * 0.78, 0.5, tape * 0.6), lerp(k * 0.53, 0.34, tape * 0.6))
      o.rough = lerp(0.93 + (fibre - 0.5) * 0.05, 0.35, tape)
      o.metal = 0
      o.height = flute * 0.25 + fibre * 0.15 + tape * 0.2
      o.alpha = 1
    },
  },
  polished_marble: {
    surface: 'tile',
    tile: 1.6,
    bump: 1.2,
    weather: 0.55,
    grain: 0.35,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // 2×2 large-format 80 cm polished cream/ivory Asian mall marble floor tiles with crisp grout grid.
      const tu = u * 2
      const tv = v * 2
      const ix = Math.floor(tu)
      const iy = Math.floor(tv)
      const fu = tu - ix
      const fv = tv - iy
      const edge = Math.min(fu, 1 - fu, fv, 1 - fv)
      const grout = 1 - sstep(0.008, 0.018, edge)
      const bevel = sstep(0.008, 0.032, edge)
      const tint = n.cell(ix, iy)
      const ox = tint * 0.67
      const oy = n.cell(ix + 11, iy + 5) * 0.73
      // Domain-warped marble veins, offset per cut slab across grout seams.
      const warp = n.fbm(u + ox, v + oy, 2, 4, 0.55) * 0.22
      const r1 = n.ridge(u + ox + warp, v + oy - warp * 0.7, 3, 4)
      const r2 = n.ridge(u + oy - warp * 0.5, v + ox + warp * 0.8, 5, 3)
      const vein = sat(sstep(0.74, 0.96, r1) * 0.75 + sstep(0.8, 0.97, r2) * 0.45)
      const cloud = n.fbm(u + ox, v + oy, 4, 3)
      const base = 0.79 + (tint - 0.5) * 0.045 + (cloud - 0.5) * 0.05
      const mr = lerp(base * 1.0, 0.49, vein * 0.44)
      const mg = lerp(base * 0.95, 0.45, vein * 0.46)
      const mb = lerp(base * 0.84, 0.39, vein * 0.48)
      setRGB(o, lerp(mr, 0.34, grout), lerp(mg, 0.32, grout), lerp(mb, 0.29, grout))
      o.rough = lerp(0.14 + vein * 0.045 + (cloud - 0.5) * 0.035, 0.84, grout)
      o.metal = 0
      o.height = bevel * 0.55 - vein * 0.04 + cloud * 0.03
      o.alpha = 1
    },
  },
  terrazzo_floor: {
    surface: 'tile',
    tile: 1.2,
    bump: 1.0,
    weather: 0.7,
    grain: 0.5,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // 2×2 60 cm concourse terrazzo tiles with fine divider strips and speckled granite aggregate.
      const tu = u * 2
      const tv = v * 2
      const ix = Math.floor(tu)
      const iy = Math.floor(tv)
      const fu = tu - ix
      const fv = tv - iy
      const edge = Math.min(fu, 1 - fu, fv, 1 - fv)
      const seam = 1 - sstep(0.006, 0.015, edge)
      const bevel = sstep(0.006, 0.026, edge)
      const tileTint = (n.cell(ix, iy) - 0.5) * 0.035
      const matrix = n.fbm(u, v, 4, 3)
      const fine = n.value(u, v, 80)
      const chipDark = sstep(0.7, 0.78, n.value(u, v, 28, 28, 1.3, 4.7))
      const chipWarm = sstep(0.72, 0.8, n.value(u, v, 40, 40, 9.1, 2.5))
      const chipPale = sstep(0.74, 0.82, n.value(u, v, 52, 52, 3.7, 8.2))
      const chipFine = sstep(0.76, 0.85, n.value(u, v, 96, 96, 6.4, 1.9))
      const b0 = 0.57 + tileTint + (matrix - 0.5) * 0.06 + (fine - 0.5) * 0.03
      let r = b0 * 1.0
      let g = b0 * 0.96
      let b = b0 * 0.88
      r = lerp(r, 0.22, chipDark * 0.85)
      g = lerp(g, 0.21, chipDark * 0.85)
      b = lerp(b, 0.2, chipDark * 0.85)
      r = lerp(r, 0.54, chipWarm * 0.75)
      g = lerp(g, 0.44, chipWarm * 0.75)
      b = lerp(b, 0.32, chipWarm * 0.75)
      r = lerp(r, 0.84, chipPale * 0.8)
      g = lerp(g, 0.81, chipPale * 0.8)
      b = lerp(b, 0.74, chipPale * 0.8)
      r = lerp(r, 0.26, chipFine * 0.65)
      g = lerp(g, 0.25, chipFine * 0.65)
      b = lerp(b, 0.23, chipFine * 0.65)
      setRGB(o, lerp(r, 0.38, seam), lerp(g, 0.35, seam), lerp(b, 0.29, seam))
      const chipRough = chipDark * 0.04 - chipPale * 0.05 + (fine - 0.5) * 0.06
      o.rough = lerp(0.28 + chipRough, 0.62, seam)
      o.metal = seam * 0.25
      o.height = bevel * 0.45 + (chipDark + chipWarm + chipPale) * 0.04 + fine * 0.05
      o.alpha = 1
    },
  },
  shutter_metal: {
    surface: 'metal',
    tile: 1.0,
    bump: 2.0,
    weather: 0.85,
    grain: 0.6,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // Corrugated roll-down steel shop shutter: 10 horizontal interlocking slats per meter.
      const sv = v * 10
      const slat = Math.floor(sv)
      const fv = sv - slat
      const groove = 1 - sstep(0.03, 0.13, Math.min(fv, 1 - fv))
      const ridge = Math.sin(fv * Math.PI)
      const rib = Math.sin(fv * Math.PI * 3) * 0.14
      const slatTint = (n.cell(2, slat) - 0.5) * 0.045
      // Subtle vertical roller-guide scuffs + fine horizontal steel grain.
      const scuff = sstep(0.56, 0.82, n.fbm(u, v, 4, 3, 0.55, 8))
      const fine = n.value(u, v, 64, 8)
      const base = 0.44 + slatTint + ridge * 0.06 + rib * 0.03 + (fine - 0.5) * 0.03 - scuff * 0.07
      const g = lerp(base, 0.14, groove * 0.8)
      setRGB(o, g * 0.97, g * 0.99, g * 1.03)
      o.rough = lerp(0.42 + scuff * 0.13 + (fine - 0.5) * 0.08 - ridge * 0.03, 0.74, groove)
      o.metal = lerp(0.73 + scuff * 0.1 - (1 - ridge) * 0.03, 0.42, groove)
      o.height = ridge * 0.65 + rib * 0.18 - groove * 0.6 + scuff * 0.04
      o.alpha = 1
    },
  },
  mall_wood: {
    surface: 'wood',
    tile: 1.2,
    bump: 1.1,
    weather: 0.55,
    grain: 0.45,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // Warm commercial boutique veneer paneling: 6 fine vertical 20 cm planks with lacquer sheen.
      const pu = u * 6
      const plank = Math.floor(pu)
      const fu = pu - plank
      const gap = 1 - sstep(0.0, 0.028, Math.min(fu, 1 - fu))
      const tint = n.cell(plank, 3)
      const off = tint * 3.7
      const warp = n.fbm(u, v, 2, 3, 0.5, 4) * 2.4
      const rings = Math.sin((fu * 5 + warp + off) * Math.PI * 2 + n.value(u, v, 2, 10, 0, off) * 3) * 0.5 + 0.5
      const fibre = n.value(u, v, 6, 160, 0, off)
      const lacquer = n.fbm(u, v, 3, 2)
      const base = 0.46 + (tint - 0.5) * 0.08 + (rings - 0.5) * 0.075 + (fibre - 0.5) * 0.045
      setRGB(o, lerp(base * 1.0, 0.07, gap), lerp(base * 0.63, 0.045, gap), lerp(base * 0.34, 0.025, gap))
      o.rough = lerp(0.34 + (fibre - 0.5) * 0.06 + (lacquer - 0.5) * 0.06 - rings * 0.03, 0.74, gap)
      o.metal = 0
      o.height = 0.55 - gap * 0.7 + rings * 0.09 + fibre * 0.05
      o.alpha = 1
    },
  },
  cinema_carpet: {
    surface: 'carpet',
    tile: 1.0,
    bump: 1.3,
    weather: 0.75,
    grain: 0.7,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // Deep burgundy/oxblood patterned theater carpet with geometric Art-Deco/2008 cineplex motif.
      const gu = (u * 2) % 1
      const gv = (v * 2) % 1
      const dx = Math.abs(gu - 0.5)
      const dy = Math.abs(gv - 0.5)
      const manhattan = dx + dy
      const cheb = Math.max(dx, dy)
      const outerDiamond = 1 - sstep(0.014, 0.034, Math.abs(manhattan - 0.46))
      const innerDiamond = 1 - sstep(0.01, 0.026, Math.abs(manhattan - 0.28))
      const centerDeco = 1 - sstep(0.01, 0.026, Math.abs(cheb - 0.13))
      const cornerAccent = sstep(0.37, 0.42, dx) * sstep(0.37, 0.42, dy)
      const medallion = 1 - sstep(0.26, 0.3, manhattan)
      const motif = sat(Math.max(outerDiamond, innerDiamond * 0.85, centerDeco * 0.75, cornerAccent * 0.65))
      const tuft = n.value(u, v, 128)
      const weave = Math.sin(u * Math.PI * 2 * 48) * Math.sin(v * Math.PI * 2 * 48) * 0.5 + 0.5
      const nap = n.fbm(u, v, 3, 3)
      const pile = 0.88 + (tuft - 0.5) * 0.18 + (weave - 0.5) * 0.08 + (nap - 0.5) * 0.12
      const br = lerp(0.185, 0.105, medallion) * pile
      const bg = lerp(0.028, 0.016, medallion) * pile
      const bb = lerp(0.042, 0.026, medallion) * pile
      setRGB(o, lerp(br, 0.48 * pile, motif), lerp(bg, 0.32 * pile, motif), lerp(bb, 0.11 * pile, motif))
      o.rough = 0.92 + (tuft - 0.5) * 0.06 - motif * 0.03
      o.metal = 0
      o.height = tuft * 0.45 + weave * 0.25 + motif * 0.18 + nap * 0.1
      o.alpha = 1
    },
  },
  parking_concrete: {
    surface: 'concrete',
    tile: 2.5,
    bump: 1.3,
    weather: 0.9,
    grain: 0.85,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      // Sealed underground garage concrete with epoxy sheen, yellow/white safety lane edge hint & oil stains.
      const m = n.fbm(u, v, 4, 5)
      const fine = n.value(u, v, 64)
      const trowel = n.fbm(u, v, 6, 2, 0.5, 0.6)
      const joint = 1 - sstep(0.003, 0.01, Math.min(u, 1 - u, v, 1 - v))
      const oil = sstep(0.62, 0.78, n.fbm(u, v, 3, 4, 0.55))
      const tire = sstep(0.54, 0.76, n.fbm(u, v, 2, 3, 0.5, 0.25)) * 0.18
      // Weathered yellow/white safety lane edge hint along one border of the concrete bay.
      const paintWear = 1 - sstep(0.58, 0.82, n.fbm(u, v, 8, 3)) * 0.42
      const yellowLine = (sstep(0.025, 0.032, v) - sstep(0.072, 0.079, v)) * paintWear
      const whiteLine = (sstep(0.088, 0.094, v) - sstep(0.106, 0.112, v)) * paintWear * 0.75
      const g = 0.36 + (m - 0.5) * 0.12 + (fine - 0.5) * 0.04 + (trowel - 0.5) * 0.04 - joint * 0.12 - tire * 0.06
      const oilDark = 1 - oil * 0.4
      let r = g * 0.96 * oilDark
      let gr = g * 0.98 * oilDark
      let b = g * 1.02 * oilDark * (1 + oil * 0.08)
      r = lerp(r, 0.68, yellowLine)
      gr = lerp(gr, 0.5, yellowLine)
      b = lerp(b, 0.07, yellowLine)
      r = lerp(r, 0.74, whiteLine)
      gr = lerp(gr, 0.74, whiteLine)
      b = lerp(b, 0.71, whiteLine)
      setRGB(o, r, gr, b)
      const baseRough = 0.58 + (fine - 0.5) * 0.08 + (m - 0.5) * 0.06 - oil * 0.32 + tire * 0.08
      o.rough = lerp(lerp(baseRough, 0.46, sat(yellowLine + whiteLine)), 0.9, joint)
      o.metal = 0
      o.height = m * 0.45 + fine * 0.2 + trowel * 0.15 - joint * 0.7 + (yellowLine + whiteLine) * 0.05
      o.alpha = 1
    },
  },
}

/** Recipe metadata for a material (surface tag, tile size, weathering susceptibility). */
export function materialInfo(name: MaterialName): { surface: SurfaceTag; tileMeters: number; weather: number; grain: number } {
  const r = RECIPES[name]
  return { surface: r.surface, tileMeters: r.tile, weather: r.weather, grain: r.grain }
}

export interface MaterialPixels {
  size: number
  /** RGBA8, sRGB-encoded albedo + alpha. */
  albedo: Uint8Array
  /** RGBA8 linear: G = roughness, B = metalness (three.js ORM convention). */
  orm: Uint8Array
  /** RGBA8 linear tangent-space normal map. */
  normal: Uint8Array
}

function hashName(name: string): number {
  let h = 2166136261
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619)
  return h >>> 0
}

const toSrgb8 = (c: number): number => {
  const x = sat(c)
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055
  return Math.round(s * 255)
}

/** Pure, deterministic pixel generation for one material (used for textures and for headless tests). */
export function generateMaterialPixels(name: MaterialName, size = 128, seed = 1337): MaterialPixels {
  const r = RECIPES[name]
  if (!r) throw new Error(`wfe: unknown material '${name}'`)
  const noise = new TileNoise((seed ^ hashName(name)) | 0)
  const n = size * size
  const albedo = new Uint8Array(n * 4)
  const orm = new Uint8Array(n * 4)
  const normal = new Uint8Array(n * 4)
  const height = new Float32Array(n)
  const o: PixelOut = { r: 0, g: 0, b: 0, rough: 1, metal: 0, height: 0, alpha: 1 }
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size
      r.pixel(u, v, noise, o)
      const i = y * size + x
      const k = i * 4
      albedo[k] = toSrgb8(o.r)
      albedo[k + 1] = toSrgb8(o.g)
      albedo[k + 2] = toSrgb8(o.b)
      albedo[k + 3] = Math.round(sat(o.alpha) * 255)
      orm[k] = 255
      orm[k + 1] = Math.round(sat(o.rough) * 255)
      orm[k + 2] = Math.round(sat(o.metal) * 255)
      orm[k + 3] = 255
      height[i] = o.height
    }
  }
  // Sobel normals from the (wrapping) height field.
  const strength = r.bump * (size / 128)
  for (let y = 0; y < size; y++) {
    const ym = ((y - 1 + size) % size) * size
    const y0 = y * size
    const yp = ((y + 1) % size) * size
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size
      const xp = (x + 1) % size
      const tl = height[ym + xm]
      const t = height[ym + x]
      const tr = height[ym + xp]
      const l = height[y0 + xm]
      const rr = height[y0 + xp]
      const bl = height[yp + xm]
      const b = height[yp + x]
      const br = height[yp + xp]
      const dx = (tr + 2 * rr + br - tl - 2 * l - bl) * strength
      // Image rows grow downward while V grows upward in UV space → flip the Y gradient.
      const dy = (bl + 2 * b + br - tl - 2 * t - tr) * strength
      const nx = -dx
      const ny = dy
      const inv = 1 / Math.hypot(nx, ny, 1)
      const k = (y0 + x) * 4
      normal[k] = Math.round((nx * inv * 0.5 + 0.5) * 255)
      normal[k + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255)
      normal[k + 2] = Math.round((inv * 0.5 + 0.5) * 255)
      normal[k + 3] = 255
    }
  }
  return { size, albedo, orm, normal }
}

// ============================================================================================ textures

function makeTexture(data: Uint8Array, size: number, srgb: boolean, repeat: number): THREE.Texture {
  let tex: THREE.Texture
  const doc = (globalThis as { document?: Document }).document
  let canvas: HTMLCanvasElement | null = null
  if (doc && typeof doc.createElement === 'function') {
    try {
      canvas = doc.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      if (!ctx) canvas = null
      else {
        const img = ctx.createImageData(size, size)
        img.data.set(data)
        ctx.putImageData(img, 0, 0)
      }
    } catch {
      canvas = null
    }
  }
  if (canvas) {
    tex = new THREE.CanvasTexture(canvas)
    // Canvas rows are top-down; keep the same orientation as the DataTexture path.
    tex.flipY = false
  } else {
    tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  }
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat, repeat)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 8
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.needsUpdate = true
  return tex
}

// ============================================================================================ TSL signature

export interface WeatheringSettings {
  /** World Y of the floor the damp band is measured from (default 0). */
  floorLevel?: number
  /** Height of the damp/grime band above the floor (m, default 0.45). */
  height?: number
  /** Global weathering strength 0..1+ (default 1). */
  strength?: number
  /** Global world micro-grain strength 0..1+ (default 1). */
  grain?: number
}

/** Shared TSL uniforms; change `.value` at runtime to retune every library material at once. */
export interface WeatheringUniforms {
  floorLevel: THREE.UniformNode<'float', number>
  height: THREE.UniformNode<'float', number>
  strength: THREE.UniformNode<'float', number>
  grain: THREE.UniformNode<'float', number>
}

export function createWeatheringUniforms(s: WeatheringSettings = {}): WeatheringUniforms {
  return {
    floorLevel: uniform(s.floorLevel ?? 0),
    height: uniform(s.height ?? 0.45),
    strength: uniform(s.strength ?? 1),
    grain: uniform(s.grain ?? 1),
  }
}

/**
 * Apply WFE's signature TSL layers (world micro-grain + floor-height damp/grime) to any node material.
 * Keeps `material.map` / `roughnessMap` / `color` / `roughness` behaviour (built on `materialColor` /
 * `materialRoughness`), so texture swaps and tint changes keep working.
 */
export function applyWfeSignature(
  material: THREE.MeshStandardNodeMaterial,
  u: WeatheringUniforms,
  weather = 1,
  grain = 1,
): THREE.MeshStandardNodeMaterial {
  // TSL node graphs are dynamically typed; operate through a loose alias to keep the graph readable.
  const pw = positionWorld as any
  // --- world-space micro-grain (two octaves, meters) ---
  const g1 = mx_noise_float(pw.mul(37.0)) as any
  const g2 = mx_noise_float(pw.mul(113.0).add(vec3(17.1, 3.7, 9.2))) as any
  const micro = g1.mul(0.65).add(g2.mul(0.35)).mul(u.grain).mul(grain)
  // --- floor-height damp band ---
  const above = pw.y.sub(u.floorLevel)
  const band = smoothstep(u.height, float(0.0), above) as any
  // Patchy, wicking-up silhouette: low-frequency noise lifts/lowers the band edge.
  const patch = mx_noise_float(pw.mul(vec3(1.6, 0.9, 1.6)).add(vec3(3.1, 0.0, 7.7))) as any
  const wick = smoothstep(float(-0.45), float(0.55), patch.add(band.mul(0.9)).sub(0.25)) as any
  const damp = clamp(band.mul(wick).mul(u.strength).mul(weather), 0.0, 1.0) as any
  // Upward-facing surfaces gather faint puddling / dust in low spots.
  const up = smoothstep(float(0.6), float(0.95), normalWorld.y) as any
  const pool = smoothstep(float(0.25), float(0.6), mx_noise_float(pw.mul(vec3(0.7, 0.0, 0.7)))) as any
  const floorWet = up.mul(pool).mul(band).mul(u.strength).mul(weather).mul(0.6)
  // Dust (chalky, lighter roughness lift) dominates where the patch noise is dry; moisture elsewhere.
  const dusty = smoothstep(float(0.2), float(0.6), mx_noise_float(pw.mul(2.3)) as any) as any

  const tint = mix(vec3(1.0, 1.0, 1.0), vec3(0.6, 0.58, 0.54), damp) as any
  const grainTint = float(1.0).add(micro.mul(0.06))
  material.colorNode = (materialColor as any).rgb.mul(tint).mul(grainTint).mul(float(1.0).sub(floorWet.mul(0.25)))

  const roughDamp = damp.mul(mix(float(-0.28), float(0.12), dusty) as any)
  material.roughnessNode = clamp(
    (materialRoughness as any).add(micro.mul(0.05)).add(roughDamp).sub(floorWet.mul(0.5)),
    0.03,
    1.0,
  )
  material.userData.wfeSignature = true
  return material
}

// ============================================================================================ library

export interface MaterialLibraryOptions {
  /** Texture resolution (default 256 in a browser, 64 headless). */
  size?: number
  weathering?: WeatheringSettings
}

export interface MaterialLibrary {
  readonly seed: number
  readonly names: readonly MaterialName[]
  readonly materials: Readonly<Record<MaterialName, THREE.MeshStandardNodeMaterial>>
  readonly weathering: WeatheringUniforms
  /** Shared material by name (throws on unknown names; satisfies `SceneBuilder`'s `MaterialSource`). */
  get(name: string): THREE.MeshStandardNodeMaterial
  has(name: string): name is MaterialName
  /** A fresh material instance sharing this library's textures and uniforms (per-fixture emissive, tints…). */
  instance(name: MaterialName, overrides?: { color?: THREE.ColorRepresentation; emissiveIntensity?: number }): THREE.MeshStandardNodeMaterial
  /** Acoustic surface tag for a material name or material. */
  surfaceOf(m: string | THREE.Material): string
  dispose(): void
}

interface TexSet {
  map: THREE.Texture
  orm: THREE.Texture
  normal: THREE.Texture
}

/**
 * Build the 18 WFE procedural PBR materials. Deterministic for a given `seed`.
 * Works in browsers (canvas upload) and headless Node (`DataTexture`).
 */
export function createMaterialLibrary(seed = 1337, o: MaterialLibraryOptions = {}): MaterialLibrary {
  const headless = typeof (globalThis as { document?: unknown }).document === 'undefined'
  const size = o.size ?? (headless ? 64 : 256)
  const weathering = createWeatheringUniforms(o.weathering)
  const texSets = new Map<MaterialName, TexSet>()
  const created: THREE.Material[] = []

  const texturesFor = (name: MaterialName): TexSet => {
    let t = texSets.get(name)
    if (t) return t
    const px = generateMaterialPixels(name, size, seed)
    const rep = 1 / RECIPES[name].tile
    t = {
      map: makeTexture(px.albedo, size, true, rep),
      orm: makeTexture(px.orm, size, false, rep),
      normal: makeTexture(px.normal, size, false, rep),
    }
    t.map.name = `${name}_albedo`
    t.orm.name = `${name}_orm`
    t.normal.name = `${name}_normal`
    texSets.set(name, t)
    return t
  }

  const build = (name: MaterialName): THREE.MeshStandardNodeMaterial => {
    const r = RECIPES[name]
    const t = texturesFor(name)
    const m = new THREE.MeshStandardNodeMaterial({
      map: t.map,
      roughnessMap: t.orm,
      metalnessMap: t.orm,
      normalMap: t.normal,
      roughness: r.roughness,
      metalness: r.metalness,
    })
    m.name = `wfe_${name}`
    if (r.transparent) {
      m.transparent = true
      m.depthWrite = false
      m.side = THREE.DoubleSide
    }
    if (r.emissive !== undefined) {
      m.emissive = new THREE.Color(r.emissive)
      m.emissiveIntensity = r.emissiveIntensity ?? 1
    }
    m.userData.surface = r.surface
    m.userData.wfeMaterial = name
    applyWfeSignature(m, weathering, r.weather, r.grain)
    created.push(m)
    return m
  }

  const materials = {} as Record<MaterialName, THREE.MeshStandardNodeMaterial>
  for (const name of MATERIAL_NAMES) materials[name] = build(name)

  const has = (name: string): name is MaterialName => Object.prototype.hasOwnProperty.call(RECIPES, name)

  return {
    seed,
    names: MATERIAL_NAMES,
    materials,
    weathering,
    get(name: string) {
      if (!has(name)) throw new Error(`wfe: unknown library material '${name}' (have: ${MATERIAL_NAMES.join(', ')})`)
      return materials[name]
    },
    has,
    instance(name, ov = {}) {
      if (!has(name)) throw new Error(`wfe: unknown library material '${name}'`)
      const m = build(name)
      if (ov.color !== undefined) m.color.set(ov.color)
      if (ov.emissiveIntensity !== undefined) m.emissiveIntensity = ov.emissiveIntensity
      return m
    },
    surfaceOf(m) {
      if (typeof m === 'string') return has(m) ? RECIPES[m].surface : 'concrete'
      return (m.userData?.surface as string | undefined) ?? 'concrete'
    },
    dispose() {
      for (const m of created) m.dispose()
      created.length = 0
      for (const t of texSets.values()) {
        t.map.dispose()
        t.orm.dispose()
        t.normal.dispose()
      }
      texSets.clear()
    },
  }
}
