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
  hvac_drone: { duration: 2, loop: true, variants: 1, bus: "ambience", gain: 0.38, pitchJitter: 0 }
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

export {
  SFX_INFO,
  SFX_PRESETS,
  FOOTSTEP_SURFACES,
  footstepPresetFor,
  generateSfxSamples,
  SoundLibrary
};
