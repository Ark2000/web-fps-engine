// src/lighting/LightStyle.ts
var LIGHTSTYLE_PRESETS = {
  /** 0 — steady. */
  normal: "m",
  /** 1 — FLICKER (first variety). */
  flicker_a: "mmnmmommommnonmmonqnmmo",
  /** 6 — FLICKER (second variety). */
  flicker_b: "nmonqnmomnmomomno",
  /** 11 — SLOW PULSE NOT FADE TO BLACK. */
  slow_pulse: "abcdefghijklmnopqrrqponmlkjihgfedcba",
  /** 2 — SLOW STRONG PULSE. */
  strong_pulse: "abcdefghijklmnopqrstuvwxyzyxwvutsrqponmlkjihgfedcba",
  /** 5 — GENTLE PULSE. */
  gentle_pulse: "jklmnopqrstuvwxyzyxwvutsrqponmlkj",
  /** 3 — CANDLE (first variety). */
  candle: "mmmmmaaaaammmmmaaaaaabcdefgabcdefg",
  /** 7 — CANDLE (second variety). */
  candle_b: "mmmaaaabcdefgmmmmaaaammmaamm",
  /** 10 — FLUORESCENT FLICKER. */
  fluorescent_bad: "mmamammmmammamamaaamammma",
  /** A tube on its last legs: long stable stretches, stutters, and dead gaps. */
  fluorescent_dying: "mmmmmmmmmmmmmmamaaaaaaaaaabmamaammmmmmmmmmmaaaaaaaaaaaaaaaaammamaaaaaaaabm",
  /** 4 — FAST STROBE. */
  strobe: "mamamamamama",
  /** 9 — SLOW STROBE. */
  slow_strobe: "aaaaaaaazzzzzzzz",
  /** Rotating emergency beacon sweep (best with `smooth: true`). */
  emergency_beacon: "aaaaaaaabdhmrwzzwrmhdbaaaaaaaaaa",
  /** Brown-out, overload spike, dropout, recovery. */
  power_surge: "mmmmmmmmmmmmmmmmnopqrstuvwxyzzzzyxwtqmhcaaaaaaaaabcdefghijklmmmmm",
  off: "a"
};
var cache = /* @__PURE__ */ new Map();
function lightStyleLetter(c) {
  const code = typeof c === "number" ? c : c.charCodeAt(0);
  const i = code - 97;
  if (i < 0 || i > 25) throw new Error(`wfe: invalid lightstyle letter '${String.fromCharCode(code)}' (expected a\u2013z)`);
  return i <= 12 ? i / 12 : 1 + (i - 12) / 13;
}
function parseLightStyle(pattern) {
  let v = cache.get(pattern);
  if (v) return v;
  if (pattern.length === 0) throw new Error("wfe: empty lightstyle pattern");
  v = new Float32Array(pattern.length);
  for (let i = 0; i < pattern.length; i++) v[i] = lightStyleLetter(pattern.charCodeAt(i));
  cache.set(pattern, v);
  return v;
}
function resolveLightStyle(p) {
  return LIGHTSTYLE_PRESETS[p] ?? p;
}
function sampleLightStyle(pattern, time, hz = 10, smooth = false) {
  const v = typeof pattern === "string" ? parseLightStyle(resolveLightStyle(pattern)) : pattern;
  const n = v.length;
  if (n === 1) return v[0];
  const f = Math.max(0, time) * hz;
  const i0 = Math.floor(f) % n;
  if (!smooth) return v[i0];
  const i1 = (i0 + 1) % n;
  const t = f - Math.floor(f);
  return v[i0] + (v[i1] - v[i0]) * t;
}
var LightStyle = class {
  hz;
  smooth;
  intensity;
  phase;
  _pattern = "m";
  _name = "normal";
  values = parseLightStyle("m");
  constructor(pattern = "normal", o = {}) {
    this.hz = o.hz ?? 10;
    this.smooth = o.smooth ?? false;
    this.intensity = o.intensity ?? 1;
    this.phase = o.phase ?? 0;
    this.set(pattern);
  }
  /** Preset name, or the raw pattern for custom styles. */
  get name() {
    return this._name;
  }
  get pattern() {
    return this._pattern;
  }
  /** Switch to a preset name or custom pattern string (validated). */
  set(p) {
    const pattern = resolveLightStyle(p);
    this.values = parseLightStyle(pattern);
    this._pattern = pattern;
    this._name = p;
    return this;
  }
  /** Brightness at `time` seconds, including `intensity` and `phase`. Zero allocations. */
  sample(time) {
    return sampleLightStyle(this.values, time + this.phase, this.hz, this.smooth) * this.intensity;
  }
  /** Loop period in seconds. */
  get period() {
    return this.values.length / this.hz;
  }
  static presets() {
    return Object.keys(LIGHTSTYLE_PRESETS);
  }
};

// src/lighting/LightRig.ts
import * as THREE from "three/webgpu";
var rigSeq = 0;
function collectEmissive(t, out) {
  const anyT = t;
  if (anyT.isObject3D) {
    ;
    t.traverse((o) => {
      const m = o.material;
      if (!m) return;
      const list = Array.isArray(m) ? m : [m];
      for (const mm of list) if ("emissiveIntensity" in mm) out.push(mm);
    });
  } else if ("emissiveIntensity" in t) out.push(t);
}
function rankCompare(a, b) {
  if (a.alwaysActive !== b.alwaysActive) return a.alwaysActive ? -1 : 1;
  if (a.priority !== b.priority) return b.priority - a.priority;
  return a.distSq - b.distSq;
}
var LightRig = class {
  lights = [];
  maxActiveLights;
  fadeSpeed;
  powerSpeed;
  hysteresis;
  cullDistance;
  /** Visible light count after the last update. */
  visibleCount = 0;
  ranked = [];
  byId = /* @__PURE__ */ new Map();
  constructor(o = {}) {
    this.maxActiveLights = o.maxActiveLights ?? 8;
    this.fadeSpeed = o.fadeSpeed ?? 5;
    this.powerSpeed = o.powerSpeed ?? 18;
    this.hysteresis = o.hysteresis ?? 0.8;
    this.cullDistance = o.cullDistance ?? Infinity;
  }
  add(o) {
    const style = o.style instanceof LightStyle ? o.style : new LightStyle(o.style ?? "normal");
    const mats = [];
    if (o.emissive) {
      const list = Array.isArray(o.emissive) ? o.emissive : [o.emissive];
      for (const t of list) collectEmissive(t, mats);
    }
    const on = o.on ?? true;
    const rl = {
      id: o.id ?? `light_${++rigSeq}`,
      light: o.light,
      style,
      baseIntensity: o.intensity ?? o.light.intensity,
      on,
      alwaysActive: !!o.alwaysActive,
      priority: o.priority ?? 0,
      rangeBias: o.rangeBias ?? 1,
      power: on ? 1 : 0,
      fade: 0,
      desired: false,
      level: 1,
      distSq: 0,
      emissive: mats.map((mat) => ({ mat, base: o.emissiveIntensity ?? mat.emissiveIntensity }))
    };
    o.light.visible = false;
    o.light.intensity = 0;
    this.lights.push(rl);
    this.ranked.push(rl);
    this.byId.set(rl.id, rl);
    return rl;
  }
  get(id) {
    return this.byId.get(id);
  }
  remove(rl) {
    const l = typeof rl === "string" ? this.byId.get(rl) : rl;
    if (!l) return;
    this.byId.delete(l.id);
    const i = this.lights.indexOf(l);
    if (i >= 0) this.lights.splice(i, 1);
    const j = this.ranked.indexOf(l);
    if (j >= 0) this.ranked.splice(j, 1);
  }
  setOn(rl, on) {
    const l = typeof rl === "string" ? this.byId.get(rl) : rl;
    if (l) l.on = on;
  }
  toggle(rl) {
    const l = typeof rl === "string" ? this.byId.get(rl) : rl;
    if (l) l.on = !l.on;
  }
  setStyle(rl, style) {
    const l = typeof rl === "string" ? this.byId.get(rl) : rl;
    if (l) l.style.set(style);
  }
  /** Per frame: rank by distance from `viewer`, fade budget, sample styles, drive lights & emissives. */
  update(dt, elapsed, viewer) {
    const list = this.lights;
    const n = list.length;
    const hyst = this.hysteresis;
    const cull2 = this.cullDistance * this.cullDistance;
    for (let i = 0; i < n; i++) {
      const l = list[i];
      const p = l.light.position;
      const e = l.light.matrixWorld.elements;
      const hasWorld = l.light.parent !== null;
      const x = hasWorld ? e[12] : p.x;
      const y = hasWorld ? e[13] : p.y;
      const z = hasWorld ? e[14] : p.z;
      const dx = x - viewer.x;
      const dy = y - viewer.y;
      const dz = z - viewer.z;
      let d2 = (dx * dx + dy * dy + dz * dz) / (l.rangeBias * l.rangeBias);
      if (l.desired) d2 *= hyst;
      l.distSq = l.on && d2 <= cull2 ? d2 : Infinity;
    }
    this.ranked.sort(rankCompare);
    let visible = 0;
    for (let i = 0; i < n; i++) {
      const l = this.ranked[i];
      l.desired = i < this.maxActiveLights && l.distSq !== Infinity;
      if (l.light.visible) visible++;
    }
    const kf = Math.min(1, this.fadeSpeed * dt);
    const kp = Math.min(1, this.powerSpeed * dt);
    for (let i = 0; i < n; i++) {
      const l = this.ranked[i];
      l.power += ((l.on ? 1 : 0) - l.power) * kp;
      if (Math.abs(l.power - (l.on ? 1 : 0)) < 1e-3) l.power = l.on ? 1 : 0;
      l.level = l.style.sample(elapsed);
      if (l.desired && !l.light.visible && visible < this.maxActiveLights) {
        l.light.visible = true;
        l.fade = 0;
        visible++;
      }
      if (l.light.visible) {
        l.fade += ((l.desired ? 1 : 0) - l.fade) * kf;
        if (l.desired && l.fade > 0.999) l.fade = 1;
        if (!l.desired && l.fade < 0.01) {
          l.fade = 0;
          l.light.visible = false;
          visible--;
        }
      }
      l.light.intensity = l.light.visible ? l.baseIntensity * l.level * l.power * l.fade : 0;
      const glow = l.level * l.power;
      for (let k = 0; k < l.emissive.length; k++) {
        const em = l.emissive[k];
        em.mat.emissiveIntensity = em.base * glow;
      }
    }
    this.visibleCount = visible;
  }
  dispose() {
    for (const l of this.lights) l.light.dispose();
    this.lights.length = 0;
    this.ranked.length = 0;
    this.byId.clear();
  }
};
var _q = new THREE.Quaternion();
var _qTarget = new THREE.Quaternion();
var _off = new THREE.Vector3();
var _fwd = new THREE.Vector3();
var _camPos = new THREE.Vector3();
function createFlashlightCookie(size = 128) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      const r = Math.hypot(u, v) * 2;
      const falloff = Math.max(0, 1 - r * r) ** 1.2;
      const core = Math.exp(-r * r * 18) * 0.45;
      const ring = Math.exp(-((r - 0.62) ** 2) * 220) * 0.18;
      const rim = Math.exp(-((r - 0.86) ** 2) * 500) * 0.08;
      const val = Math.min(1, falloff * 0.7 + core + ring + rim) * (r < 1 ? 1 : 0);
      const i = (y * size + x) * 4;
      const c = Math.round(val * 255);
      data[i] = c;
      data[i + 1] = c;
      data[i + 2] = Math.round(c * 0.96);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
var FlashlightRig = class {
  spot;
  object = new THREE.Group();
  camera;
  cookie;
  intensity;
  lag;
  sway;
  battery;
  lowBatteryAt;
  drain;
  /** Force the low-battery flicker regardless of charge (horror beats). */
  forceFlicker = false;
  onToggle;
  _on;
  power;
  offset;
  aim = new THREE.Quaternion();
  flicker = new LightStyle("fluorescent_dying", { hz: 14 });
  initialized = false;
  constructor(o) {
    this.camera = o.camera;
    this.intensity = o.intensity ?? 28;
    this.spot = new THREE.SpotLight(o.color ?? 16773596, 0, o.distance ?? 20, (o.angle ?? 26) * Math.PI / 180, o.penumbra ?? 0.55, o.decay ?? 2);
    this.spot.castShadow = !!o.castShadow;
    if (o.castShadow) {
      this.spot.shadow.mapSize.set(512, 512);
      this.spot.shadow.bias = -5e-4;
      this.spot.shadow.camera.near = 0.1;
    }
    this.cookie = o.cookie ? createFlashlightCookie() : null;
    if (this.cookie) this.spot.map = this.cookie;
    this.object.name = "flashlight";
    this.object.add(this.spot);
    this.object.add(this.spot.target);
    this.spot.position.set(0, 0, 0);
    this.spot.target.position.set(0, 0, -1);
    this.lag = o.lag ?? 14;
    this.sway = o.sway ?? 1;
    this.offset = new THREE.Vector3(o.offset?.x ?? 0.16, o.offset?.y ?? -0.14, o.offset?.z ?? 0.05);
    this.battery = o.battery ?? 1;
    this.lowBatteryAt = o.lowBatteryAt ?? 0.15;
    this.drain = o.drain ?? 0;
    this._on = o.on ?? false;
    this.power = this._on ? 1 : 0;
    this.onToggle = o.onToggle;
    this.spot.visible = this._on;
  }
  get on() {
    return this._on;
  }
  setOn(on) {
    if (on === this._on) return;
    if (on && this.battery <= 0) return;
    this._on = on;
    if (on) this.spot.visible = true;
    this.onToggle?.(on);
  }
  toggle() {
    this.setOn(!this._on);
    return this._on;
  }
  /** Add the flashlight's world-space group to a scene. */
  addTo(scene) {
    scene.add(this.object);
    return this;
  }
  /**
   * @param moving 0..1 locomotion amount (scales hand sway).
   */
  update(dt, elapsed, moving = 0) {
    const cam = this.camera;
    cam.updateMatrixWorld();
    cam.getWorldQuaternion(_qTarget);
    cam.getWorldPosition(_camPos);
    if (!this.initialized) {
      this.aim.copy(_qTarget);
      this.initialized = true;
    } else {
      this.aim.slerp(_qTarget, 1 - Math.exp(-this.lag * dt));
    }
    const s = this.sway * (0.25 + moving * 0.75);
    _q.setFromAxisAngle(_fwd.set(0, 1, 0), Math.sin(elapsed * 1.3) * 6e-3 * s);
    this.object.quaternion.copy(this.aim).multiply(_q);
    _q.setFromAxisAngle(_fwd.set(1, 0, 0), Math.sin(elapsed * 2.6 + 0.4) * 4e-3 * s);
    this.object.quaternion.multiply(_q);
    _off.copy(this.offset).applyQuaternion(_qTarget);
    this.object.position.copy(_camPos).add(_off);
    if (this._on && this.drain > 0) {
      this.battery = Math.max(0, this.battery - this.drain * dt);
      if (this.battery <= 0) this.setOn(false);
    }
    this.power += ((this._on ? 1 : 0) - this.power) * Math.min(1, dt * 30);
    let level = 1;
    const low = this.forceFlicker || this.battery < this.lowBatteryAt;
    if (low) {
      const charge = this.forceFlicker ? 0.5 : this.battery / Math.max(1e-3, this.lowBatteryAt);
      level = (0.45 + 0.55 * charge) * Math.min(1, this.flicker.sample(elapsed) + charge * 0.5);
    }
    this.spot.intensity = this.intensity * this.power * level;
    if (!this._on && this.power < 0.01) this.spot.visible = false;
    this.object.updateMatrixWorld();
  }
  dispose() {
    this.object.removeFromParent();
    this.spot.dispose();
    this.cookie?.dispose();
  }
};

// src/lighting/Atmosphere.ts
import * as THREE2 from "three/webgpu";
import {
  Fn,
  clamp,
  dot,
  float,
  max,
  mix,
  mx_fractal_noise_float,
  normalize,
  positionLocal,
  pow,
  smoothstep,
  uniform,
  vec3
} from "three/tsl";
var Atmosphere = class {
  scene;
  fog;
  ambient;
  hemi;
  smoothing;
  sky = null;
  /** Current lightning flash level (0..). */
  flashLevel = 0;
  target = {
    fogColor: new THREE2.Color(),
    fogDensity: 0,
    fogNear: 1,
    fogFar: 60,
    ambientColor: new THREE2.Color(),
    ambientIntensity: 0,
    hemiSky: new THREE2.Color(),
    hemiGround: new THREE2.Color(),
    hemiIntensity: 0
  };
  baseAmbient = new THREE2.Color();
  flashColor = new THREE2.Color(12110079);
  flashDecay = 6;
  currentAmbientIntensity = 0;
  setBackground;
  constructor(a, b = {}) {
    const isScene = a.isScene === true;
    const o = isScene ? b : a;
    const scene = isScene ? a : o.scene;
    if (!scene) throw new Error("wfe: Atmosphere needs a scene");
    this.scene = scene;
    this.smoothing = o.smoothing ?? o.blendRate ?? 2;
    const mode = o.fog ?? "exp2";
    const fogColor = new THREE2.Color(o.fogColor ?? 724240);
    this.fog = mode === "exp2" ? new THREE2.FogExp2(fogColor.getHex(), o.fogDensity ?? 0.035) : mode === "linear" ? new THREE2.Fog(fogColor.getHex(), o.fogNear ?? 1, o.fogFar ?? 60) : null;
    this.scene.fog = this.fog;
    this.ambient = new THREE2.AmbientLight(o.ambientColor ?? 4212303, o.ambientIntensity ?? 0.3);
    this.ambient.name = "atmosphere:ambient";
    this.scene.add(this.ambient);
    const hemiSky = o.hemiSky ?? o.ambientSky ?? 7043727;
    const hemiGround = o.hemiGround ?? o.ambientGround ?? 1709586;
    this.hemi = o.hemisphere === false ? null : new THREE2.HemisphereLight(hemiSky, hemiGround, o.hemiIntensity ?? 0.25);
    if (this.hemi) {
      this.hemi.name = "atmosphere:hemi";
      this.scene.add(this.hemi);
    }
    this.setBackground = o.background ?? true;
    this.setTarget({
      fogColor,
      fogDensity: o.fogDensity ?? 0.035,
      fogNear: o.fogNear ?? 1,
      fogFar: o.fogFar ?? 60,
      ambientColor: o.ambientColor ?? 4212303,
      ambientIntensity: o.ambientIntensity ?? 0.3,
      hemiSky,
      hemiGround,
      hemiIntensity: o.hemiIntensity ?? 0.25
    });
    this.snap();
    if (o.sky) this.attachSky(createSkyDome(o.sky === true ? {} : o.sky));
  }
  setTarget(t) {
    const g = this.target;
    if (t.fogColor !== void 0) g.fogColor.set(t.fogColor);
    if (t.fogDensity !== void 0) g.fogDensity = t.fogDensity;
    if (t.fogNear !== void 0) g.fogNear = t.fogNear;
    if (t.fogFar !== void 0) g.fogFar = t.fogFar;
    if (t.ambientColor !== void 0) g.ambientColor.set(t.ambientColor);
    if (t.ambientIntensity !== void 0) g.ambientIntensity = t.ambientIntensity;
    if (t.hemiSky !== void 0) g.hemiSky.set(t.hemiSky);
    if (t.hemiGround !== void 0) g.hemiGround.set(t.hemiGround);
    if (t.hemiIntensity !== void 0) g.hemiIntensity = t.hemiIntensity;
  }
  /** Jump straight to the targets (level load, teleports). */
  snap() {
    this.step(1);
  }
  /**
   * Copy an already-blended zone state (e.g. `sceneBuilder.blend`, smoothed by SceneBuilder) into the targets and
   * current values, so the two smoothing stages don't stack.
   */
  applyZoneBlend(z) {
    const g = this.target;
    g.fogColor.copy(z.fogColor);
    g.fogDensity = z.fogDensity;
    g.ambientColor.copy(z.ambientColor);
    g.ambientIntensity = z.ambientIntensity;
    this.step(1);
  }
  /** Lightning / explosion flash; decays exponentially. Also drives the sky dome's flash uniform. */
  flash(amount = 1, decay = 6, color) {
    this.flashLevel = Math.max(this.flashLevel, amount);
    this.flashDecay = decay;
    if (color !== void 0) this.flashColor.set(color);
  }
  /** Alias of `flash(strength, 7.5)`. */
  flashLightning(strength = 1) {
    this.flash(strength, 7.5);
  }
  attachSky(sky) {
    this.sky = sky;
    this.scene.add(sky.mesh);
    return this;
  }
  /** Per frame. Pass the camera (or its world position) so the sky dome stays centered on the viewer. */
  update(dt, elapsed, camera) {
    this.step(1 - Math.exp(-this.smoothing * Math.max(0, dt)));
    if (this.flashLevel > 1e-3) this.flashLevel *= Math.exp(-this.flashDecay * dt);
    else this.flashLevel = 0;
    const f = this.flashLevel;
    if (f > 0) this.ambient.color.lerp(this.flashColor, Math.min(1, f * 0.8));
    this.ambient.intensity = this.currentAmbientIntensity + f * 1.5;
    if (this.sky) {
      this.sky.uniforms.flash.value = f;
      this.sky.update(elapsed, camera);
    }
  }
  step(k) {
    const g = this.target;
    if (this.fog) {
      this.fog.color.lerp(g.fogColor, k);
      if (this.fog.isFogExp2) {
        const f = this.fog;
        f.density += (g.fogDensity - f.density) * k;
      } else {
        const f = this.fog;
        f.near += (g.fogNear - f.near) * k;
        f.far += (g.fogFar - f.far) * k;
      }
      if (this.setBackground && !this.sky) {
        const bg = this.scene.background;
        if (bg && bg.isColor) bg.copy(this.fog.color);
        else this.scene.background = this.fog.color.clone();
      }
    }
    this.baseAmbient.lerp(g.ambientColor, k);
    this.ambient.color.copy(this.baseAmbient);
    this.currentAmbientIntensity += (g.ambientIntensity - this.currentAmbientIntensity) * k;
    this.ambient.intensity = this.currentAmbientIntensity;
    if (this.hemi) {
      this.hemi.color.lerp(g.hemiSky, k);
      this.hemi.groundColor.lerp(g.hemiGround, k);
      this.hemi.intensity += (g.hemiIntensity - this.hemi.intensity) * k;
    }
  }
  dispose() {
    this.ambient.removeFromParent();
    this.hemi?.removeFromParent();
    if (this.scene.fog === this.fog) this.scene.fog = null;
    this.sky?.dispose();
  }
};
function createSkyDome(o = {}) {
  const sunDir = new THREE2.Vector3(o.sunDirection?.x ?? -0.35, o.sunDirection?.y ?? 0.42, o.sunDirection?.z ?? -0.8).normalize();
  const u = {
    zenith: uniform(new THREE2.Color(o.zenith ?? 659488)),
    horizon: uniform(new THREE2.Color(o.horizon ?? 2765378)),
    ground: uniform(new THREE2.Color(o.ground ?? 460810)),
    sunDirection: uniform(sunDir),
    sunColor: uniform(new THREE2.Color(o.sunColor ?? 14673663)),
    sunCos: uniform(Math.cos((o.sunSize ?? 1.6) * Math.PI / 180)),
    sunGlow: uniform(o.sunGlow ?? 0.35),
    cloudColor: uniform(new THREE2.Color(o.cloudColor ?? 3817808)),
    cloudCover: uniform(o.cloudCover ?? 0.45),
    cloudSpeed: uniform(o.cloudSpeed ?? 0.012),
    cloudScale: uniform(o.cloudScale ?? 1.6),
    storm: uniform(o.storm ?? 0),
    flash: uniform(0),
    time: uniform(0)
  };
  const skyColor = Fn(() => {
    const dir = normalize(positionLocal);
    const h = dir.y;
    const up = pow(clamp(h, 0, 1), 0.45);
    const sky = mix(u.horizon, u.zenith, up);
    const down = smoothstep(0, 0.12, h.negate());
    const base = mix(sky, u.ground, down);
    const cosA = dot(dir, u.sunDirection);
    const disc = smoothstep(u.sunCos, mix(u.sunCos, float(1), 0.35), cosA);
    const halo = pow(max(cosA, 0), 48).mul(u.sunGlow).add(pow(max(cosA, 0), 6).mul(u.sunGlow.mul(0.15)));
    const sunVis = float(1).sub(u.storm.mul(0.85));
    let col = base.add(u.sunColor.mul(disc.add(halo)).mul(sunVis));
    const horizonFade = smoothstep(0.02, 0.25, h);
    const plane = dir.xz.div(h.add(0.18)).mul(u.cloudScale);
    const drift = u.time.mul(u.cloudSpeed);
    const p = vec3(plane.x.add(drift), plane.y.add(drift.mul(0.37)), u.time.mul(4e-3));
    const n = mx_fractal_noise_float(p, 5, 2.03, 0.52, 1).mul(0.5).add(0.5);
    const cover = mix(u.cloudCover, float(1), u.storm.mul(0.6));
    const clouds = smoothstep(float(1).sub(cover), float(1).sub(cover).add(0.35), n).mul(horizonFade);
    const lit = u.cloudColor.mul(float(1).add(u.flash.mul(3.5)));
    col = mix(col, lit, clouds.mul(0.85));
    col = mix(col, col.mul(0.35), u.storm);
    col = col.add(vec3(0.55, 0.6, 0.75).mul(u.flash).mul(clouds.mul(0.7).add(0.2)).mul(smoothstep(-0.1, 0.2, h)));
    return col;
  });
  const material = new THREE2.MeshBasicNodeMaterial();
  material.side = THREE2.BackSide;
  material.depthWrite = false;
  material.fog = false;
  material.colorNode = skyColor();
  material.name = "wfe:sky";
  const geo = new THREE2.SphereGeometry(o.radius ?? 400, 48, 24);
  const mesh = new THREE2.Mesh(geo, material);
  mesh.name = "sky";
  mesh.frustumCulled = false;
  mesh.renderOrder = -1e3;
  const uniforms = u;
  return {
    mesh,
    material,
    uniforms,
    setStorm(v) {
      uniforms.storm.value = Math.max(0, Math.min(1, v));
    },
    flash(v) {
      uniforms.flash.value = Math.max(uniforms.flash.value, v);
    },
    update(elapsed, camera) {
      uniforms.time.value = elapsed;
      if (!camera) return;
      if (camera.isVector3) mesh.position.copy(camera);
      else mesh.position.setFromMatrixPosition(camera.matrixWorld);
      mesh.updateMatrixWorld();
    },
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      material.dispose();
    }
  };
}

export {
  LIGHTSTYLE_PRESETS,
  lightStyleLetter,
  parseLightStyle,
  resolveLightStyle,
  sampleLightStyle,
  LightStyle,
  LightRig,
  createFlashlightCookie,
  FlashlightRig,
  Atmosphere,
  createSkyDome
};
