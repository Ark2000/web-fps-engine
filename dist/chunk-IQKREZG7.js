import {
  applyWorldUVs
} from "./chunk-JPLYGOQS.js";
import {
  MASK_DOOR,
  MASK_PHYSICS,
  MASK_SIGHT,
  MASK_SOLID
} from "./chunk-MMOCR2NI.js";

// src/library/materials.ts
import * as THREE from "three/webgpu";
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
  vec3
} from "three/tsl";
var MATERIAL_NAMES = [
  "concrete",
  "concrete_grime",
  "plaster_aged",
  "ceramic_tile",
  "rusted_steel",
  "brushed_metal",
  "hazard_stripe",
  "aged_wood",
  "asphalt_wet",
  "industrial_glass",
  "emissive_tube",
  "cardboard_paper",
  "polished_marble",
  "terrazzo_floor",
  "shutter_metal",
  "mall_wood",
  "cinema_carpet",
  "parking_concrete"
];
var TileNoise = class {
  perm;
  vals;
  constructor(seed) {
    let s = (seed | 0) ^ 2654435769;
    const rnd = () => {
      s = s + 1831565813 | 0;
      let t = Math.imul(s ^ s >>> 15, 1 | s);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    this.perm = new Uint16Array(512);
    this.vals = new Float32Array(256);
    const p = new Uint16Array(256);
    for (let i = 0; i < 256; i++) {
      p[i] = i;
      this.vals[i] = rnd();
    }
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }
  lattice(ix, iy) {
    return this.vals[this.perm[this.perm[ix & 255] + (iy & 255) & 511]];
  }
  /** Value noise in [0,1], periodic with period `freq` lattice cells across the unit square. */
  value(u, v, freq, fx = freq, ox = 0, oy = 0) {
    const fy = freq;
    const x = u * fx + ox;
    const y = v * fy + oy;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = x - x0;
    const ty = y - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const px = Math.max(1, Math.round(fx));
    const py = Math.max(1, Math.round(fy));
    const ax = (x0 % px + px) % px;
    const ay = (y0 % py + py) % py;
    const bx = (ax + 1) % px;
    const by = (ay + 1) % py;
    const a = this.lattice(ax, ay);
    const b = this.lattice(bx, ay);
    const c = this.lattice(ax, by);
    const d = this.lattice(bx, by);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  /** Tileable fBm in [0,1] (integer base frequency, lacunarity 2). */
  fbm(u, v, freq, octaves = 4, gain = 0.5, stretchX = 1) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = freq;
    for (let o = 0; o < octaves; o++) {
      sum += this.value(u, v, f, f * stretchX, o * 17.3, o * 31.7) * amp;
      norm += amp;
      amp *= gain;
      f *= 2;
    }
    return sum / norm;
  }
  /** Ridged fBm in [0,1] (crack / vein lines near 1). */
  ridge(u, v, freq, octaves = 3) {
    const n = this.fbm(u, v, freq, octaves);
    return 1 - Math.abs(n * 2 - 1);
  }
  /** Hash of an integer cell, in [0,1). */
  cell(ix, iy) {
    return this.lattice(ix * 7 + 3, iy * 13 + 5);
  }
};
var sat = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
var sstep = (a, b, x) => {
  const t = sat((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
var lerp = (a, b, t) => a + (b - a) * t;
function setRGB(o, r, g, b) {
  o.r = r;
  o.g = g;
  o.b = b;
}
var RECIPES = {
  concrete: {
    surface: "concrete",
    tile: 2,
    bump: 1.6,
    weather: 1,
    grain: 1,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const m = n.fbm(u, v, 4, 5);
      const fine = n.value(u, v, 64);
      const pores = sstep(0.78, 0.9, n.value(u, v, 96, 96, 5.1, 2.3));
      const seam = sstep(0.985, 1, Math.cos(v * Math.PI * 4) * 0.5 + 0.5) * 0.4;
      const g = 0.46 + (m - 0.5) * 0.18 + (fine - 0.5) * 0.05 - pores * 0.12 - seam * 0.08;
      setRGB(o, g * 1, g * 0.985, g * 0.955);
      o.rough = 0.86 + (fine - 0.5) * 0.1 + pores * 0.08;
      o.metal = 0;
      o.height = m * 0.6 + fine * 0.25 - pores * 0.5 - seam * 0.3;
      o.alpha = 1;
    }
  },
  concrete_grime: {
    surface: "concrete",
    tile: 2,
    bump: 1.8,
    weather: 1,
    grain: 1,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const m = n.fbm(u, v, 4, 5);
      const fine = n.value(u, v, 64);
      const streak = n.fbm(u, v, 2, 3, 0.55, 12);
      const runoff = sstep(0.45, 0.8, streak) * (0.45 + 0.55 * (1 - v));
      const blotch = sstep(0.55, 0.75, n.fbm(u, v, 3, 4, 0.6));
      const g = 0.38 + (m - 0.5) * 0.16 + (fine - 0.5) * 0.05 - runoff * 0.14 - blotch * 0.1;
      setRGB(o, g * 0.98, g * 0.97, g * 0.9);
      o.rough = 0.9 - runoff * 0.12 + (fine - 0.5) * 0.08;
      o.metal = 0;
      o.height = m * 0.7 + fine * 0.3 - blotch * 0.2;
      o.alpha = 1;
    }
  },
  plaster_aged: {
    surface: "plaster",
    tile: 2,
    bump: 0.9,
    weather: 0.9,
    grain: 0.8,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const m = n.fbm(u, v, 3, 5);
      const stain = sstep(0.55, 0.8, n.fbm(u, v, 2, 4, 0.6));
      const crack = sstep(0.93, 0.985, n.ridge(u, v, 3, 4));
      const trowel = n.fbm(u, v, 8, 2, 0.5, 0.35);
      const base = 0.76 + (m - 0.5) * 0.08 + (trowel - 0.5) * 0.04;
      setRGB(o, base * (1 - stain * 0.06), base * (0.97 - stain * 0.1), base * (0.89 - stain * 0.2));
      o.r -= crack * 0.25;
      o.g -= crack * 0.25;
      o.b -= crack * 0.24;
      o.rough = 0.82 + (trowel - 0.5) * 0.08;
      o.metal = 0;
      o.height = trowel * 0.5 + m * 0.3 - crack * 0.9;
      o.alpha = 1;
    }
  },
  ceramic_tile: {
    surface: "tile",
    tile: 1,
    bump: 2.2,
    weather: 0.85,
    grain: 0.5,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const tu = u * 4;
      const tv = v * 4;
      const ix = Math.floor(tu);
      const iy = Math.floor(tv);
      const fu = tu - ix;
      const fv = tv - iy;
      const edge = Math.min(fu, 1 - fu, fv, 1 - fv) * 0.25;
      const grout = 1 - sstep(2e-3, 45e-4, edge);
      const bevel = sstep(2e-3, 0.012, edge);
      const tint = n.cell(ix, iy);
      const glaze = n.fbm(u, v, 8, 2);
      const dirt = n.fbm(u, v, 6, 3);
      const tr = 0.7 + (tint - 0.5) * 0.04;
      const r = lerp(tr * 0.97, 0.3 + dirt * 0.06, grout);
      const g = lerp(tr * 1.04, 0.29 + dirt * 0.05, grout);
      const b = lerp(tr * 0.99, 0.26 + dirt * 0.04, grout);
      setRGB(o, r + (glaze - 0.5) * 0.02, g + (glaze - 0.5) * 0.02, b + (glaze - 0.5) * 0.02);
      o.rough = lerp(0.18 + (glaze - 0.5) * 0.08 + tint * 0.05, 0.92, grout);
      o.metal = 0;
      o.height = bevel * 0.8 + glaze * 0.05;
      o.alpha = 1;
    }
  },
  rusted_steel: {
    surface: "metal",
    tile: 1.5,
    bump: 1.4,
    weather: 0.9,
    grain: 0.9,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const rustField = n.fbm(u, v, 3, 5, 0.55);
      const rust = sstep(0.42, 0.62, rustField);
      const flake = n.value(u, v, 48);
      const pit = sstep(0.8, 0.92, n.value(u, v, 80, 80, 3.3, 9.1)) * rust;
      const mill = n.fbm(u, v, 6, 2, 0.5, 6);
      const sr = 0.5 + (mill - 0.5) * 0.06;
      const rr = 0.36 + (flake - 0.5) * 0.12;
      setRGB(o, lerp(sr, rr, rust), lerp(sr * 1.01, rr * 0.52, rust), lerp(sr * 1.03, rr * 0.27, rust));
      o.r -= pit * 0.12;
      o.g -= pit * 0.08;
      o.b -= pit * 0.05;
      o.rough = lerp(0.38 + (mill - 0.5) * 0.1, 0.88 + (flake - 0.5) * 0.08, rust);
      o.metal = lerp(1, 0.05, rust);
      o.height = rust * 0.5 + flake * rust * 0.3 - pit * 0.6;
      o.alpha = 1;
    }
  },
  brushed_metal: {
    surface: "metal",
    tile: 1,
    bump: 0.6,
    weather: 0.6,
    grain: 0.4,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const brush = n.value(u, v, 256, 4) * 0.6 + n.value(u, v, 128, 2, 7.7, 1.3) * 0.4;
      const smudge = n.fbm(u, v, 3, 3);
      const g = 0.62 + (brush - 0.5) * 0.08 - smudge * 0.04;
      setRGB(o, g * 0.99, g, g * 1.02);
      o.rough = 0.3 + (brush - 0.5) * 0.12 + sstep(0.6, 0.8, smudge) * 0.15;
      o.metal = 1;
      o.height = brush * 0.4;
      o.alpha = 1;
    }
  },
  hazard_stripe: {
    surface: "metal",
    tile: 1,
    bump: 1.2,
    weather: 1,
    grain: 0.8,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const s = (u + v) * 4;
      const f = s - Math.floor(s);
      const stripe = f < 0.5 ? 1 : 0;
      const wearField = n.fbm(u, v, 6, 4, 0.6);
      const chip = sstep(0.66, 0.72, wearField + n.value(u, v, 48) * 0.15);
      const scuff = n.fbm(u, v, 12, 2, 0.5, 4);
      const pr = stripe ? 0.78 : 0.06;
      const pg = stripe ? 0.56 : 0.06;
      const pb = stripe ? 0.05 : 0.06;
      const dirt = 1 - (scuff - 0.5) * 0.15;
      setRGB(o, lerp(pr * dirt, 0.42, chip), lerp(pg * dirt, 0.42, chip), lerp(pb * dirt, 0.44, chip));
      o.rough = lerp(0.55 + (scuff - 0.5) * 0.15, 0.45, chip);
      o.metal = chip;
      o.height = (1 - chip) * 0.4 + scuff * 0.1;
      o.alpha = 1;
    }
  },
  aged_wood: {
    surface: "wood",
    tile: 1,
    bump: 1.5,
    weather: 1,
    grain: 0.8,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const pv = v * 5;
      const plank = Math.floor(pv);
      const fv = pv - plank;
      const gap = 1 - sstep(0, 0.025, Math.min(fv, 1 - fv));
      const tint = n.cell(plank, 1);
      const off = tint * 3;
      const warp = n.fbm(u, v, 2, 3) * 3;
      const rings = Math.sin((fv * 6 + warp + off) * Math.PI * 2 + n.value(u, v, 8, 1, off, 0) * 4) * 0.5 + 0.5;
      const fibre = n.value(u, v, 192, 6, off, 0);
      const jointU = (u + tint) % 1;
      const joint = 1 - sstep(0, 6e-3, Math.min(jointU, 1 - jointU));
      const wear = n.fbm(u, v, 4, 3);
      const base = 0.34 + (tint - 0.5) * 0.1 + rings * 0.06 + (fibre - 0.5) * 0.05;
      const dark = Math.max(gap, joint);
      setRGB(o, lerp(base * 1, 0.05, dark), lerp(base * 0.72, 0.04, dark), lerp(base * 0.48, 0.03, dark));
      o.rough = 0.68 + (fibre - 0.5) * 0.12 - sstep(0.6, 0.8, wear) * 0.12 + dark * 0.2;
      o.metal = 0;
      o.height = 0.6 - dark * 0.8 + rings * 0.12 + fibre * 0.08;
      o.alpha = 1;
    }
  },
  asphalt_wet: {
    surface: "asphalt",
    tile: 3,
    bump: 1.7,
    weather: 0.5,
    grain: 1,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const aggregate = n.value(u, v, 160);
      const stones = sstep(0.7, 0.85, n.value(u, v, 90, 90, 1.7, 4.4));
      const puddle = sstep(0.52, 0.6, n.fbm(u, v, 3, 4, 0.55));
      const tar = 0.085 + (aggregate - 0.5) * 0.04 + stones * 0.08;
      const wet = 1 - puddle * 0.35;
      setRGB(o, tar * wet, tar * wet, tar * 1.04 * wet);
      o.rough = lerp(0.82 + (aggregate - 0.5) * 0.15, 0.04, puddle);
      o.metal = 0;
      o.height = lerp(aggregate * 0.5 + stones * 0.5, 0.2, puddle);
      o.alpha = 1;
    }
  },
  industrial_glass: {
    surface: "glass",
    tile: 0.5,
    bump: 0.5,
    weather: 0.7,
    grain: 0.4,
    roughness: 1,
    metalness: 1,
    transparent: true,
    pixel(u, v, n, o) {
      const wu = u * 20 % 1;
      const wv = v * 20 % 1;
      const wire = 1 - sstep(0.03, 0.07, Math.min(wu, 1 - wu, wv, 1 - wv));
      const grime = n.fbm(u, v, 3, 4) * 0.6 + (1 - v) * 0.1;
      const g = 0.55 + grime * 0.1;
      setRGB(o, lerp(g * 0.92, 0.32, wire), lerp(g, 0.32, wire), lerp(g * 0.97, 0.33, wire));
      o.rough = lerp(0.06 + grime * 0.18, 0.5, wire);
      o.metal = wire * 0.9;
      o.height = wire;
      o.alpha = lerp(0.18 + grime * 0.2, 1, wire);
    }
  },
  emissive_tube: {
    surface: "glass",
    tile: 0.5,
    bump: 0.3,
    weather: 0.3,
    grain: 0.3,
    roughness: 1,
    metalness: 1,
    emissive: 16774116,
    emissiveIntensity: 3.5,
    pixel(u, v, n, o) {
      const rib = Math.sin(u * Math.PI * 2 * 24) * 0.5 + 0.5;
      const haze = n.fbm(u, v, 4, 2);
      const g = 0.86 + rib * 0.05 + (haze - 0.5) * 0.04;
      setRGB(o, g, g * 0.99, g * 0.96);
      o.rough = 0.42;
      o.metal = 0;
      o.height = rib * 0.3;
      o.alpha = 1;
    }
  },
  cardboard_paper: {
    surface: "cardboard",
    tile: 0.6,
    bump: 1,
    weather: 1,
    grain: 0.6,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const flute = Math.sin(v * Math.PI * 2 * 60) * 0.5 + 0.5;
      const fibre = n.value(u, v, 220, 220, 2.2, 8.8);
      const blot = sstep(0.58, 0.78, n.fbm(u, v, 3, 4, 0.6));
      const tape = sstep(0.42, 0.425, v) - sstep(0.575, 0.58, v);
      const k = 0.52 + (fibre - 0.5) * 0.06 + flute * 0.02 - blot * 0.08;
      setRGB(o, lerp(k * 1, 0.62, tape * 0.6), lerp(k * 0.78, 0.5, tape * 0.6), lerp(k * 0.53, 0.34, tape * 0.6));
      o.rough = lerp(0.93 + (fibre - 0.5) * 0.05, 0.35, tape);
      o.metal = 0;
      o.height = flute * 0.25 + fibre * 0.15 + tape * 0.2;
      o.alpha = 1;
    }
  },
  polished_marble: {
    surface: "tile",
    tile: 1.6,
    bump: 1.2,
    weather: 0.55,
    grain: 0.35,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const tu = u * 2;
      const tv = v * 2;
      const ix = Math.floor(tu);
      const iy = Math.floor(tv);
      const fu = tu - ix;
      const fv = tv - iy;
      const edge = Math.min(fu, 1 - fu, fv, 1 - fv);
      const grout = 1 - sstep(8e-3, 0.018, edge);
      const bevel = sstep(8e-3, 0.032, edge);
      const tint = n.cell(ix, iy);
      const ox = tint * 0.67;
      const oy = n.cell(ix + 11, iy + 5) * 0.73;
      const warp = n.fbm(u + ox, v + oy, 2, 4, 0.55) * 0.22;
      const r1 = n.ridge(u + ox + warp, v + oy - warp * 0.7, 3, 4);
      const r2 = n.ridge(u + oy - warp * 0.5, v + ox + warp * 0.8, 5, 3);
      const vein = sat(sstep(0.74, 0.96, r1) * 0.75 + sstep(0.8, 0.97, r2) * 0.45);
      const cloud = n.fbm(u + ox, v + oy, 4, 3);
      const base = 0.79 + (tint - 0.5) * 0.045 + (cloud - 0.5) * 0.05;
      const mr = lerp(base * 1, 0.49, vein * 0.44);
      const mg = lerp(base * 0.95, 0.45, vein * 0.46);
      const mb = lerp(base * 0.84, 0.39, vein * 0.48);
      setRGB(o, lerp(mr, 0.34, grout), lerp(mg, 0.32, grout), lerp(mb, 0.29, grout));
      o.rough = lerp(0.14 + vein * 0.045 + (cloud - 0.5) * 0.035, 0.84, grout);
      o.metal = 0;
      o.height = bevel * 0.55 - vein * 0.04 + cloud * 0.03;
      o.alpha = 1;
    }
  },
  terrazzo_floor: {
    surface: "tile",
    tile: 1.2,
    bump: 1,
    weather: 0.7,
    grain: 0.5,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const tu = u * 2;
      const tv = v * 2;
      const ix = Math.floor(tu);
      const iy = Math.floor(tv);
      const fu = tu - ix;
      const fv = tv - iy;
      const edge = Math.min(fu, 1 - fu, fv, 1 - fv);
      const seam = 1 - sstep(6e-3, 0.015, edge);
      const bevel = sstep(6e-3, 0.026, edge);
      const tileTint = (n.cell(ix, iy) - 0.5) * 0.035;
      const matrix = n.fbm(u, v, 4, 3);
      const fine = n.value(u, v, 80);
      const chipDark = sstep(0.7, 0.78, n.value(u, v, 28, 28, 1.3, 4.7));
      const chipWarm = sstep(0.72, 0.8, n.value(u, v, 40, 40, 9.1, 2.5));
      const chipPale = sstep(0.74, 0.82, n.value(u, v, 52, 52, 3.7, 8.2));
      const chipFine = sstep(0.76, 0.85, n.value(u, v, 96, 96, 6.4, 1.9));
      const b0 = 0.57 + tileTint + (matrix - 0.5) * 0.06 + (fine - 0.5) * 0.03;
      let r = b0 * 1;
      let g = b0 * 0.96;
      let b = b0 * 0.88;
      r = lerp(r, 0.22, chipDark * 0.85);
      g = lerp(g, 0.21, chipDark * 0.85);
      b = lerp(b, 0.2, chipDark * 0.85);
      r = lerp(r, 0.54, chipWarm * 0.75);
      g = lerp(g, 0.44, chipWarm * 0.75);
      b = lerp(b, 0.32, chipWarm * 0.75);
      r = lerp(r, 0.84, chipPale * 0.8);
      g = lerp(g, 0.81, chipPale * 0.8);
      b = lerp(b, 0.74, chipPale * 0.8);
      r = lerp(r, 0.26, chipFine * 0.65);
      g = lerp(g, 0.25, chipFine * 0.65);
      b = lerp(b, 0.23, chipFine * 0.65);
      setRGB(o, lerp(r, 0.38, seam), lerp(g, 0.35, seam), lerp(b, 0.29, seam));
      const chipRough = chipDark * 0.04 - chipPale * 0.05 + (fine - 0.5) * 0.06;
      o.rough = lerp(0.28 + chipRough, 0.62, seam);
      o.metal = seam * 0.25;
      o.height = bevel * 0.45 + (chipDark + chipWarm + chipPale) * 0.04 + fine * 0.05;
      o.alpha = 1;
    }
  },
  shutter_metal: {
    surface: "metal",
    tile: 1,
    bump: 2,
    weather: 0.85,
    grain: 0.6,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const sv = v * 10;
      const slat = Math.floor(sv);
      const fv = sv - slat;
      const groove = 1 - sstep(0.03, 0.13, Math.min(fv, 1 - fv));
      const ridge = Math.sin(fv * Math.PI);
      const rib = Math.sin(fv * Math.PI * 3) * 0.14;
      const slatTint = (n.cell(2, slat) - 0.5) * 0.045;
      const scuff = sstep(0.56, 0.82, n.fbm(u, v, 4, 3, 0.55, 8));
      const fine = n.value(u, v, 64, 8);
      const base = 0.44 + slatTint + ridge * 0.06 + rib * 0.03 + (fine - 0.5) * 0.03 - scuff * 0.07;
      const g = lerp(base, 0.14, groove * 0.8);
      setRGB(o, g * 0.97, g * 0.99, g * 1.03);
      o.rough = lerp(0.42 + scuff * 0.13 + (fine - 0.5) * 0.08 - ridge * 0.03, 0.74, groove);
      o.metal = lerp(0.73 + scuff * 0.1 - (1 - ridge) * 0.03, 0.42, groove);
      o.height = ridge * 0.65 + rib * 0.18 - groove * 0.6 + scuff * 0.04;
      o.alpha = 1;
    }
  },
  mall_wood: {
    surface: "wood",
    tile: 1.2,
    bump: 1.1,
    weather: 0.55,
    grain: 0.45,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const pu = u * 6;
      const plank = Math.floor(pu);
      const fu = pu - plank;
      const gap = 1 - sstep(0, 0.028, Math.min(fu, 1 - fu));
      const tint = n.cell(plank, 3);
      const off = tint * 3.7;
      const warp = n.fbm(u, v, 2, 3, 0.5, 4) * 2.4;
      const rings = Math.sin((fu * 5 + warp + off) * Math.PI * 2 + n.value(u, v, 2, 10, 0, off) * 3) * 0.5 + 0.5;
      const fibre = n.value(u, v, 6, 160, 0, off);
      const lacquer = n.fbm(u, v, 3, 2);
      const base = 0.46 + (tint - 0.5) * 0.08 + (rings - 0.5) * 0.075 + (fibre - 0.5) * 0.045;
      setRGB(o, lerp(base * 1, 0.07, gap), lerp(base * 0.63, 0.045, gap), lerp(base * 0.34, 0.025, gap));
      o.rough = lerp(0.34 + (fibre - 0.5) * 0.06 + (lacquer - 0.5) * 0.06 - rings * 0.03, 0.74, gap);
      o.metal = 0;
      o.height = 0.55 - gap * 0.7 + rings * 0.09 + fibre * 0.05;
      o.alpha = 1;
    }
  },
  cinema_carpet: {
    surface: "carpet",
    tile: 1,
    bump: 1.3,
    weather: 0.75,
    grain: 0.7,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const gu = u * 2 % 1;
      const gv = v * 2 % 1;
      const dx = Math.abs(gu - 0.5);
      const dy = Math.abs(gv - 0.5);
      const manhattan = dx + dy;
      const cheb = Math.max(dx, dy);
      const outerDiamond = 1 - sstep(0.014, 0.034, Math.abs(manhattan - 0.46));
      const innerDiamond = 1 - sstep(0.01, 0.026, Math.abs(manhattan - 0.28));
      const centerDeco = 1 - sstep(0.01, 0.026, Math.abs(cheb - 0.13));
      const cornerAccent = sstep(0.37, 0.42, dx) * sstep(0.37, 0.42, dy);
      const medallion = 1 - sstep(0.26, 0.3, manhattan);
      const motif = sat(Math.max(outerDiamond, innerDiamond * 0.85, centerDeco * 0.75, cornerAccent * 0.65));
      const tuft = n.value(u, v, 128);
      const weave = Math.sin(u * Math.PI * 2 * 48) * Math.sin(v * Math.PI * 2 * 48) * 0.5 + 0.5;
      const nap = n.fbm(u, v, 3, 3);
      const pile = 0.88 + (tuft - 0.5) * 0.18 + (weave - 0.5) * 0.08 + (nap - 0.5) * 0.12;
      const br = lerp(0.185, 0.105, medallion) * pile;
      const bg = lerp(0.028, 0.016, medallion) * pile;
      const bb = lerp(0.042, 0.026, medallion) * pile;
      setRGB(o, lerp(br, 0.48 * pile, motif), lerp(bg, 0.32 * pile, motif), lerp(bb, 0.11 * pile, motif));
      o.rough = 0.92 + (tuft - 0.5) * 0.06 - motif * 0.03;
      o.metal = 0;
      o.height = tuft * 0.45 + weave * 0.25 + motif * 0.18 + nap * 0.1;
      o.alpha = 1;
    }
  },
  parking_concrete: {
    surface: "concrete",
    tile: 2.5,
    bump: 1.3,
    weather: 0.9,
    grain: 0.85,
    roughness: 1,
    metalness: 1,
    pixel(u, v, n, o) {
      const m = n.fbm(u, v, 4, 5);
      const fine = n.value(u, v, 64);
      const trowel = n.fbm(u, v, 6, 2, 0.5, 0.6);
      const joint = 1 - sstep(3e-3, 0.01, Math.min(u, 1 - u, v, 1 - v));
      const oil = sstep(0.62, 0.78, n.fbm(u, v, 3, 4, 0.55));
      const tire = sstep(0.54, 0.76, n.fbm(u, v, 2, 3, 0.5, 0.25)) * 0.18;
      const paintWear = 1 - sstep(0.58, 0.82, n.fbm(u, v, 8, 3)) * 0.42;
      const yellowLine = (sstep(0.025, 0.032, v) - sstep(0.072, 0.079, v)) * paintWear;
      const whiteLine = (sstep(0.088, 0.094, v) - sstep(0.106, 0.112, v)) * paintWear * 0.75;
      const g = 0.36 + (m - 0.5) * 0.12 + (fine - 0.5) * 0.04 + (trowel - 0.5) * 0.04 - joint * 0.12 - tire * 0.06;
      const oilDark = 1 - oil * 0.4;
      let r = g * 0.96 * oilDark;
      let gr = g * 0.98 * oilDark;
      let b = g * 1.02 * oilDark * (1 + oil * 0.08);
      r = lerp(r, 0.68, yellowLine);
      gr = lerp(gr, 0.5, yellowLine);
      b = lerp(b, 0.07, yellowLine);
      r = lerp(r, 0.74, whiteLine);
      gr = lerp(gr, 0.74, whiteLine);
      b = lerp(b, 0.71, whiteLine);
      setRGB(o, r, gr, b);
      const baseRough = 0.58 + (fine - 0.5) * 0.08 + (m - 0.5) * 0.06 - oil * 0.32 + tire * 0.08;
      o.rough = lerp(lerp(baseRough, 0.46, sat(yellowLine + whiteLine)), 0.9, joint);
      o.metal = 0;
      o.height = m * 0.45 + fine * 0.2 + trowel * 0.15 - joint * 0.7 + (yellowLine + whiteLine) * 0.05;
      o.alpha = 1;
    }
  }
};
function materialInfo(name) {
  const r = RECIPES[name];
  return { surface: r.surface, tileMeters: r.tile, weather: r.weather, grain: r.grain };
}
function hashName(name) {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}
var toSrgb8 = (c) => {
  const x = sat(c);
  const s = x <= 31308e-7 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
};
function generateMaterialPixels(name, size = 128, seed = 1337) {
  const r = RECIPES[name];
  if (!r) throw new Error(`wfe: unknown material '${name}'`);
  const noise2 = new TileNoise(seed ^ hashName(name) | 0);
  const n = size * size;
  const albedo = new Uint8Array(n * 4);
  const orm = new Uint8Array(n * 4);
  const normal = new Uint8Array(n * 4);
  const height = new Float32Array(n);
  const o = { r: 0, g: 0, b: 0, rough: 1, metal: 0, height: 0, alpha: 1 };
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      r.pixel(u, v, noise2, o);
      const i = y * size + x;
      const k = i * 4;
      albedo[k] = toSrgb8(o.r);
      albedo[k + 1] = toSrgb8(o.g);
      albedo[k + 2] = toSrgb8(o.b);
      albedo[k + 3] = Math.round(sat(o.alpha) * 255);
      orm[k] = 255;
      orm[k + 1] = Math.round(sat(o.rough) * 255);
      orm[k + 2] = Math.round(sat(o.metal) * 255);
      orm[k + 3] = 255;
      height[i] = o.height;
    }
  }
  const strength = r.bump * (size / 128);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size * size;
    const y0 = y * size;
    const yp = (y + 1) % size * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const tl = height[ym + xm];
      const t = height[ym + x];
      const tr = height[ym + xp];
      const l = height[y0 + xm];
      const rr = height[y0 + xp];
      const bl = height[yp + xm];
      const b = height[yp + x];
      const br = height[yp + xp];
      const dx = (tr + 2 * rr + br - tl - 2 * l - bl) * strength;
      const dy = (bl + 2 * b + br - tl - 2 * t - tr) * strength;
      const nx = -dx;
      const ny = dy;
      const inv = 1 / Math.hypot(nx, ny, 1);
      const k = (y0 + x) * 4;
      normal[k] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      normal[k + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      normal[k + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      normal[k + 3] = 255;
    }
  }
  return { size, albedo, orm, normal };
}
function makeTexture(data, size, srgb, repeat) {
  let tex;
  const doc = globalThis.document;
  let canvas = null;
  if (doc && typeof doc.createElement === "function") {
    try {
      canvas = doc.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) canvas = null;
      else {
        const img = ctx.createImageData(size, size);
        img.data.set(data);
        ctx.putImageData(img, 0, 0);
      }
    } catch {
      canvas = null;
    }
  }
  if (canvas) {
    tex = new THREE.CanvasTexture(canvas);
    tex.flipY = false;
  } else {
    tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}
function createWeatheringUniforms(s = {}) {
  return {
    floorLevel: uniform(s.floorLevel ?? 0),
    height: uniform(s.height ?? 0.45),
    strength: uniform(s.strength ?? 1),
    grain: uniform(s.grain ?? 1)
  };
}
function applyWfeSignature(material, u, weather = 1, grain = 1) {
  const pw = positionWorld;
  const g1 = mx_noise_float(pw.mul(37));
  const g2 = mx_noise_float(pw.mul(113).add(vec3(17.1, 3.7, 9.2)));
  const micro = g1.mul(0.65).add(g2.mul(0.35)).mul(u.grain).mul(grain);
  const above = pw.y.sub(u.floorLevel);
  const band = smoothstep(u.height, float(0), above);
  const patch = mx_noise_float(pw.mul(vec3(1.6, 0.9, 1.6)).add(vec3(3.1, 0, 7.7)));
  const wick = smoothstep(float(-0.45), float(0.55), patch.add(band.mul(0.9)).sub(0.25));
  const damp = clamp(band.mul(wick).mul(u.strength).mul(weather), 0, 1);
  const up = smoothstep(float(0.6), float(0.95), normalWorld.y);
  const pool = smoothstep(float(0.25), float(0.6), mx_noise_float(pw.mul(vec3(0.7, 0, 0.7))));
  const floorWet = up.mul(pool).mul(band).mul(u.strength).mul(weather).mul(0.6);
  const dusty = smoothstep(float(0.2), float(0.6), mx_noise_float(pw.mul(2.3)));
  const tint = mix(vec3(1, 1, 1), vec3(0.6, 0.58, 0.54), damp);
  const grainTint = float(1).add(micro.mul(0.06));
  material.colorNode = materialColor.rgb.mul(tint).mul(grainTint).mul(float(1).sub(floorWet.mul(0.25)));
  const roughDamp = damp.mul(mix(float(-0.28), float(0.12), dusty));
  material.roughnessNode = clamp(
    materialRoughness.add(micro.mul(0.05)).add(roughDamp).sub(floorWet.mul(0.5)),
    0.03,
    1
  );
  material.userData.wfeSignature = true;
  return material;
}
function createMaterialLibrary(seed = 1337, o = {}) {
  const headless = typeof globalThis.document === "undefined";
  const size = o.size ?? (headless ? 64 : 256);
  const weathering = createWeatheringUniforms(o.weathering);
  const texSets = /* @__PURE__ */ new Map();
  const created = [];
  const texturesFor = (name) => {
    let t = texSets.get(name);
    if (t) return t;
    const px = generateMaterialPixels(name, size, seed);
    const rep = 1 / RECIPES[name].tile;
    t = {
      map: makeTexture(px.albedo, size, true, rep),
      orm: makeTexture(px.orm, size, false, rep),
      normal: makeTexture(px.normal, size, false, rep)
    };
    t.map.name = `${name}_albedo`;
    t.orm.name = `${name}_orm`;
    t.normal.name = `${name}_normal`;
    texSets.set(name, t);
    return t;
  };
  const build = (name) => {
    const r = RECIPES[name];
    const t = texturesFor(name);
    const m = new THREE.MeshStandardNodeMaterial({
      map: t.map,
      roughnessMap: t.orm,
      metalnessMap: t.orm,
      normalMap: t.normal,
      roughness: r.roughness,
      metalness: r.metalness
    });
    m.name = `wfe_${name}`;
    if (r.transparent) {
      m.transparent = true;
      m.depthWrite = false;
      m.side = THREE.DoubleSide;
    }
    if (r.emissive !== void 0) {
      m.emissive = new THREE.Color(r.emissive);
      m.emissiveIntensity = r.emissiveIntensity ?? 1;
    }
    m.userData.surface = r.surface;
    m.userData.wfeMaterial = name;
    applyWfeSignature(m, weathering, r.weather, r.grain);
    created.push(m);
    return m;
  };
  const materials = {};
  for (const name of MATERIAL_NAMES) materials[name] = build(name);
  const has = (name) => Object.prototype.hasOwnProperty.call(RECIPES, name);
  return {
    seed,
    names: MATERIAL_NAMES,
    materials,
    weathering,
    get(name) {
      if (!has(name)) throw new Error(`wfe: unknown library material '${name}' (have: ${MATERIAL_NAMES.join(", ")})`);
      return materials[name];
    },
    has,
    instance(name, ov = {}) {
      if (!has(name)) throw new Error(`wfe: unknown library material '${name}'`);
      const m = build(name);
      if (ov.color !== void 0) m.color.set(ov.color);
      if (ov.emissiveIntensity !== void 0) m.emissiveIntensity = ov.emissiveIntensity;
      return m;
    },
    surfaceOf(m) {
      if (typeof m === "string") return has(m) ? RECIPES[m].surface : "concrete";
      return m.userData?.surface ?? "concrete";
    },
    dispose() {
      for (const m of created) m.dispose();
      created.length = 0;
      for (const t of texSets.values()) {
        t.map.dispose();
        t.orm.dispose();
        t.normal.dispose();
      }
      texSets.clear();
    }
  };
}

// src/library/sfx.ts
var fs = (duration, gain = 0.8) => ({ duration, loop: false, variants: 3, bus: "sfx", gain, pitchJitter: 0.04 });
var ui = (duration, variants = 1, gain = 0.7) => ({ duration, loop: false, variants, bus: "sfx", gain, pitchJitter: 0.015 });
var SFX_INFO = {
  footstep_concrete: fs(0.32),
  footstep_metal: fs(0.45),
  footstep_wood: fs(0.36),
  footstep_tile: fs(0.3),
  footstep_gravel: fs(0.38),
  footstep_water: fs(0.5),
  land_thud: { duration: 0.7, loop: false, variants: 2, bus: "sfx", gain: 0.9, pitchJitter: 0.03 },
  ui_interact: ui(0.14),
  ui_locked: ui(0.42),
  ui_pickup: ui(0.9),
  ui_flashlight: ui(0.12, 2),
  ui_switch: ui(0.24, 2),
  ui_keypad: ui(0.16, 10, 0.55),
  door_metal_open: { duration: 1.5, loop: false, variants: 1, bus: "sfx", gain: 0.85, pitchJitter: 0.03 },
  door_metal_slam: { duration: 1.8, loop: false, variants: 1, bus: "sfx", gain: 1, pitchJitter: 0.03 },
  door_wood_creak: { duration: 1.6, loop: false, variants: 2, bus: "sfx", gain: 0.8, pitchJitter: 0.05 },
  transformer_hum: { duration: 2, loop: true, variants: 1, bus: "ambience", gain: 0.35, pitchJitter: 0 },
  spark_arc: { duration: 0.8, loop: false, variants: 3, bus: "sfx", gain: 0.8, pitchJitter: 0.06 },
  room_tone: { duration: 4, loop: true, variants: 1, bus: "ambience", gain: 0.3, pitchJitter: 0 },
  distant_groan: { duration: 3.2, loop: false, variants: 2, bus: "ambience", gain: 0.7, pitchJitter: 0.05 },
  pa_chime: { duration: 1.8, loop: false, variants: 1, bus: "sfx", gain: 0.75, pitchJitter: 5e-3 },
  mall_muzak: { duration: 8, loop: true, variants: 1, bus: "ambience", gain: 0.28, pitchJitter: 0 },
  escalator_hum: { duration: 2, loop: true, variants: 1, bus: "ambience", gain: 0.42, pitchJitter: 0 },
  hvac_drone: { duration: 2, loop: true, variants: 1, bus: "ambience", gain: 0.38, pitchJitter: 0 },
  shutter_slam: { duration: 0.85, loop: false, variants: 2, bus: "sfx", gain: 0.95, pitchJitter: 0.04 },
  ride_melody: { duration: 4, loop: true, variants: 1, bus: "ambience", gain: 0.35, pitchJitter: 0 }
};
var SFX_PRESETS = Object.keys(SFX_INFO);
var FOOTSTEP_SURFACES = ["concrete", "metal", "wood", "tile", "gravel", "water"];
function footstepPresetFor(surface) {
  switch (surface) {
    case "metal":
    case "grate":
      return "footstep_metal";
    case "wood":
    case "cardboard":
    case "carpet":
      return "footstep_wood";
    case "tile":
    case "glass":
    case "ceramic":
      return "footstep_tile";
    case "gravel":
    case "dirt":
    case "rubble":
      return "footstep_gravel";
    case "water":
    case "asphalt":
    case "wet":
      return "footstep_water";
    default:
      return "footstep_concrete";
  }
}
function mulberry(seed) {
  let s = seed | 0;
  return () => {
    s = s + 1831565813 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h | 0;
}
var Svf = class {
  constructor(sr, fc, q = 0.707) {
    this.sr = sr;
    this.set(fc, q);
  }
  sr;
  g = 0;
  k = 1;
  a1 = 0;
  a2 = 0;
  a3 = 0;
  ic1 = 0;
  ic2 = 0;
  lp = 0;
  bp = 0;
  hp = 0;
  set(fc, q = 0.707) {
    const f = Math.min(fc, this.sr * 0.45);
    this.g = Math.tan(Math.PI * f / this.sr);
    this.k = 1 / Math.max(0.05, q);
    this.a1 = 1 / (1 + this.g * (this.g + this.k));
    this.a2 = this.g * this.a1;
    this.a3 = this.g * this.a2;
  }
  run(x) {
    const v3 = x - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.lp = v2;
    this.bp = v1;
    this.hp = x - this.k * v1 - v2;
  }
};
var TAU = Math.PI * 2;
function mode(c, t0, freq, decay, amp, attack = 8e-4, glide = 0) {
  const { sr, out } = c;
  const start = Math.floor(t0 * sr);
  const len = Math.min(out.length - start, Math.ceil(decay * sr));
  const k = Math.log(1e3) / (decay * sr);
  const att = Math.max(1, attack * sr);
  let ph = c.rnd() * TAU;
  for (let i = 0; i < len; i++) {
    const f = freq * c.pitch * (1 + glide * (i / len));
    ph += TAU * f / sr;
    const env = Math.exp(-k * i) * Math.min(1, i / att);
    out[start + i] += Math.sin(ph) * env * amp;
  }
}
function noise(c, t0, dur, amp, fc, q = 0.7, kind = "bp", attack = 1e-3, decay = dur) {
  const { sr, out } = c;
  const start = Math.floor(t0 * sr);
  const len = Math.min(out.length - start, Math.ceil(dur * sr));
  if (len <= 0) return;
  const f = new Svf(sr, fc * c.pitch, q);
  const k = Math.log(1e3) / (decay * sr);
  const att = Math.max(1, attack * sr);
  for (let i = 0; i < len; i++) {
    f.run(c.rnd() * 2 - 1);
    const env = Math.exp(-k * i) * Math.min(1, i / att);
    out[start + i] += f[kind] * env * amp;
  }
}
function weight(c, t0, freq, amp, decay = 0.09) {
  const { sr, out } = c;
  const start = Math.floor(t0 * sr);
  const len = Math.min(out.length - start, Math.ceil(decay * 1.5 * sr));
  const k = Math.log(1e3) / (decay * sr);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const f = freq * c.pitch * (0.62 + 0.38 * Math.exp(-i / (0.02 * sr)));
    ph += TAU * f / sr;
    const env = Math.exp(-k * i) * Math.min(1, i / (2e-3 * sr));
    out[start + i] += Math.sin(ph) * env * amp;
  }
  noise(c, t0, decay, amp * 0.5, 180, 0.6, "lp", 1e-3, decay * 0.7);
}
function click(c, t0, f1, f2, amp, decay = 0.012) {
  noise(c, t0, 4e-3, amp * 0.9, f1 * 1.6, 0.8, "hp", 1e-4, 15e-4);
  mode(c, t0, f1, decay, amp * 0.6, 2e-4);
  mode(c, t0, f2, decay * 0.7, amp * 0.4, 2e-4);
}
function onePoleLowpass(buf, fc, sr) {
  const a = Math.exp(-TAU * fc / sr);
  let y = 0;
  for (let i = 0; i < buf.length; i++) {
    y = buf[i] * (1 - a) + y * a;
    buf[i] = y;
  }
}
function dcBlock(buf) {
  let x1 = 0;
  let y1 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    const y = x - x1 + 0.995 * y1;
    x1 = x;
    y1 = y;
    buf[i] = y;
  }
}
function fadeEdges(buf, sr, inS = 15e-4, outS = 0.02) {
  const ni = Math.min(buf.length, Math.ceil(inS * sr));
  const no = Math.min(buf.length, Math.ceil(outS * sr));
  for (let i = 0; i < ni; i++) buf[i] *= i / ni;
  for (let i = 0; i < no; i++) buf[buf.length - 1 - i] *= i / no;
}
function normalize(buf, peak) {
  let m = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    if (!Number.isFinite(v)) buf[i] = 0;
    else if (Math.abs(v) > m) m = Math.abs(v);
  }
  if (m < 1e-9) return;
  const k = peak / m;
  for (let i = 0; i < buf.length; i++) buf[i] *= k;
}
function drive(buf, amount) {
  const k = 1 / Math.tanh(amount);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(buf[i] * amount) * k;
}
function seamless(buf, n) {
  const x = buf.length - n;
  const out = buf.slice(0, n);
  for (let i = 0; i < x; i++) {
    const a = i / x;
    out[i] = buf[i] * Math.sin(a * Math.PI * 0.5) + buf[n + i] * Math.cos(a * Math.PI * 0.5);
  }
  return out;
}
function footstepBase(c, heelHz, heelAmp) {
  const toe = 0.045 + c.rnd() * 0.025;
  weight(c, 2e-3, heelHz, heelAmp, 0.08);
  weight(c, toe, heelHz * 1.3, heelAmp * 0.35, 0.05);
  return toe;
}
var SYNTHS = {
  footstep_concrete(c) {
    const toe = footstepBase(c, 82, 0.9);
    noise(c, 1e-3, 0.03, 0.7, 2400, 1.2, "bp", 5e-4, 0.018);
    noise(c, toe, 0.025, 0.35, 3200, 1.1, "bp", 5e-4, 0.015);
    noise(c, toe + 0.01, 0.12, 0.16, 5200, 0.7, "hp", 0.01, 0.09);
  },
  footstep_metal(c) {
    const toe = footstepBase(c, 74, 0.75);
    noise(c, 1e-3, 0.02, 0.6, 3e3, 1, "bp", 3e-4, 0.012);
    const base = 410 + c.rnd() * 60;
    const ratios = [1, 2.71, 5.2, 8.33];
    for (let i = 0; i < ratios.length; i++) mode(c, 2e-3, base * ratios[i], 0.32 - i * 0.05, 0.28 / (i + 1));
    mode(c, toe, base * 1.37, 0.18, 0.12);
    noise(c, toe, 0.02, 0.25, 4200, 1.3, "bp", 3e-4, 0.012);
  },
  footstep_wood(c) {
    const toe = footstepBase(c, 105, 1);
    mode(c, 2e-3, 185 + c.rnd() * 20, 0.09, 0.35);
    mode(c, 2e-3, 340 + c.rnd() * 30, 0.06, 0.22);
    mode(c, 2e-3, 610, 0.04, 0.12);
    noise(c, 1e-3, 0.03, 0.4, 1500, 1, "bp", 5e-4, 0.02);
    noise(c, toe, 0.02, 0.2, 2200, 1, "bp", 5e-4, 0.015);
    if (c.rnd() > 0.4) mode(c, toe + 0.03, 720 + c.rnd() * 200, 0.12, 0.04, 0.03, -0.08);
  },
  footstep_tile(c) {
    const toe = footstepBase(c, 90, 0.75);
    noise(c, 1e-3, 0.012, 0.8, 4200, 1.6, "bp", 2e-4, 6e-3);
    mode(c, 1e-3, 2600 + c.rnd() * 300, 0.05, 0.16);
    mode(c, 1e-3, 4100, 0.03, 0.08);
    noise(c, toe, 0.01, 0.45, 5200, 1.6, "bp", 2e-4, 5e-3);
  },
  footstep_gravel(c) {
    footstepBase(c, 78, 0.7);
    const grains = 55 + Math.floor(c.rnd() * 25);
    for (let i = 0; i < grains; i++) {
      const t = 3e-3 + Math.pow(c.rnd(), 1.6) * 0.22;
      noise(c, t, 6e-3, 0.12 + c.rnd() * 0.18, 2200 + c.rnd() * 4200, 2.5, "bp", 2e-4, 3e-3);
    }
    noise(c, 2e-3, 0.2, 0.18, 1800, 0.6, "bp", 0.01, 0.12);
  },
  footstep_water(c) {
    footstepBase(c, 70, 0.6);
    noise(c, 4e-3, 0.14, 0.7, 1100, 0.9, "bp", 4e-3, 0.08);
    noise(c, 0.02, 0.25, 0.25, 3600, 0.7, "hp", 0.01, 0.14);
    const n = 4 + Math.floor(c.rnd() * 4);
    for (let i = 0; i < n; i++) {
      mode(c, 0.03 + c.rnd() * 0.16, 520 + c.rnd() * 900, 0.04 + c.rnd() * 0.04, 0.12 + c.rnd() * 0.1, 2e-3, 0.6);
    }
  },
  land_thud(c) {
    weight(c, 0, 58, 1, 0.22);
    weight(c, 0.035, 92, 0.5, 0.12);
    noise(c, 0, 0.08, 0.6, 900, 0.7, "bp", 1e-3, 0.05);
    noise(c, 0.02, 0.3, 0.18, 4200, 0.6, "hp", 0.02, 0.2);
    for (let i = 0; i < 4; i++) click(c, 0.05 + c.rnd() * 0.15, 2400 + c.rnd() * 1800, 4800, 0.06);
  },
  ui_interact(c) {
    click(c, 2e-3, 3100, 5600, 0.55, 0.014);
    click(c, 0.011, 2700, 6300, 0.85, 0.018);
    mode(c, 0.011, 182, 0.05, 0.45);
    mode(c, 0.011, 410, 0.03, 0.2);
    const { sr, out } = c;
    const s = Math.floor(4e-3 * sr);
    const e = Math.min(out.length, Math.floor(0.06 * sr));
    for (let i = s; i < e; i++) {
      const t = i / sr;
      const env = Math.exp(-(t - 4e-3) * 60);
      out[i] += (Math.sin(TAU * 100 * t) + 0.3 * Math.sin(TAU * 300 * t)) * 0.03 * env;
    }
  },
  ui_locked(c) {
    weight(c, 4e-3, 96, 0.9, 0.09);
    mode(c, 4e-3, 240, 0.06, 0.25);
    noise(c, 4e-3, 0.03, 0.35, 900, 0.8, "bp", 8e-4, 0.02);
    weight(c, 0.13, 84, 0.65, 0.08);
    mode(c, 0.13, 215, 0.05, 0.18);
    noise(c, 0.13, 0.025, 0.25, 800, 0.8, "bp", 8e-4, 0.018);
    click(c, 0.03, 1800, 3500, 0.08, 0.01);
    click(c, 0.155, 1700, 3300, 0.05, 0.01);
  },
  ui_pickup(c) {
    for (let i = 0; i < 9; i++) noise(c, 5e-3 + i * 0.012 + c.rnd() * 6e-3, 0.02, 0.18, 2600 + c.rnd() * 2500, 1.2, "bp", 2e-3, 0.012);
    const t = 0.11;
    const n1 = 587.33;
    const n2 = 880;
    mode(c, t, n1, 0.7, 0.32, 6e-3);
    mode(c, t, n1 * 1.003, 0.7, 0.12, 6e-3);
    mode(c, t, n1 * 2, 0.35, 0.06, 6e-3);
    mode(c, t + 0.07, n2, 0.75, 0.3, 6e-3);
    mode(c, t + 0.07, n2 * 0.998, 0.75, 0.1, 6e-3);
    mode(c, t + 0.07, n2 * 2.01, 0.3, 0.05, 6e-3);
    weight(c, t, 140, 0.18, 0.06);
  },
  ui_flashlight(c, v) {
    const lo = v === 1 ? 0.92 : 1;
    click(c, 2e-3, 1900 * lo, 3800 * lo, 0.18, 8e-3);
    click(c, 0.024, 4200 * lo, 7100 * lo, 0.9, 0.012);
    mode(c, 0.024, 930 * lo, 0.035, 0.32);
    mode(c, 0.024, 1650 * lo, 0.025, 0.18);
  },
  ui_switch(c, v) {
    const lo = v === 1 ? 0.9 : 1;
    weight(c, 2e-3, 125 * lo, 0.6, 0.06);
    click(c, 3e-3, 1300 * lo, 2900 * lo, 0.9, 0.02);
    mode(c, 3e-3, 610 * lo, 0.07, 0.35);
    mode(c, 3e-3, 2210 * lo, 0.12, 0.05);
    noise(c, 3e-3, 0.03, 0.35, 1800 * lo, 0.9, "bp", 4e-4, 0.02);
  },
  ui_keypad(c, v) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];
    const f = scale[(v % scale.length + scale.length) % scale.length] / c.pitch;
    click(c, 1e-3, 3800, 6900, 0.35, 6e-3);
    const { sr, out } = c;
    const s = Math.floor(4e-3 * sr);
    const len = Math.min(out.length - s, Math.floor(0.12 * sr));
    let ph = 0;
    for (let i = 0; i < len; i++) {
      ph += TAU * f * c.pitch / sr;
      const sq = Math.sin(ph) + Math.sin(3 * ph) / 5 + Math.sin(5 * ph) / 14;
      const env = Math.min(1, i / (3e-3 * sr)) * Math.exp(-i / (0.045 * sr));
      out[s + i] += sq * env * 0.35;
    }
  },
  door_metal_open(c) {
    click(c, 5e-3, 1500, 3400, 0.8, 0.03);
    weight(c, 5e-3, 110, 0.5, 0.07);
    mode(c, 5e-3, 640, 0.2, 0.12);
    const { sr, out } = c;
    const s = Math.floor(0.25 * sr);
    const e = Math.min(out.length, Math.floor(1.35 * sr));
    let ph = 0;
    let wander = 0;
    const fr = new Svf(sr, 900, 3);
    for (let i = s; i < e; i++) {
      const t = (i - s) / (e - s);
      wander += (c.rnd() - 0.5) * 0.02;
      wander *= 0.999;
      const f = (760 + 260 * Math.sin(t * 3.1) + wander * 400) * c.pitch;
      ph += TAU * f / sr;
      const chatter = 0.6 + 0.4 * Math.sin(TAU * 38 * (i / sr) + Math.sin(t * 11) * 2);
      const env = Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 1.5;
      fr.run(Math.sin(ph) + Math.sin(2 * ph + 0.3) * 0.35 + (c.rnd() - 0.5) * 0.15);
      out[i] += fr.bp * chatter * env * 0.22;
    }
    noise(c, 0.2, 1.2, 0.35, 120, 0.6, "lp", 0.3, 1.2);
  },
  door_metal_slam(c) {
    weight(c, 0, 52, 1, 0.35);
    noise(c, 0, 0.06, 0.8, 1400, 0.6, "bp", 3e-4, 0.04);
    const plate = [176, 262, 431, 693, 1207, 1893, 2770];
    for (let i = 0; i < plate.length; i++) mode(c, 1e-3, plate[i] * (1 + (c.rnd() - 0.5) * 0.01), 1.5 - i * 0.16, 0.22 / Math.sqrt(i + 1));
    click(c, 0.045, 1900, 4100, 0.55, 0.05);
    mode(c, 0.045, 960, 0.25, 0.12);
    noise(c, 0.02, 1.3, 0.08, 300, 0.7, "lp", 0.05, 1.1);
  },
  door_wood_creak(c, v) {
    const { sr, out } = c;
    const b1 = new Svf(sr, 420 * c.pitch * (v ? 1.15 : 1), 7);
    const b2 = new Svf(sr, 980 * c.pitch * (v ? 1.1 : 1), 9);
    const start = Math.floor(0.05 * sr);
    const end = Math.min(out.length, Math.floor(1.45 * sr));
    let acc = 0;
    for (let i = start; i < end; i++) {
      const t = (i - start) / (end - start);
      const rate = 28 + 70 * Math.sin(t * Math.PI * (v ? 1.3 : 1)) ** 2 + Math.sin(t * 23) * 6;
      acc += rate / sr;
      let x = 0;
      if (acc >= 1) {
        acc -= 1;
        x = 0.6 + c.rnd() * 0.4;
      }
      b1.run(x);
      b2.run(x);
      const env = Math.sin(Math.PI * t) ** 0.7;
      out[i] += (b1.bp * 0.7 + b2.bp * 0.45) * env;
    }
    weight(c, 0.01, 120, 0.25, 0.06);
  },
  transformer_hum(c) {
    const { sr, out } = c;
    const n = Math.round(2 * sr);
    const partials = [
      [50, 0.18],
      [100, 1],
      [150, 0.22],
      [200, 0.42],
      [300, 0.16],
      [400, 0.1],
      [600, 0.05]
    ];
    for (let i = 0; i < out.length; i++) {
      const t = i % n / sr;
      const beat = 0.85 + 0.15 * Math.sin(TAU * 0.5 * t);
      let s = 0;
      for (let k = 0; k < partials.length; k++) s += Math.sin(TAU * partials[k][0] * t + k * 0.7) * partials[k][1];
      out[i] = s * beat * 0.4;
    }
    drive(out, 1.6);
    const bed = new Float32Array(out.length);
    const tmp = { ...c, out: bed };
    noise(tmp, 0, bed.length / sr, 0.25, 700, 0.6, "bp", 1e-4, 1e3);
    for (let i = 0; i < out.length; i++) out[i] += bed[i] * 0.2;
  },
  spark_arc(c) {
    const { sr, out } = c;
    const dur = 0.6 + c.rnd() * 0.12;
    const end = Math.min(out.length, Math.floor(dur * sr));
    let next = 0;
    for (let i = 0; i < end; i++) {
      if (i >= next) {
        const amp = 0.3 + c.rnd() * 0.7;
        noise(c, i / sr, 4e-3, amp * 0.6, 3e3 + c.rnd() * 5e3, 1.5, "hp", 5e-5, 15e-4);
        next = i + Math.floor((2e-3 + Math.pow(c.rnd(), 2) * 0.03) * sr);
      }
      const t = i / sr;
      const burst = Math.max(0, Math.sin(TAU * 7.3 * t + Math.sin(t * 31)));
      const buzz = Math.sign(Math.sin(TAU * 100 * t)) * 0.5 + Math.sin(TAU * 200 * t) * 0.3;
      out[i] += buzz * burst * 0.12 * Math.exp(-t * 2.5);
    }
    noise(c, 0, dur, 0.15, 6e3, 0.6, "hp", 1e-3, dur);
  },
  room_tone(c) {
    const { sr, out } = c;
    let brown = 0;
    const air = new Svf(sr, 520, 0.5);
    const duct = new Svf(sr, 260, 2);
    for (let i = 0; i < out.length; i++) {
      const w = c.rnd() * 2 - 1;
      brown = brown * 0.995 + w * 0.05;
      air.run(w);
      duct.run(w);
      const t = i / sr;
      const hum = Math.sin(TAU * 50 * t) * 0.012 + Math.sin(TAU * 100 * t) * 0.02;
      out[i] = brown * 0.6 + air.lp * 0.25 + duct.bp * 0.12 * (0.8 + 0.2 * Math.sin(TAU * 0.25 * t)) + hum;
    }
    dcBlock(out);
  },
  distant_groan(c, v) {
    const { sr, out } = c;
    const end = Math.min(out.length, Math.floor(2.9 * sr));
    const f0 = (v ? 61 : 72) * c.pitch;
    let ph = 0;
    const res = new Svf(sr, 320, 6);
    for (let i = 0; i < end; i++) {
      const t = i / end;
      const f = f0 * (1 - 0.28 * t) * (1 + 0.012 * Math.sin(TAU * 4.3 * (i / sr)));
      ph += TAU * f / sr;
      const env = Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 1.4;
      res.set(260 + 160 * Math.sin(t * 5.1), 6);
      res.run(c.rnd() * 2 - 1);
      out[i] += (Math.sin(ph) + Math.sin(ph * 2.03) * 0.45 + Math.sin(ph * 3.11) * 0.2) * env * 0.4 + res.bp * env * 0.6;
    }
    const taps = [0.031, 0.047, 0.073];
    for (const tap of taps) {
      const d = Math.floor(tap * sr);
      for (let i = out.length - 1; i >= d; i--) out[i] += out[i - d] * 0.35;
    }
    onePoleLowpass(out, 1400, sr);
  },
  pa_chime(c) {
    const { sr, out } = c;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const starts = [0.02, 0.34, 0.66, 0.98];
    const decays = [0.64, 0.64, 0.68, 0.82];
    for (let k = 0; k < notes.length; k++) {
      const f = notes[k];
      const t0 = starts[k];
      const dec = decays[k];
      mode(c, t0, f, dec, 0.46, 4e-3);
      mode(c, t0, f * 1.0022, dec * 0.95, 0.14, 5e-3);
      mode(c, t0, f * 2, dec * 0.48, 0.13, 3e-3);
      mode(c, t0, f * 3.98, 0.13, 0.045, 1e-3);
      noise(c, t0, 0.012, 0.07, 2200, 1.5, "bp", 5e-4, 6e-3);
    }
    const taps = [
      [0.043, 0.18],
      [0.081, 0.12],
      [0.127, 0.08]
    ];
    for (const [tap, gain] of taps) {
      const d = Math.floor(tap * sr);
      for (let i = out.length - 1; i >= d; i--) out[i] += out[i - d] * gain;
    }
    onePoleLowpass(out, 4600, sr);
  },
  mall_muzak(c) {
    const { sr, out } = c;
    const chords = [
      [130.81, 261.63, 329.63, 392, 493.88],
      // Cmaj7
      [110, 220, 261.63, 329.63, 392],
      // Am7
      [146.83, 293.66, 349.23, 440, 523.25],
      // Dm7
      [98, 196, 246.94, 293.66, 349.23]
      // G7
    ];
    const melody = [
      [0.02, 659.25],
      [1.02, 783.99],
      [1.52, 659.25],
      [2.02, 523.25],
      [3.02, 659.25],
      [4.02, 698.46],
      [5.02, 880],
      [5.52, 698.46],
      [6.02, 783.99],
      [7.02, 587.33]
    ];
    const epTone = (t0, freq, dur, amp, tine = 0.08) => {
      const start = Math.floor(t0 * sr);
      const len = Math.min(out.length - start, Math.ceil(dur * sr));
      if (len <= 0) return;
      const att = Math.max(1, 0.022 * sr);
      const k1 = Math.log(200) / (dur * sr);
      const k2 = Math.log(1e3) / (Math.min(0.28, dur * 0.4) * sr);
      for (let i = 0; i < len; i++) {
        const lt = i / sr;
        const env = Math.min(1, i / att) * Math.exp(-k1 * i);
        const tineEnv = Math.min(1, i / (4e-3 * sr)) * Math.exp(-k2 * i);
        const trem = 0.92 + 0.08 * Math.sin(TAU * 2 * lt);
        const w = Math.sin(TAU * freq * lt) + 0.22 * Math.sin(TAU * freq * 2 * lt) * Math.exp(-k1 * 1.4 * i) + tine * Math.sin(TAU * freq * 3 * lt) * tineEnv;
        out[start + i] += w * env * trem * amp;
      }
    };
    for (let bar = 0; bar < 5; bar++) {
      const chord = chords[bar % 4];
      const tBar = bar * 2;
      for (let v = 0; v < chord.length; v++) {
        const f = chord[v];
        const amp = v === 0 ? 0.16 : 0.11;
        epTone(tBar + 0.02, f, 1.95, amp, v === 0 ? 0.02 : 0.07);
        if (v > 0) epTone(tBar + 1.02, f, 0.98, amp * 0.55, 0.04);
      }
      const pStart = Math.floor(tBar * sr);
      const pLen = Math.min(out.length - pStart, Math.ceil(2.05 * sr));
      for (let i = 0; i < pLen; i++) {
        const lt = i / sr;
        const env = Math.sin(Math.PI * Math.min(1, lt / 2.05)) ** 1.15;
        const pad = Math.sin(TAU * chord[1] * lt) * 0.45 + Math.sin(TAU * chord[2] * lt) * 0.35 + Math.sin(TAU * chord[3] * lt) * 0.3 + Math.sin(TAU * chord[1] * 1.003 * lt) * 0.2;
        out[pStart + i] += pad * env * 0.075;
      }
    }
    for (const [mt, mf] of melody) epTone(mt, mf, 0.92, 0.12, 0.11);
    epTone(8.02, melody[0][1], 0.92, 0.12, 0.11);
    const air = new Svf(sr, 950, 0.8);
    for (let i = 0; i < out.length; i++) {
      air.run(c.rnd() * 2 - 1);
      out[i] += air.bp * 8e-3;
    }
    const d1 = Math.floor(0.055 * sr);
    for (let i = out.length - 1; i >= d1; i--) out[i] += out[i - d1] * 0.22;
    onePoleLowpass(out, 1550, sr);
    dcBlock(out);
  },
  escalator_hum(c) {
    const { sr, out } = c;
    const partials = [
      [42, 0.45],
      [50, 0.35],
      [84, 0.32],
      [100, 0.55],
      [126, 0.18],
      [150, 0.22],
      [200, 0.12],
      [252, 0.08]
    ];
    const track = new Svf(sr, 240, 1.1);
    const chain = new Svf(sr, 980, 1.4);
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      const wobble = 0.9 + 0.1 * Math.sin(TAU * 0.5 * t);
      let hum = 0;
      for (let k = 0; k < partials.length; k++) hum += Math.sin(TAU * partials[k][0] * t + k * 0.5) * partials[k][1];
      const w = c.rnd() * 2 - 1;
      track.run(w);
      chain.run(w);
      out[i] = hum * wobble * 0.24 + track.bp * 0.22 + chain.bp * 0.09;
    }
    for (let k = 0; k < 5; k++) {
      const tClick = 0.12 + k * 0.5;
      if (tClick * sr >= out.length) break;
      click(c, tClick, 1420, 3250, 0.26, 0.016);
      mode(c, tClick, 315, 0.07, 0.13, 5e-4);
      mode(c, tClick, 690, 0.05, 0.09, 5e-4);
      noise(c, tClick, 0.03, 0.14, 1850, 1.2, "bp", 4e-4, 0.02);
    }
    drive(out, 1.25);
    dcBlock(out);
  },
  hvac_drone(c) {
    const { sr, out } = c;
    let brown = 0;
    let p0 = 0;
    let p1 = 0;
    let p2 = 0;
    const rumble = new Svf(sr, 175, 0.7);
    const duct = new Svf(sr, 330, 1.35);
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      const w = c.rnd() * 2 - 1;
      brown = brown * 0.996 + w * 0.04;
      p0 = 0.997 * p0 + w * 0.029;
      p1 = 0.985 * p1 + w * 0.032;
      p2 = 0.95 * p2 + w * 0.048;
      const pink = p0 + p1 + p2 + w * 0.018;
      rumble.run(pink);
      duct.run(pink);
      const swell = 0.88 + 0.12 * Math.sin(TAU * 0.5 * t);
      const res = Math.sin(TAU * 60 * t) * 0.11 + Math.sin(TAU * 120 * t + 0.4) * 0.075 + Math.sin(TAU * 180 * t + 1.1) * 0.025;
      out[i] = (brown * 0.55 + rumble.lp * 0.55 + duct.bp * 0.22) * swell + res;
    }
    dcBlock(out);
  },
  shutter_slam(c) {
    let t = 6e-3;
    while (t < 0.335) {
      const p = t / 0.34;
      click(c, t, 1700 + c.rnd() * 480, 3800 + c.rnd() * 750, 0.2 + p * 0.34, 0.015);
      mode(c, t, 250 + c.rnd() * 95, 0.045, 0.09 + p * 0.13, 4e-4);
      t += 0.026 - p * 0.016 + c.rnd() * 3e-3;
    }
    noise(c, 2e-3, 0.35, 0.38, 1650, 1.1, "bp", 0.03, 0.32);
    noise(c, 0.02, 0.33, 0.22, 3300, 1.4, "bp", 0.05, 0.28);
    noise(c, 0, 0.36, 0.34, 160, 0.7, "lp", 0.04, 0.32);
    const slam = 0.34;
    weight(c, slam, 58, 1, 0.24);
    noise(c, slam, 0.065, 0.85, 1350, 0.65, "bp", 3e-4, 0.042);
    const sheet = [148, 236, 389, 615, 950, 1520, 2340];
    for (let i = 0; i < sheet.length; i++) {
      mode(c, slam + 1e-3, sheet[i] * (1 + (c.rnd() - 0.5) * 0.02), 0.42 - i * 0.04, 0.24 / Math.sqrt(i + 1));
    }
    const bounces = [0.405, 0.465, 0.535, 0.62, 0.7];
    for (let i = 0; i < bounces.length; i++) {
      const amp = 0.42 * Math.pow(0.62, i);
      click(c, bounces[i], 1950 + c.rnd() * 450, 4200 + c.rnd() * 600, amp, 0.022);
      mode(c, bounces[i], 480 + c.rnd() * 140, 0.09, amp * 0.26);
      noise(c, bounces[i], 0.035, amp * 0.35, 2400, 1.3, "bp", 5e-4, 0.022);
    }
  },
  ride_melody(c) {
    const { sr, out } = c;
    const notes = [
      659.25,
      783.99,
      1046.5,
      987.77,
      880,
      783.99,
      659.25,
      587.33,
      523.25,
      659.25,
      783.99,
      739.99,
      783.99,
      659.25,
      587.33,
      493.88
    ];
    const bass = [261.63, 220, 174.61, 196];
    const detune = [
      1.004,
      0.995,
      1.008,
      0.992,
      1.006,
      0.997,
      1.003,
      0.994,
      1.005,
      0.993,
      1.009,
      0.989,
      1.004,
      0.996,
      1.007,
      0.991
    ];
    const pluck = (t0, freq, dur, amp, isBass = false) => {
      const start = Math.floor(t0 * sr);
      const len = Math.min(out.length - start, Math.ceil(dur * sr));
      if (len <= 0) return;
      const att = Math.max(1, 3e-3 * sr);
      const k1 = Math.log(400) / (dur * sr);
      const k2 = Math.log(1e3) / (Math.min(0.08, dur * 0.35) * sr);
      let ph = 0;
      for (let i = 0; i < len; i++) {
        const gt = (start + i) / sr;
        const wow = 1 + 85e-4 * Math.sin(TAU * 0.5 * gt) + 4e-3 * Math.sin(TAU * 1.25 * gt);
        ph += TAU * freq * wow / sr;
        const env = Math.min(1, i / att) * Math.exp(-k1 * i);
        const pingEnv = Math.min(1, i / (1e-3 * sr)) * Math.exp(-k2 * i);
        const s = isBass ? Math.sin(ph) + 0.25 * Math.sin(3 * ph) * 0.6 : Math.sin(ph) + 0.24 * Math.sin(2 * ph) + 0.14 * Math.sin(3 * ph) + 0.22 * Math.sin(2.76 * ph) * pingEnv + 0.1 * Math.sin(5.4 * ph) * pingEnv;
        out[start + i] += s * env * amp;
      }
    };
    for (let step = 0; step <= 16; step++) {
      const idx = step % 16;
      const t0 = step * 0.25 + 0.03;
      if (t0 * sr >= out.length) break;
      pluck(t0, notes[idx] * detune[idx], 0.44, 0.34, false);
      if (idx % 4 === 0) pluck(t0, bass[idx / 4] * (1 + (detune[idx] - 1) * 0.7), 0.72, 0.16, true);
    }
    const hp = new Svf(sr, 420, 0.75);
    const peak = new Svf(sr, 2150, 2.2);
    const lp = new Svf(sr, 5e3, 0.75);
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      const whir = Math.sin(TAU * 100 * t) * 0.012 + (c.rnd() * 2 - 1) * 8e-3;
      hp.run(out[i] + whir);
      peak.run(hp.hp);
      lp.run(hp.hp * 0.72 + peak.bp * 0.55);
      out[i] = lp.lp;
    }
    dcBlock(out);
  }
};
function generateSfxSamples(preset, sampleRate = 48e3, variant = 0) {
  const info = SFX_INFO[preset];
  const synth = SYNTHS[preset];
  if (!info || !synth) throw new Error(`wfe: unknown sfx preset '${preset}'`);
  const sr = Math.max(8e3, Math.floor(sampleRate));
  const v = Math.max(0, Math.floor(variant)) % Math.max(1, info.variants);
  const rnd = mulberry(hashString(preset) ^ Math.imul(v + 1, 2654435761));
  const n = Math.max(1, Math.round(info.duration * sr));
  const xfade = info.loop ? Math.round(Math.min(0.25, info.duration * 0.2) * sr) : 0;
  const out = new Float32Array(n + xfade);
  const spread = preset === "ui_keypad" || info.loop ? 0 : (rnd() - 0.5) * 0.1;
  synth({ sr, out, rnd, pitch: 1 + spread }, v);
  let res = out;
  if (info.loop) {
    res = seamless(out, n);
  } else {
    dcBlock(res);
    fadeEdges(res, sr);
  }
  normalize(res, info.loop ? 0.6 : 0.92);
  return res;
}
function isEngine(x) {
  return !!x && typeof x.play === "function" && !!x.ctx;
}
var SoundLibrary = class {
  ctx;
  engine;
  sampleRate;
  buffers = /* @__PURE__ */ new Map();
  last = /* @__PURE__ */ new Map();
  rnd;
  simpleLoops = /* @__PURE__ */ new Map();
  out = null;
  constructor(target, o = {}) {
    if (isEngine(target)) {
      this.engine = target;
      this.ctx = target.ctx;
    } else {
      this.engine = null;
      this.ctx = target;
    }
    this.sampleRate = o.sampleRate ?? this.ctx.sampleRate;
    this.rnd = mulberry(o.seed ?? 1);
    if (o.preload) this.preload();
  }
  /** Synthesize and cache every preset variant (call during a loading screen). */
  preload(presets = SFX_PRESETS) {
    for (const p of presets) for (let v = 0; v < SFX_INFO[p].variants; v++) this.buffer(p, v);
  }
  /** Cached `AudioBuffer` for a preset variant. */
  buffer(preset, variant = 0) {
    const key = `${preset}#${variant}`;
    let b = this.buffers.get(key);
    if (b) return b;
    const data = generateSfxSamples(preset, this.sampleRate, variant);
    b = this.ctx.createBuffer(1, data.length, this.sampleRate);
    b.getChannelData(0).set(data);
    this.buffers.set(key, b);
    return b;
  }
  pickVariant(preset) {
    const n = SFX_INFO[preset].variants;
    if (n <= 1) return 0;
    const prev = this.last.get(preset) ?? -1;
    let v = Math.floor(this.rnd() * n);
    if (v === prev) v = (v + 1) % n;
    this.last.set(preset, v);
    return v;
  }
  /** One-shot. Returns the engine voice handle (or a minimal stop handle without an engine). */
  play(preset, o = {}) {
    const info = SFX_INFO[preset];
    if (!info) return null;
    const v = o.variant ?? this.pickVariant(preset);
    const buf = this.buffer(preset, v);
    const rate = (o.rate ?? 1) * (1 + (this.rnd() * 2 - 1) * info.pitchJitter);
    const gain = (o.gain ?? 1) * info.gain;
    if (this.engine) {
      const po = { bus: o.bus ?? info.bus, gain, rate, at: o.at, reverb: o.reverb, lowpass: o.lowpass, when: o.when };
      return this.engine.play(buf, po);
    }
    return this.playSimple(buf, gain, rate, false, o.when);
  }
  /** Footstep for an acoustic surface tag (`SceneBuilder.querySurface`, `material.userData.surface`). */
  footstep(surface, o = {}) {
    const w = o.weight ?? 1;
    return this.play(footstepPresetFor(surface), { ...o, gain: (o.gain ?? 1) * (0.55 + 0.45 * Math.min(1.5, w)), rate: (o.rate ?? 1) * (1.04 - 0.04 * w) });
  }
  /** Start (or update) a named seamless loop such as `transformer_hum` or `room_tone`. */
  loop(id, preset, o = {}) {
    const info = SFX_INFO[preset];
    if (!info) return null;
    const buf = this.buffer(preset, o.variant ?? 0);
    const gain = (o.gain ?? 1) * info.gain;
    if (this.engine) {
      return this.engine.loop(id, buf, { bus: o.bus ?? info.bus, gain, rate: o.rate, at: o.at, reverb: o.reverb, lowpass: o.lowpass, fadeIn: o.fadeIn ?? 0.8 });
    }
    const cur = this.simpleLoops.get(id);
    if (cur) {
      cur.gain.gain.value = gain;
      return { stop: (f) => this.stopLoop(id, f) };
    }
    this.playSimple(buf, gain, o.rate ?? 1, true, void 0, id);
    return { stop: (f) => this.stopLoop(id, f) };
  }
  stopLoop(id, fade = 0.5) {
    if (this.engine) {
      this.engine.stopLoop(id, fade);
      return;
    }
    const cur = this.simpleLoops.get(id);
    if (!cur) return;
    this.simpleLoops.delete(id);
    const t = this.ctx.currentTime;
    cur.gain.gain.setTargetAtTime(0, t, Math.max(0.01, fade / 3));
    cur.src.stop(t + fade + 0.05);
  }
  /** Drop cached buffers (they are rebuilt lazily). */
  clear() {
    this.buffers.clear();
  }
  playSimple(buf, gain, rate, loop, when, loopId) {
    const ctx = this.ctx;
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.connect(ctx.destination);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.out);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    src.start(when ?? ctx.currentTime);
    if (loopId) this.simpleLoops.set(loopId, { src, gain: g });
    return {
      stop: (fade = 0.05) => {
        const t = ctx.currentTime;
        g.gain.setTargetAtTime(0, t, Math.max(5e-3, fade / 3));
        src.stop(t + fade + 0.02);
      }
    };
  }
};

// src/library/prefabs.ts
import * as THREE2 from "three/webgpu";
var autoId = 0;
var nextId = (p) => `${p}_${++autoId}`;
var DEG = Math.PI / 180;
var SOLID = MASK_SOLID | MASK_SIGHT | MASK_PHYSICS;
function meterUVs(geo) {
  return applyWorldUVs(geo, 1);
}
function cylinderGeometry(rTop, rBottom, h, seg = 16, open = false) {
  const geo = new THREE2.CylinderGeometry(rTop, rBottom, h, seg, 1, open);
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv");
  const circ = Math.PI * (rTop + rBottom);
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(nor.getY(i)) > 0.7) uv.setXY(i, pos.getX(i), -pos.getZ(i));
    else uv.setXY(i, uv.getX(i) * circ, pos.getY(i) + h / 2);
  }
  uv.needsUpdate = true;
  return geo;
}
var Assembly = class {
  constructor(ctx, id, x, y, z, yaw) {
    this.ctx = ctx;
    this.id = id;
    this.yaw = yaw;
    this.group.name = id;
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    this.group.userData.prefab = id;
    ctx.parent.add(this.group);
  }
  ctx;
  id;
  yaw;
  group = new THREE2.Group();
  geometries = [];
  colliders = [];
  ownedMaterials = [];
  mat(name) {
    return this.ctx.materials.get(name);
  }
  own(m) {
    this.ownedMaterials.push(m);
    return m;
  }
  mesh(geo, mat, x, y, z, parent = this.group) {
    this.geometries.push(geo);
    const m = new THREE2.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = !!this.ctx.shadows;
    m.receiveShadow = !!this.ctx.shadows;
    m.userData.surface = mat.userData?.surface ?? "concrete";
    parent.add(m);
    return m;
  }
  /** Box centered at local (x, y, z). */
  box(w, h, d, mat, x, y, z, parent) {
    const m = typeof mat === "string" ? this.mat(mat) : mat;
    return this.mesh(meterUVs(new THREE2.BoxGeometry(w, h, d)), m, x, y, z, parent);
  }
  cyl(r, h, mat, x, y, z, seg = 16, parent) {
    const m = typeof mat === "string" ? this.mat(mat) : mat;
    return this.mesh(cylinderGeometry(r, r, h, seg), m, x, y, z, parent);
  }
  /** World position of a local point (yaw rotation about the group origin). */
  world(lx, ly, lz, out = { x: 0, y: 0, z: 0 }) {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    const p = this.group.position;
    out.x = p.x + lx * c + lz * s;
    out.y = p.y + ly;
    out.z = p.z - lx * s + lz * c;
    return out;
  }
  /** Register a collider for a local box (center lx, ly, lz). */
  collider(w, h, d, lx, ly, lz, tag, mask = SOLID) {
    const world = this.ctx.world;
    if (!world) return -1;
    const p = this.world(lx, ly, lz);
    const id = world.addBox({ x: p.x, y: p.y, z: p.z, w, h, d, yaw: this.yaw, mask, tag });
    this.colliders.push(id);
    return id;
  }
  dispose() {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.geometries.length = 0;
    const world = this.ctx.world;
    if (world) for (const c of this.colliders) world.setEnabled(c, false);
    this.ctx.interactions?.remove(this.id);
    this.ctx.bus?.unregister(this.id);
  }
};
function createDoor(ctx, spec) {
  const id = spec.id ?? nextId("door");
  const kind = spec.kind ?? "metal";
  const W = spec.width ?? 1;
  const H = spec.height ?? 2.1;
  const T = spec.thickness ?? (kind === "metal" ? 0.06 : 0.045);
  const yaw = spec.yaw ?? 0;
  const slide = spec.motion === "slide";
  const openAngle = (spec.openAngle ?? 100) * DEG;
  const a = new Assembly(ctx, id, spec.x, spec.y ?? 0, spec.z, yaw);
  const leafMat = kind === "metal" ? "brushed_metal" : "aged_wood";
  const frameMat = kind === "metal" ? "rusted_steel" : "aged_wood";
  const surface = ctx.materials.surfaceOf(leafMat);
  if (spec.frame !== false) {
    const fw = 0.08;
    const fd = Math.max(0.14, T * 2.4);
    a.box(fw, H + fw, fd, frameMat, -W / 2 - fw / 2, (H + fw) / 2, 0);
    a.box(fw, H + fw, fd, frameMat, W / 2 + fw / 2, (H + fw) / 2, 0);
    a.box(W, fw, fd, frameMat, 0, H + fw / 2, 0);
    a.collider(fw, H + fw, fd, -W / 2 - fw / 2, (H + fw) / 2, 0, ctx.materials.surfaceOf(frameMat));
    a.collider(fw, H + fw, fd, W / 2 + fw / 2, (H + fw) / 2, 0, ctx.materials.surfaceOf(frameMat));
  }
  const pivot = new THREE2.Group();
  pivot.position.set(-W / 2, 0, 0);
  a.group.add(pivot);
  const gap = 6e-3;
  const leaf = a.box(W - gap * 2, H - gap, T, leafMat, W / 2, (H - gap) / 2, 0, pivot);
  const hx = W - 0.09;
  a.box(0.13, 0.02, 0.02, "brushed_metal", hx - 0.04, 1, T / 2 + 0.03, pivot);
  a.box(0.13, 0.02, 0.02, "brushed_metal", hx - 0.04, 1, -T / 2 - 0.03, pivot);
  a.cyl(0.028, T + 0.03, "brushed_metal", hx, 1, 0, 12, pivot).rotation.x = Math.PI / 2;
  if (kind === "metal") {
    a.box(W - 0.08, 0.22, T + 4e-3, "hazard_stripe", W / 2, 0.13, 0, pivot);
    a.box(0.3, 0.42, T + 6e-3, "industrial_glass", W / 2, 1.55, 0, pivot);
  }
  const leafCollider = a.collider(W, H, Math.max(T, 0.08), 0, H / 2, 0, surface, SOLID | MASK_DOOR);
  const spring = { value: spec.startOpen ? 1 : 0, vel: 0, target: spec.startOpen ? 1 : 0 };
  let locked = !!spec.locked || !!spec.requiresItem;
  let wasFullyOpen = !!spec.startOpen;
  let wasFullyClosed = !spec.startOpen;
  let openTimer = 0;
  const bus = ctx.bus ?? null;
  const at = a.world(0, 1.1, 0);
  const sound = (name, gain = 1) => {
    ctx.sounds?.play(name, { at, gain });
  };
  const setCollider = (on) => {
    if (ctx.world && leafCollider >= 0) ctx.world.setEnabled(leafCollider, on);
  };
  if (spec.startOpen) setCollider(false);
  const handle = {
    id,
    kind,
    group: a.group,
    colliders: a.colliders,
    leaf,
    pivot,
    leafCollider,
    get openness() {
      return spring.value;
    },
    get isOpen() {
      return spring.target > 0.5;
    },
    get locked() {
      return locked;
    },
    set locked(v) {
      locked = v;
      ctx.interactions?.setLocked(id, v);
    },
    open() {
      if (locked) {
        spring.vel += 0.25;
        sound("ui_locked");
        bus?.fire(id, "OnLockedUse", void 0, "player");
        return false;
      }
      if (spring.target === 1) return true;
      spring.target = 1;
      spring.vel += 0.4;
      openTimer = 0;
      wasFullyClosed = false;
      sound(kind === "metal" ? "door_metal_open" : "door_wood_creak");
      bus?.fire(id, "OnOpen");
      return true;
    },
    close() {
      if (spring.target === 0) return;
      spring.target = 0;
      wasFullyOpen = false;
      if (kind === "wood") sound("door_wood_creak", 0.6);
      bus?.fire(id, "OnClose");
    },
    toggle() {
      if (spring.target > 0.5) {
        handle.close();
        return false;
      }
      return handle.open();
    },
    lock() {
      handle.locked = true;
    },
    unlock() {
      handle.locked = false;
    },
    update(dt) {
      const h = Math.min(Math.max(dt, 0), 0.1);
      if (h <= 0) return;
      const w = kind === "metal" ? 5 : 6;
      const z = kind === "metal" ? 0.62 : 0.7;
      let rem = h;
      while (rem > 1e-6) {
        const s = Math.min(rem, 1 / 120);
        const acc = -w * w * (spring.value - spring.target) - 2 * z * w * spring.vel;
        spring.vel += acc * s;
        spring.value += spring.vel * s;
        rem -= s;
      }
      if (spring.value < 0) {
        const impact = -spring.vel;
        spring.value = 0;
        spring.vel = impact > 0.05 ? impact * 0.18 : 0;
        if (impact > 0.35 && spring.target === 0) {
          const strength = Math.min(1, impact / 3);
          sound(kind === "metal" ? "door_metal_slam" : "ui_locked", 0.4 + strength * 0.6);
          spec.onSlam?.(strength);
        }
      }
      if (spring.value > 1.04) {
        spring.value = 1.04;
        spring.vel = -Math.abs(spring.vel) * 0.3;
      }
      const v = spring.value;
      if (slide) pivot.position.x = -W / 2 - v * (W - 0.05);
      else pivot.rotation.y = v * openAngle;
      setCollider(v < 0.12);
      if (!wasFullyOpen && spring.target === 1 && v > 0.97) {
        wasFullyOpen = true;
        bus?.fire(id, "OnFullyOpen");
      }
      if (!wasFullyClosed && spring.target === 0 && v < 0.01 && Math.abs(spring.vel) < 0.05) {
        wasFullyClosed = true;
        bus?.fire(id, "OnFullyClosed");
      }
      if (spec.autoClose && spring.target === 1) {
        openTimer += h;
        if (openTimer >= spec.autoClose) handle.close();
      }
    },
    dispose() {
      a.dispose();
    }
  };
  ctx.interactions?.add({
    id,
    x: at.x,
    y: at.y,
    z: at.z,
    r: W * 0.45,
    range: 2.2,
    prompt: spec.prompt ?? "Open",
    lockedPrompt: spec.lockedPrompt ?? (spec.requiresItem ? "Requires an item" : "Locked"),
    locked,
    requiresItem: spec.requiresItem,
    consumeItem: spec.consumeItem,
    onUse: () => {
      locked = false;
      handle.toggle();
      const t = ctx.interactions?.get(id);
      if (t) t.prompt = spring.target > 0.5 ? "Close" : spec.prompt ?? "Open";
    }
  });
  if (bus) {
    bus.register({
      id,
      tags: ["door", `door_${kind}`],
      actions: {
        Open: () => handle.open(),
        Close: () => handle.close(),
        Toggle: () => handle.toggle(),
        Lock: () => handle.lock(),
        Unlock: () => handle.unlock()
      }
    });
    bus.on(id, "OnUseLocked", () => {
      spring.vel += 0.25;
      sound("ui_locked");
      bus.fire(id, "OnLockedUse", void 0, "player");
    });
  }
  return handle;
}
function createLightFixture(ctx, spec) {
  const id = spec.id ?? nextId("light");
  const kind = spec.kind ?? "tube";
  const a = new Assembly(ctx, id, spec.x, spec.y, spec.z, spec.yaw ?? 0);
  const glow = spec.glow ?? 3.5;
  const diffuser = a.own(ctx.materials.instance("emissive_tube", { emissiveIntensity: glow }));
  if (spec.color !== void 0) diffuser.emissive.set(spec.color);
  let lightY = -0.15;
  if (kind === "tube") {
    a.box(1.25, 0.06, 0.16, "brushed_metal", 0, -0.03, 0);
    a.cyl(0.026, 1.18, diffuser, 0, -0.085, 0.04, 12).rotation.z = Math.PI / 2;
    a.cyl(0.026, 1.18, diffuser, 0, -0.085, -0.04, 12).rotation.z = Math.PI / 2;
    lightY = -0.2;
  } else if (kind === "cage") {
    a.cyl(0.09, 0.05, "rusted_steel", 0, -0.025, 0, 14);
    a.cyl(0.055, 0.12, diffuser, 0, -0.11, 0, 14);
    for (let i = 0; i < 4; i++) {
      const ang = i / 4 * Math.PI * 2;
      a.box(8e-3, 0.16, 8e-3, "rusted_steel", Math.cos(ang) * 0.075, -0.11, Math.sin(ang) * 0.075);
    }
    lightY = -0.12;
  } else {
    const drop = spec.drop ?? 0.6;
    a.cyl(4e-3, drop, "brushed_metal", 0, -drop / 2, 0, 6);
    const shade = a.mesh(cylinderGeometry(0.05, 0.22, 0.16, 20, true), ctx.materials.get("hazard_stripe"), 0, -drop - 0.08, 0);
    shade.material.side = THREE2.DoubleSide;
    a.cyl(0.045, 0.06, diffuser, 0, -drop - 0.12, 0, 12);
    lightY = -drop - 0.18;
  }
  const light = new THREE2.PointLight(spec.color ?? 16773600, spec.intensity ?? 6, spec.distance ?? 9, spec.decay ?? 2);
  light.position.set(0, lightY, 0);
  light.castShadow = !!spec.castShadow;
  if (light.castShadow) {
    light.shadow.mapSize.set(512, 512);
    light.shadow.bias = -1e-3;
  }
  a.group.add(light);
  a.group.updateMatrixWorld(true);
  let on = spec.on ?? true;
  const rigLight = ctx.lights ? ctx.lights.add({
    light,
    id,
    style: spec.style ?? "normal",
    emissive: diffuser,
    emissiveIntensity: glow,
    on,
    priority: spec.priority,
    alwaysActive: spec.alwaysActive
  }) : null;
  const baseIntensity = light.intensity;
  const applyDirect = () => {
    if (rigLight) return;
    light.visible = on;
    light.intensity = on ? baseIntensity : 0;
    diffuser.emissiveIntensity = on ? glow : 0;
  };
  applyDirect();
  const humAt = a.world(0, -0.04, 0);
  const handle = {
    id,
    group: a.group,
    colliders: a.colliders,
    light,
    diffuser,
    rigLight,
    humAt,
    get on() {
      return on;
    },
    set on(v) {
      if (v === on) return;
      on = v;
      if (rigLight && ctx.lights) ctx.lights.setOn(rigLight, v);
      applyDirect();
      ctx.bus?.fire(id, v ? "OnTurnOn" : "OnTurnOff");
    },
    setStyle(style) {
      if (rigLight && ctx.lights) ctx.lights.setStyle(rigLight, style);
    },
    update() {
    },
    dispose() {
      if (rigLight && ctx.lights) ctx.lights.remove(rigLight);
      light.dispose();
      a.dispose();
    }
  };
  ctx.bus?.register({
    id,
    tags: ["light", `light_${kind}`],
    actions: {
      TurnOn: () => handle.on = true,
      TurnOff: () => handle.on = false,
      Toggle: () => handle.on = !handle.on,
      SetStyle: (arg) => {
        if (typeof arg === "string") handle.setStyle(arg);
      }
    }
  });
  return handle;
}
function createSwitch(ctx, spec) {
  const id = spec.id ?? nextId("switch");
  const kind = spec.kind ?? "rocker";
  const a = new Assembly(ctx, id, spec.x, spec.y ?? 1.25, spec.z, spec.yaw ?? 0);
  const bus = ctx.bus ?? null;
  let on = !!spec.on;
  const knob = new THREE2.Group();
  a.group.add(knob);
  if (kind === "lever") {
    a.box(0.16, 0.3, 0.06, "hazard_stripe", 0, 0, 0.03);
    knob.position.set(0, 0, 0.07);
    a.box(0.025, 0.18, 0.025, "brushed_metal", 0, 0.09, 0, knob);
    a.cyl(0.022, 0.06, "rusted_steel", 0, 0.18, 0, 10, knob).rotation.z = Math.PI / 2;
  } else if (kind === "button") {
    a.box(0.12, 0.12, 0.03, "brushed_metal", 0, 0, 0.015);
    knob.position.set(0, 0, 0.035);
    const cap = a.own(ctx.materials.instance("emissive_tube", { emissiveIntensity: 0.6 }));
    cap.emissive.set(16734762);
    a.cyl(0.032, 0.02, cap, 0, 0, 0, 16, knob).rotation.x = Math.PI / 2;
  } else {
    a.box(0.09, 0.13, 0.012, "plaster_aged", 0, 0, 6e-3);
    knob.position.set(0, 0, 0.016);
    a.box(0.032, 0.06, 0.012, "brushed_metal", 0, 0, 0, knob);
  }
  const rest = kind === "lever" ? 0.6 : kind === "rocker" ? 0.22 : 0;
  const spring = { value: on ? 1 : -1, vel: 0, target: on ? 1 : -1 };
  let pressDepth = 0;
  const at = a.world(0, 0, 0.05);
  const targets = spec.targets === void 0 ? [] : typeof spec.targets === "string" ? [spec.targets] : [...spec.targets];
  if (bus) {
    const onAct = spec.onAction ?? (kind === "button" ? "Toggle" : "TurnOn");
    const offAct = spec.offAction ?? "TurnOff";
    for (const t of targets) {
      if (kind === "button") bus.connect(id, "OnPressed", t, onAct);
      else {
        bus.connect(id, "OnOn", t, onAct);
        bus.connect(id, "OnOff", t, offAct);
      }
    }
  }
  const handle = {
    id,
    kind,
    group: a.group,
    colliders: a.colliders,
    toggleMesh: knob,
    get on() {
      return on;
    },
    set on(v) {
      if (v === on) return;
      on = v;
      spring.target = v ? 1 : -1;
      spring.vel += v ? 6 : -6;
      ctx.sounds?.play("ui_switch", { at, variant: v ? 0 : 1 });
      spec.onChange?.(v);
      bus?.fire(id, v ? "OnOn" : "OnOff", void 0, "player");
    },
    press() {
      if (kind === "button") {
        pressDepth = 1;
        ctx.sounds?.play("ui_switch", { at, variant: 1, gain: 0.6 });
        bus?.fire(id, "OnPressed", void 0, "player");
        spec.onChange?.(true);
        return;
      }
      bus?.fire(id, "OnPressed", void 0, "player");
      handle.on = !on;
    },
    update(dt) {
      const h = Math.min(Math.max(dt, 0), 0.1);
      if (h <= 0) return;
      const w = 38;
      const z = 0.45;
      let rem = h;
      while (rem > 1e-6) {
        const s = Math.min(rem, 1 / 240);
        spring.vel += (-w * w * (spring.value - spring.target) - 2 * z * w * spring.vel) * s;
        spring.value += spring.vel * s;
        rem -= s;
      }
      if (kind === "button") {
        pressDepth = Math.max(0, pressDepth - h * 7);
        knob.position.z = 0.035 - pressDepth * 0.012;
      } else knob.rotation.x = -spring.value * rest;
    },
    dispose() {
      if (bus) bus.disconnectAll(id);
      a.dispose();
    }
  };
  handle.update(1);
  ctx.interactions?.add({
    id,
    x: at.x,
    y: at.y,
    z: at.z,
    r: 0.12,
    range: 1.8,
    prompt: spec.prompt ?? (kind === "button" ? "Press" : "Switch"),
    locked: spec.locked,
    requiresItem: spec.requiresItem,
    holdTime: spec.holdTime,
    onUse: () => handle.press()
  });
  bus?.register({
    id,
    tags: ["switch", `switch_${kind}`],
    actions: {
      Press: () => handle.press(),
      TurnOn: () => handle.on = true,
      TurnOff: () => handle.on = false,
      Toggle: () => handle.on = !handle.on,
      Lock: () => ctx.interactions?.setLocked(id, true),
      Unlock: () => ctx.interactions?.setLocked(id, false)
    }
  });
  return handle;
}
var PROP_KINDS = ["crate", "barrel", "cabinet", "table", "chair", "pipe", "vent", "fusebox", "keycard", "clipboard"];
function createProp(ctx, kind, spec) {
  const id = spec.id ?? nextId(kind);
  const a = new Assembly(ctx, id, spec.x, spec.y ?? 0, spec.z, spec.yaw ?? 0);
  const m = ctx.materials;
  const collide = spec.collide ?? !(kind === "keycard" || kind === "clipboard" || kind === "vent");
  const col = (w, h, d, lx, ly, lz, mat) => {
    if (collide) a.collider(w, h, d, lx, ly, lz, m.surfaceOf(mat));
  };
  const state = { open: false, collected: false };
  let interactive = false;
  let animate = null;
  switch (kind) {
    case "crate": {
      const s = spec.size ?? 0.8;
      a.box(s * 0.94, s * 0.94, s * 0.94, "aged_wood", 0, s / 2, 0);
      const b = s * 0.08;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) a.box(b, s, b, "aged_wood", sx * (s - b) / 2, s / 2, sz * (s - b) / 2);
      for (const sz of [-1, 1]) {
        const brace = a.box(s * 1.2, b * 0.8, b * 0.4, "aged_wood", 0, s / 2, sz * s / 2);
        brace.rotation.z = Math.PI / 4;
      }
      col(s, s, s, 0, s / 2, 0, "aged_wood");
      break;
    }
    case "barrel": {
      const r = 0.29;
      const h = 0.88;
      a.cyl(r, h, "rusted_steel", 0, h / 2, 0, 20);
      for (const y of [0.2, 0.68]) a.cyl(r + 0.012, 0.035, "rusted_steel", 0, y, 0, 20);
      a.cyl(r + 4e-3, 0.14, "hazard_stripe", 0, 0.44, 0, 20);
      col(r * 1.8, h, r * 1.8, 0, h / 2, 0, "rusted_steel");
      break;
    }
    case "cabinet": {
      const w = 0.9;
      const h = 1.85;
      const d = 0.45;
      a.box(w, h, d, "brushed_metal", 0, h / 2, 0);
      a.box(6e-3, h - 0.1, 4e-3, "rusted_steel", 0, h / 2, d / 2 + 2e-3);
      for (const sx of [-1, 1]) {
        a.box(0.02, 0.18, 0.025, "rusted_steel", sx * 0.05, h * 0.55, d / 2 + 0.012);
        for (let i = 0; i < 4; i++) a.box(0.3, 0.012, 0.01, "rusted_steel", sx * 0.22, h - 0.2 - i * 0.04, d / 2 + 5e-3);
      }
      col(w, h, d, 0, h / 2, 0, "brushed_metal");
      break;
    }
    case "table": {
      const w = 1.4;
      const d = 0.75;
      const h = 0.76;
      a.box(w, 0.04, d, "aged_wood", 0, h - 0.02, 0);
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) a.box(0.045, h - 0.04, 0.045, "brushed_metal", sx * (w / 2 - 0.06), (h - 0.04) / 2, sz * (d / 2 - 0.06));
      a.box(w - 0.14, 0.06, 0.02, "brushed_metal", 0, h - 0.08, d / 2 - 0.06);
      col(w, h, d, 0, h / 2, 0, "aged_wood");
      break;
    }
    case "chair": {
      const s = 0.44;
      a.box(s, 0.03, s, "aged_wood", 0, 0.45, 0);
      a.box(s, 0.36, 0.025, "aged_wood", 0, 0.68, -s / 2 + 0.012);
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) a.box(0.025, 0.45, 0.025, "brushed_metal", sx * (s / 2 - 0.03), 0.225, sz * (s / 2 - 0.03));
      for (const sx of [-1, 1]) a.box(0.025, 0.4, 0.025, "brushed_metal", sx * (s / 2 - 0.03), 0.66, -s / 2 + 0.03);
      col(s, 0.9, s, 0, 0.45, 0, "aged_wood");
      break;
    }
    case "pipe": {
      const len = spec.length ?? 3;
      const r = spec.radius ?? 0.08;
      a.cyl(r, len, "rusted_steel", 0, 0, 0, 16).rotation.z = Math.PI / 2;
      const flanges = Math.max(2, Math.round(len / 1.5) + 1);
      for (let i = 0; i < flanges; i++) {
        const fx = -len / 2 + i / (flanges - 1) * len;
        a.cyl(r * 1.45, 0.04, "brushed_metal", fx, 0, 0, 16).rotation.z = Math.PI / 2;
      }
      col(len, r * 2, r * 2, 0, 0, 0, "rusted_steel");
      break;
    }
    case "vent": {
      const w = 0.6;
      const h = 0.4;
      a.box(w, 0.03, 0.04, "brushed_metal", 0, h / 2, 0.02);
      a.box(w, 0.03, 0.04, "brushed_metal", 0, -h / 2, 0.02);
      a.box(0.03, h, 0.04, "brushed_metal", -w / 2, 0, 0.02);
      a.box(0.03, h, 0.04, "brushed_metal", w / 2, 0, 0.02);
      for (let i = 0; i < 7; i++) {
        const slat = a.box(w - 0.04, 0.045, 6e-3, "brushed_metal", 0, -h / 2 + 0.04 + i * 0.053, 0.02);
        slat.rotation.x = -0.6;
      }
      a.box(w - 0.04, h - 0.04, 5e-3, "concrete_grime", 0, 0, -0.01);
      col(w, h, 0.05, 0, 0, 0.02, "brushed_metal");
      break;
    }
    case "fusebox": {
      interactive = true;
      const w = 0.42;
      const h = 0.56;
      const d = 0.16;
      a.box(w, h, d, "brushed_metal", 0, 0, d / 2);
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 4; c++) a.cyl(0.018, 0.07, "cardboard_paper", -0.13 + c * 0.087, 0.14 - r * 0.13, d + 2e-3, 10).rotation.x = Math.PI / 2;
      const hinge = new THREE2.Group();
      hinge.position.set(-w / 2, 0, d + 0.012);
      a.group.add(hinge);
      a.box(w, h, 0.014, "hazard_stripe", w / 2, 0, 0, hinge);
      a.box(0.02, 0.07, 0.02, "rusted_steel", w - 0.04, 0, 0.012, hinge);
      col(w, h, d, 0, 0, d / 2, "brushed_metal");
      const sp = { value: 0, vel: 0, target: 0 };
      animate = (dt) => {
        let rem = Math.min(dt, 0.1);
        while (rem > 1e-6) {
          const s = Math.min(rem, 1 / 120);
          sp.vel += (-36 * (sp.value - sp.target) - 2 * 0.55 * 6 * sp.vel) * s;
          sp.value += sp.vel * s;
          rem -= s;
        }
        hinge.rotation.y = -Math.max(0, Math.min(1.05, sp.value)) * 1.9;
      };
      const at = a.world(0, 0, d + 0.05);
      const setOpen = (v) => {
        if (v === state.open) return;
        state.open = v;
        sp.target = v ? 1 : 0;
        ctx.sounds?.play(v ? "ui_switch" : "ui_locked", { at, variant: 1, gain: 0.7 });
        ctx.bus?.fire(id, v ? "OnOpen" : "OnClose", void 0, "player");
      };
      ctx.interactions?.add({
        id,
        x: at.x,
        y: at.y,
        z: at.z,
        r: 0.25,
        range: 1.9,
        prompt: spec.prompt ?? "Open panel",
        requiresItem: spec.requiresItem,
        onUse: () => setOpen(!state.open)
      });
      ctx.bus?.register({
        id,
        tags: ["fusebox"],
        actions: { Open: () => setOpen(true), Close: () => setOpen(false), Toggle: () => setOpen(!state.open) }
      });
      break;
    }
    case "keycard":
    case "clipboard": {
      interactive = true;
      const card = kind === "keycard";
      if (card) {
        const body = a.own(m.instance("brushed_metal", { color: spec.color ?? 5211846 }));
        a.box(0.086, 4e-3, 0.054, body, 0, 2e-3, 0);
        const chip = a.own(m.instance("emissive_tube", { emissiveIntensity: 1.2 }));
        chip.emissive.set(spec.color ?? 8369407);
        a.box(0.07, 12e-4, 8e-3, chip, 0, 45e-4, -0.016);
      } else {
        a.box(0.23, 6e-3, 0.32, "cardboard_paper", 0, 3e-3, 0);
        a.box(0.21, 2e-3, 0.28, "plaster_aged", 0, 7e-3, 0.01);
        a.box(0.09, 0.012, 0.03, "brushed_metal", 0, 0.01, -0.145);
      }
      const item = spec.item ?? kind;
      const at = a.world(0, 0.03, 0);
      const collect = () => {
        if (state.collected) return;
        state.collected = true;
        a.group.visible = false;
        const inv = ctx.inventory;
        if (inv) {
          if (!inv.getDef(item)) {
            inv.define({ id: item, name: card ? "Keycard" : "Clipboard", category: card ? "key" : "document" });
          }
          inv.add(item, spec.count ?? 1);
          if (spec.document) inv.addDocument({ id: `${id}_doc`, title: spec.document.title, body: spec.document.body });
        }
        ctx.sounds?.play("ui_pickup", { at });
        ctx.interactions?.setEnabled(id, false);
        spec.onPickup?.(item);
        ctx.bus?.fire(id, "OnPickup", item, "player");
      };
      ctx.interactions?.add({
        id,
        x: at.x,
        y: at.y,
        z: at.z,
        r: card ? 0.12 : 0.2,
        range: 1.8,
        prompt: spec.prompt ?? (card ? "Take keycard" : "Take clipboard"),
        once: true,
        onUse: collect
      });
      ctx.bus?.register({
        id,
        tags: ["pickup", kind],
        actions: {
          Hide: () => {
            a.group.visible = false;
            ctx.interactions?.setEnabled(id, false);
          },
          Show: () => {
            if (state.collected) return;
            a.group.visible = true;
            ctx.interactions?.setEnabled(id, true);
          },
          Collect: collect
        }
      });
      break;
    }
    default:
      throw new Error(`wfe: unknown prop kind '${kind}'`);
  }
  a.group.traverse((o) => {
    if (o.isMesh) o.userData.prefab = id;
  });
  return {
    id,
    kind,
    group: a.group,
    colliders: a.colliders,
    interactive,
    state,
    update(dt) {
      if (animate) animate(dt);
    },
    dispose() {
      a.dispose();
    }
  };
}
var PrefabKit = class {
  ctx;
  items = [];
  constructor(ctx) {
    this.ctx = ctx;
  }
  door(spec) {
    return this.track(createDoor(this.ctx, spec));
  }
  light(spec) {
    return this.track(createLightFixture(this.ctx, spec));
  }
  switch(spec) {
    return this.track(createSwitch(this.ctx, spec));
  }
  prop(kind, spec) {
    return this.track(createProp(this.ctx, kind, spec));
  }
  get(id) {
    for (let i = 0; i < this.items.length; i++) if (this.items[i].id === id) return this.items[i];
    return void 0;
  }
  update(dt, elapsed = 0) {
    const list = this.items;
    for (let i = 0; i < list.length; i++) list[i].update(dt, elapsed);
  }
  dispose() {
    for (const p of this.items) p.dispose();
    this.items.length = 0;
  }
  track(h) {
    this.items.push(h);
    return h;
  }
};

export {
  MATERIAL_NAMES,
  TileNoise,
  materialInfo,
  generateMaterialPixels,
  createWeatheringUniforms,
  applyWfeSignature,
  createMaterialLibrary,
  SFX_INFO,
  SFX_PRESETS,
  FOOTSTEP_SURFACES,
  footstepPresetFor,
  generateSfxSamples,
  SoundLibrary,
  meterUVs,
  cylinderGeometry,
  createDoor,
  createLightFixture,
  createSwitch,
  PROP_KINDS,
  createProp,
  PrefabKit
};
