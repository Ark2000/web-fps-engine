import {
  EntityBus,
  Escalator,
  ObservationWatcher,
  SeamlessLoopSystem
} from "./chunk-NBOI5ZT2.js";
import {
  Atmosphere,
  FlashlightRig,
  LIGHTSTYLE_PRESETS,
  LightRig,
  LightStyle,
  ViewLightMount,
  createFlashlightCookie,
  createReflectorCookie,
  createSkyDome,
  lightStyleLetter,
  parseLightStyle,
  resolveLightStyle,
  sampleLightStyle
} from "./chunk-ZWGQYJYL.js";
import {
  BODY_CAMERA,
  BodyCamera,
  CameraPose,
  CameraRig,
  CameraTransition,
  SequencePlayer,
  Spring,
  ViewModel,
  applyEase,
  bodyCameraInput,
  catmullRom,
  noise1
} from "./chunk-MASIU3N5.js";
import {
  CarryController,
  DetentedDial,
  GripInput,
  GripMemory,
  InteractionSystem,
  Inventory,
  LeverStroke,
  LinearTravel,
  RailStroke,
  gripReach,
  projectTrack
} from "./chunk-BGHDYRTK.js";
import {
  CanvasSurface,
  I18n,
  OverlayManager,
  PerformanceMeter,
  SystemUI,
  clearTextCache,
  containsPoint,
  createUITheme,
  drawBox,
  drawText,
  drawUIGlyph,
  fitText,
  insetRect,
  intersectRects,
  measureTextBlock,
  performanceSetting,
  wrapText
} from "./chunk-CVBNEPE4.js";
import {
  FOOTSTEP_SURFACES,
  MATERIAL_NAMES,
  PROP_KINDS,
  PrefabKit,
  SFX_INFO,
  SFX_PRESETS,
  SoundLibrary,
  TileNoise,
  applyWfeSignature,
  createDoor,
  createLightFixture,
  createMaterialLibrary,
  createProp,
  createSwitch,
  createWeatheringUniforms,
  cylinderGeometry,
  footstepPresetFor,
  generateMaterialPixels,
  generateSfxSamples,
  materialInfo,
  meterUVs
} from "./chunk-AE6DHJGO.js";
import {
  SceneBuilder,
  applyWorldUVs,
  createBrushGeometry
} from "./chunk-64EZBY7S.js";
import {
  MASK_ALL,
  MASK_DOOR,
  MASK_PHYSICS,
  MASK_SIGHT,
  MASK_SOLID,
  SpatialWorld
} from "./chunk-5VSPNCYR.js";
import {
  HALF_PI,
  PI,
  TAU,
  clamp,
  createLcg,
  createRng,
  damp,
  ease,
  mix,
  wrapAngle
} from "./chunk-SDDOPDKJ.js";

// src/core/Engine.ts
import * as THREE from "three/webgpu";

// src/core/Caps.ts
function probeCaps(renderer) {
  const backendObj = renderer.backend;
  const isWebGPU = !!backendObj?.isWebGPUBackend;
  const backend = isWebGPU ? "webgpu" : "webgl2";
  let rendererName = "";
  let hdrFormat = isWebGPU ? "RGBA16F" : "RGBA8";
  let maxSamples = 4;
  let maxTexture = 4096;
  let parallelCompile = isWebGPU;
  let multiDraw = isWebGPU;
  let timerQuery = false;
  if (isWebGPU) {
    const adapter = backendObj?.adapter;
    const device = backendObj?.device;
    const info = device?.adapterInfo ?? adapter?.info;
    if (info) {
      rendererName = [info.vendor, info.architecture, info.description || info.device].filter(Boolean).join(" ");
    }
    if (device?.limits?.maxTextureDimension2D) {
      maxTexture = device.limits.maxTextureDimension2D;
    }
    if (device?.features?.has("timestamp-query")) {
      timerQuery = true;
    }
    if (device?.features?.has("rg11b10ufloat-renderable")) {
      hdrFormat = "R11F_G11F_B10F";
    } else {
      hdrFormat = "RGBA16F";
    }
    maxSamples = 4;
  } else {
    const gl = backendObj?.gl;
    if (gl) {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "") : "";
      const hasFloat = !!gl.getExtension("EXT_color_buffer_float");
      const hasHalfFloat = hasFloat || !!gl.getExtension("EXT_color_buffer_half_float");
      hdrFormat = hasHalfFloat ? "RGBA16F" : "RGBA8";
      maxSamples = Number(gl.getParameter(gl.MAX_SAMPLES)) || 0;
      maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
      parallelCompile = !!gl.getExtension("KHR_parallel_shader_compile");
      multiDraw = !!gl.getExtension("WEBGL_multi_draw");
      timerQuery = !!gl.getExtension("EXT_disjoint_timer_query_webgl2");
    }
  }
  const software = /swiftshader|llvmpipe|software|basic render/i.test(rendererName);
  const integrated = !software && /intel|xe-lpg|uhd|iris|radeon\(tm\) graphics|apple gpu|adreno|mali/i.test(rendererName);
  const touch = typeof matchMedia === "function" && (matchMedia("(pointer: coarse)").matches || typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
  const nav = typeof navigator !== "undefined" ? navigator : void 0;
  const cores = nav?.hardwareConcurrency || 4;
  const memoryGB = nav?.deviceMemory || 8;
  return {
    backend,
    webgpu: isWebGPU,
    webgl2: !isWebGPU,
    compute: isWebGPU,
    hdrFormat,
    maxSamples,
    parallelCompile,
    multiDraw,
    timerQuery,
    software,
    integrated,
    touch,
    cores,
    memoryGB,
    maxTexture,
    rendererName
  };
}

// src/core/Quality.ts
var DEFAULT_TIERS = {
  low: {
    name: "low",
    dpr: 1,
    maxPixels: 921600,
    // 1280x720
    msaa: 0,
    aa: "none",
    bloomLevels: 3,
    ao: "off",
    shadowSize: 1024
  },
  medium: {
    name: "medium",
    dpr: 1.25,
    maxPixels: 1536e3,
    msaa: 0,
    aa: "fxaa",
    bloomLevels: 4,
    ao: "half",
    shadowSize: 1536
  },
  high: {
    name: "high",
    dpr: 1.5,
    maxPixels: 2073600,
    // 1920x1080
    msaa: 4,
    aa: "none",
    bloomLevels: 5,
    ao: "half",
    shadowSize: 2048
  },
  ultra: {
    name: "ultra",
    dpr: 2,
    maxPixels: 3686400,
    // 2560x1440
    msaa: 4,
    aa: "none",
    bloomLevels: 6,
    ao: "full",
    shadowSize: 4096
  }
};
function pickDefaultTier(caps, tiers) {
  const names = Object.keys(tiers);
  const pick = (preferred) => tiers[preferred] ? preferred : names[0];
  if (caps.software || caps.touch) return pick("low");
  if (caps.integrated || caps.cores <= 4 || caps.memoryGB <= 4) return pick("medium");
  return pick("high");
}

// src/core/Stats.ts
var Stats = class {
  cap;
  dtBuf;
  cpuBuf;
  scratch;
  head = 0;
  count = 0;
  hitchCount = 0;
  draws = 0;
  tris = 0;
  current = {
    fps: 0,
    p50: 0,
    p95: 0,
    p99: 0,
    max: 0,
    hitches: 0,
    cpuAvg: 0,
    draws: 0,
    tris: 0,
    samples: 0
  };
  constructor(capacity = 600) {
    this.cap = capacity;
    this.dtBuf = new Float32Array(capacity);
    this.cpuBuf = new Float32Array(capacity);
    this.scratch = new Float32Array(capacity);
  }
  record(dtMs, cpuMs, draws, tris) {
    const i = this.head;
    this.dtBuf[i] = dtMs;
    this.cpuBuf[i] = cpuMs;
    this.head = (i + 1) % this.cap;
    if (this.count < this.cap) this.count++;
    if (dtMs > 33.3) this.hitchCount++;
    this.draws = draws;
    this.tris = tris;
  }
  reset() {
    this.head = 0;
    this.count = 0;
    this.hitchCount = 0;
  }
  /** Compute percentiles over the last `window` frames (default all recorded). */
  snapshot(window2 = this.count) {
    const n = Math.min(this.count, window2);
    const out = this.current;
    out.samples = n;
    out.draws = this.draws;
    out.tris = this.tris;
    out.hitches = this.hitchCount;
    if (n === 0) {
      out.fps = out.p50 = out.p95 = out.p99 = out.max = out.cpuAvg = 0;
      return out;
    }
    let dtSum = 0;
    let cpuSum = 0;
    const cap = this.cap;
    let idx = (this.head - n + cap) % cap;
    for (let k = 0; k < n; k++) {
      const d = this.dtBuf[idx];
      this.scratch[k] = d;
      dtSum += d;
      cpuSum += this.cpuBuf[idx];
      idx = (idx + 1) % cap;
    }
    const view = this.scratch.subarray(0, n);
    view.sort();
    out.fps = dtSum > 0 ? 1e3 * n / dtSum : 0;
    out.p50 = view[Math.floor((n - 1) * 0.5)];
    out.p95 = view[Math.floor((n - 1) * 0.95)];
    out.p99 = view[Math.floor((n - 1) * 0.99)];
    out.max = view[n - 1];
    out.cpuAvg = cpuSum / n;
    return out;
  }
};

// src/core/ContextGuard.ts
var ContextGuard = class {
  canvas;
  handlers = /* @__PURE__ */ new Set();
  onLostInternal;
  onRestoredInternal;
  lost = false;
  constructor(canvas, onLostInternal, onRestoredInternal) {
    this.canvas = canvas;
    this.onLostInternal = onLostInternal;
    this.onRestoredInternal = onRestoredInternal;
    canvas.addEventListener("webglcontextlost", this.handleWebGLLost, false);
    canvas.addEventListener("webglcontextrestored", this.handleWebGLRestored, false);
  }
  get isLost() {
    return this.lost;
  }
  add(h) {
    this.handlers.add(h);
    return () => this.handlers.delete(h);
  }
  /** Programmatically signal a device/context loss (used by WebGPU `renderer.onDeviceLost` and QA). */
  notifyLost(info) {
    if (this.lost) return;
    this.lost = true;
    this.onLostInternal(info);
    for (const h of this.handlers) {
      try {
        h.lost?.(info);
      } catch (err) {
        console.error("[wfe] context lost handler error", err);
      }
    }
  }
  /** Programmatically trigger recovery flow (after WebGPU re-init or WebGL restore). */
  notifyRestored() {
    return this.restoreFlow();
  }
  handleWebGLLost = (e) => {
    e.preventDefault();
    this.notifyLost({ api: "WebGL2", reason: "context-lost", message: "webglcontextlost" });
  };
  handleWebGLRestored = () => {
    void this.restoreFlow();
  };
  async restoreFlow() {
    if (!this.lost) return;
    await new Promise((r) => {
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => r());
      else setTimeout(r, 16);
    });
    this.lost = false;
    try {
      await this.onRestoredInternal();
      for (const h of this.handlers) {
        await h.restored?.();
      }
    } catch (err) {
      console.error("[wfe] context restore error", err);
    }
  }
  dispose() {
    this.canvas.removeEventListener("webglcontextlost", this.handleWebGLLost);
    this.canvas.removeEventListener("webglcontextrestored", this.handleWebGLRestored);
    this.handlers.clear();
  }
};

// src/core/Loop.ts
var Loop = class {
  maxDt;
  fixedStep;
  onFrame;
  rafId = 0;
  running = false;
  lastTs = 0;
  elapsed = 0;
  acc = 0;
  constructor(opts) {
    this.maxDt = opts.maxDt ?? 0.1;
    this.fixedStep = opts.fixedStep ?? 0;
    this.onFrame = opts.onFrame;
  }
  get isRunning() {
    return this.running;
  }
  get time() {
    return this.elapsed;
  }
  start() {
    if (this.running) return;
    this.running = true;
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }
  stop() {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }
  /** Step deterministically (used in headless tests / simulation). */
  step(dt) {
    const clamped = Math.max(1e-4, Math.min(this.maxDt, dt));
    this.elapsed += clamped;
    this.onFrame(clamped, this.elapsed, clamped * 1e3);
  }
  tick = (now4) => {
    if (!this.running) return;
    const rawMs = Math.max(1e-3, now4 - this.lastTs);
    this.lastTs = now4;
    const dt = Math.max(1e-4, Math.min(this.maxDt, rawMs * 1e-3));
    if (this.fixedStep > 0) {
      this.acc += dt;
      const maxSub = 5;
      let sub2 = 0;
      while (this.acc >= this.fixedStep && sub2 < maxSub) {
        this.elapsed += this.fixedStep;
        this.onFrame(this.fixedStep, this.elapsed, rawMs);
        this.acc -= this.fixedStep;
        sub2++;
      }
      if (sub2 === maxSub) this.acc = 0;
    } else {
      this.elapsed += dt;
      this.onFrame(dt, this.elapsed, rawMs);
    }
    if (this.running) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };
};

// src/core/Engine.ts
var Engine = class _Engine {
  canvas;
  renderer;
  caps;
  backend;
  tiers;
  stats = new Stats(600);
  marks = /* @__PURE__ */ new Map();
  contextGuard;
  _tier;
  systems = [];
  tierListeners = /* @__PURE__ */ new Set();
  loop;
  pauseReasons = /* @__PURE__ */ new Set();
  pauseOnHidden;
  disposed = false;
  constructor(canvas, renderer, caps, tiers, initialTier, opts) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.caps = caps;
    this.backend = caps.backend;
    this.tiers = tiers;
    this._tier = initialTier;
    this.pauseOnHidden = opts.pauseOnHidden ?? true;
    this.loop = new Loop({
      maxDt: opts.maxDt ?? 0.1,
      fixedStep: opts.fixedStep ?? 0,
      onFrame: this.onFrame
    });
    this.contextGuard = new ContextGuard(
      canvas,
      () => {
        this.pause("context-lost");
      },
      async () => {
        for (let i = 0; i < this.systems.length; i++) {
          await this.systems[i].restore?.();
        }
        this.resume("context-lost");
      }
    );
    renderer.onDeviceLost = (info) => {
      this.contextGuard.notifyLost(info);
    };
    if (typeof window !== "undefined") {
      window.addEventListener("resize", this.handleResize);
    }
    if (this.pauseOnHidden && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibility);
    }
  }
  static async create(opts) {
    const renderer = new THREE.WebGPURenderer({
      canvas: opts.canvas,
      alpha: false,
      antialias: opts.antialias ?? false,
      powerPreference: opts.powerPreference ?? "high-performance",
      forceWebGL: opts.forceWebGL ?? false,
      samples: opts.samples ?? 0
    });
    await renderer.init();
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.info.autoReset = false;
    const caps = probeCaps(renderer);
    const tiers = opts.tiers ?? DEFAULT_TIERS;
    const picked = (opts.tier && tiers[opts.tier] ? opts.tier : void 0) ?? opts.pickTier?.(caps) ?? pickDefaultTier(caps, tiers);
    const initialTier = tiers[picked] ?? Object.values(tiers)[0];
    const engine = new _Engine(opts.canvas, renderer, caps, tiers, initialTier, opts);
    engine.mark("engine-created");
    return engine;
  }
  get tier() {
    return this._tier;
  }
  get isPaused() {
    return this.pauseReasons.size > 0;
  }
  add(sys) {
    this.systems.push(sys);
    return this;
  }
  remove(sys) {
    const i = this.systems.indexOf(sys);
    if (i >= 0) this.systems.splice(i, 1);
  }
  start() {
    if (this.disposed) return;
    this.loop.start();
  }
  stop() {
    this.loop.stop();
  }
  pause(reason = "user") {
    this.pauseReasons.add(reason);
    this.loop.stop();
  }
  resume(reason = "user") {
    this.pauseReasons.delete(reason);
    if (this.pauseReasons.size === 0 && !this.disposed && !this.contextGuard.isLost) {
      this.loop.start();
    }
  }
  step(dt) {
    this.loop.step(dt);
  }
  setTier(name) {
    const next = this.tiers[name];
    if (!next || next === this._tier) return;
    this._tier = next;
    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].onTier?.(next);
    }
    for (const cb of this.tierListeners) cb(next);
  }
  onTierChange(cb) {
    this.tierListeners.add(cb);
    return () => this.tierListeners.delete(cb);
  }
  onContext(h) {
    return this.contextGuard.add(h);
  }
  async compile(scene, camera) {
    this.mark("compile-start");
    await this.renderer.compileAsync(scene, camera);
    this.mark("compile-end");
  }
  /**
   * Simulate or recover from a WebGPU device loss cleanly without page reload.
   * Used by `wfe qa contextloss` on WebGPU and by applications handling GPU resets.
   */
  async simulateDeviceLoss(durationMs = 200) {
    this.contextGuard.notifyLost({ api: this.backend === "webgpu" ? "WebGPU" : "WebGL2", reason: "simulated" });
    await new Promise((r) => setTimeout(r, durationMs));
    await this.contextGuard.notifyRestored();
  }
  mark(name) {
    const t = performance.now();
    this.marks.set(name, t);
    try {
      performance.mark("wfe:" + name);
    } catch {
    }
  }
  onFrame = (dt, elapsed, rawDtMs) => {
    const cpuStart = performance.now();
    this.renderer.info.reset();
    const list = this.systems;
    for (let i = 0; i < list.length; i++) list[i].update?.(dt, elapsed);
    for (let i = 0; i < list.length; i++) list[i].late?.(dt, elapsed);
    for (let i = 0; i < list.length; i++) list[i].render?.(dt, elapsed);
    const cpuMs = performance.now() - cpuStart;
    const renderInfo = this.renderer.info.render;
    const calls = renderInfo.drawCalls ?? renderInfo.calls ?? 0;
    const tris = renderInfo.triangles ?? 0;
    this.stats.record(rawDtMs, cpuMs, calls, tris);
  };
  handleResize = () => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].resize?.(w, h);
    }
  };
  handleVisibility = () => {
    if (document.hidden) this.pause("hidden");
    else this.resume("hidden");
  };
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this.handleResize);
    }
    if (this.pauseOnHidden && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibility);
    }
    for (let i = this.systems.length - 1; i >= 0; i--) {
      this.systems[i].dispose?.();
    }
    this.systems.length = 0;
    this.contextGuard.dispose();
    this.renderer.dispose();
  }
};

// src/core/scratch.ts
import * as THREE2 from "three/webgpu";
var scratch = {
  v0: new THREE2.Vector3(),
  v1: new THREE2.Vector3(),
  v2: new THREE2.Vector3(),
  v3: new THREE2.Vector3(),
  v4: new THREE2.Vector3(),
  v2a: new THREE2.Vector2(),
  m3a: new THREE2.Matrix3(),
  m3b: new THREE2.Matrix3(),
  m4a: new THREE2.Matrix4(),
  m4b: new THREE2.Matrix4(),
  q0: new THREE2.Quaternion(),
  euler: new THREE2.Euler(0, 0, 0, "YXZ"),
  sphere: new THREE2.Sphere(),
  box: new THREE2.Box3(),
  frustum: new THREE2.Frustum()
};

// src/render/RenderPipeline.ts
import * as THREE5 from "three/webgpu";
import { pass, uniform as uniform3, screenUV, vec4 as vec44, float as float4, clamp as clamp5 } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";

// src/render/FastBloomNode.ts
import * as THREE3 from "three/webgpu";
import {
  Fn,
  nodeObject,
  passTexture,
  texture,
  uniform,
  uv,
  vec2,
  vec4,
  float,
  max,
  mix as mix2,
  smoothstep,
  luminance,
  context
} from "three/tsl";
var _quad = new THREE3.QuadMesh(void 0);
var _size = new THREE3.Vector2();
var _rendererState;
var FastBloomNode = class extends THREE3.Node {
  static get type() {
    return "FastBloomNode";
  }
  inputNode;
  strength;
  radius;
  threshold;
  smoothWidth;
  exposure = uniform(1);
  enabled = true;
  ready = false;
  prefilter;
  quarterTexel = uniform(new THREE3.Vector2());
  _levels;
  _resolutionScale;
  _targets = [];
  _upTargets = [];
  _highPassMat = null;
  _downMats = [];
  _upMats = [];
  _downTexels = [];
  _upTexels = [];
  _blurMat = null;
  _blurTexel = null;
  _textureOutput;
  constructor(inputNode, opts = {}) {
    super("vec4");
    this.inputNode = inputNode;
    this.prefilter = !!opts.prefilter && typeof inputNode.sample === "function";
    this._levels = Math.max(1, Math.min(4, Math.round(opts.levels ?? 2)));
    this._resolutionScale = Math.max(0.125, Math.min(0.5, opts.resolutionScale ?? 0.25));
    this.strength = uniform(opts.strength ?? 1);
    this.radius = uniform(opts.radius ?? 0.65);
    this.threshold = uniform(opts.threshold ?? 0.75);
    this.smoothWidth = uniform(opts.smoothWidth ?? 0.15);
    const mkRT = (name) => {
      const rt = new THREE3.RenderTarget(1, 1, {
        depthBuffer: false,
        type: THREE3.HalfFloatType,
        minFilter: THREE3.LinearFilter,
        magFilter: THREE3.LinearFilter
      });
      rt.texture.name = name;
      rt.texture.generateMipmaps = false;
      return rt;
    };
    for (let i = 0; i < this._levels; i++) {
      this._targets.push(mkRT(`WfeFastBloom.down${i}`));
    }
    if (this._levels === 1) {
      this._upTargets.push(mkRT("WfeFastBloom.blurA"));
      this._upTargets.push(mkRT("WfeFastBloom.blurB"));
      this._textureOutput = passTexture(this, this._upTargets[1].texture);
    } else {
      for (let i = 0; i < this._levels - 1; i++) {
        this._upTargets.push(mkRT(`WfeFastBloom.up${i}`));
      }
      this._textureOutput = passTexture(this, this._upTargets[0].texture);
    }
    ;
    this.updateBeforeType = "frame";
  }
  get levels() {
    return this._levels;
  }
  getTextureNode() {
    return this._textureOutput;
  }
  setResolutionScale(scale) {
    this._resolutionScale = Math.max(0.125, Math.min(0.5, scale));
    return this;
  }
  setSize(width2, height2) {
    let w = Math.max(2, Math.floor(width2 * this._resolutionScale));
    let h = Math.max(2, Math.floor(height2 * this._resolutionScale));
    this.quarterTexel.value.set(0.25 / w, 0.25 / h);
    for (let i = 0; i < this._levels; i++) {
      const rt = this._targets[i];
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
      if (this._downTexels[i]) this._downTexels[i].value.set(1 / w, 1 / h);
      if (i < this._upTargets.length) {
        const ut = this._upTargets[i];
        if (ut.width !== w || ut.height !== h) ut.setSize(w, h);
      }
      if (this._upTexels[i]) this._upTexels[i].value.set(1 / w, 1 / h);
      w = Math.max(2, Math.floor(w / 2));
      h = Math.max(2, Math.floor(h / 2));
    }
    if (this._levels === 1) {
      const rw = this._targets[0].width;
      const rh = this._targets[0].height;
      for (const ut of this._upTargets) {
        if (ut.width !== rw || ut.height !== rh) ut.setSize(rw, rh);
      }
      if (this._blurTexel) this._blurTexel.value.set(1 / rw, 1 / rh);
    }
  }
  updateBefore(frame) {
    if (!this.enabled && this.ready) return;
    const { renderer } = frame;
    _rendererState = THREE3.RendererUtils.resetRendererState(renderer, _rendererState);
    const size = renderer.getDrawingBufferSize(_size);
    this.setSize(size.width, size.height);
    renderer.setRenderTarget(this._targets[0]);
    _quad.material = this._highPassMat;
    _quad.name = "FastBloom [HighPass]";
    _quad.render(renderer);
    if (this._levels === 1) {
      const matA = this._downMats[0];
      renderer.setRenderTarget(this._upTargets[0]);
      _quad.material = matA;
      _quad.name = "FastBloom [Kawase 0]";
      _quad.render(renderer);
      renderer.setRenderTarget(this._upTargets[1]);
      _quad.material = this._blurMat;
      _quad.name = "FastBloom [Kawase 1]";
      _quad.render(renderer);
    } else {
      for (let i = 1; i < this._levels; i++) {
        renderer.setRenderTarget(this._targets[i]);
        _quad.material = this._downMats[i - 1];
        _quad.name = `FastBloom [Down ${i}]`;
        _quad.render(renderer);
      }
      for (let i = this._levels - 2; i >= 0; i--) {
        renderer.setRenderTarget(this._upTargets[i]);
        _quad.material = this._upMats[i];
        _quad.name = `FastBloom [Up ${i}]`;
        _quad.render(renderer);
      }
    }
    THREE3.RendererUtils.restoreRendererState(renderer, _rendererState);
    this.ready = true;
    return void 0;
  }
  setup(builder) {
    const sharedContext = context(builder.getSharedContext());
    if (!this._highPassMat) {
      const m = new THREE3.NodeMaterial();
      m.name = "WfeFastBloom_HighPass";
      m.contextNode = sharedContext;
      m.fragmentNode = Fn(() => {
        const end = this.threshold.add(max(this.smoothWidth, float(1e-3)));
        const extract = (col) => {
          const lum = luminance(col.rgb).mul(this.exposure);
          const soft = smoothstep(this.threshold, end, lum);
          return col.rgb.mul(soft).div(float(1).add(lum.mul(0.25)));
        };
        if (!this.prefilter) return vec4(extract(this.inputNode), float(1));
        const a = this.quarterTexel;
        const b = vec2(a.x, a.y.negate());
        const tap = (st) => extract(this.inputNode.sample(st));
        const sum = tap(uv().add(a)).add(tap(uv().sub(a))).add(tap(uv().add(b))).add(tap(uv().sub(b)));
        return vec4(sum.mul(0.25), float(1));
      })();
      m.needsUpdate = true;
      this._highPassMat = m;
    }
    const makeKawase = (srcTex, texelUniform, spread, name, mulStrength = false) => {
      const m = new THREE3.NodeMaterial();
      m.name = name;
      m.fragmentNode = Fn(() => {
        const st = uv();
        const o = texelUniform.mul(this.radius.add(float(spread)));
        const c = texture(srcTex, st).rgb.mul(4);
        const d1 = texture(srcTex, st.add(vec2(o.x, o.y))).rgb;
        const d2 = texture(srcTex, st.add(vec2(o.x.negate(), o.y))).rgb;
        const d3 = texture(srcTex, st.add(vec2(o.x, o.y.negate()))).rgb;
        const d4 = texture(srcTex, st.add(vec2(o.x.negate(), o.y.negate()))).rgb;
        let sum = c.add(d1).add(d2).add(d3).add(d4).mul(0.125);
        if (mulStrength) sum = sum.mul(this.strength);
        return vec4(sum, float(1));
      })();
      m.needsUpdate = true;
      return m;
    };
    if (this._levels === 1) {
      if (!this._downMats.length) {
        const u0 = uniform(new THREE3.Vector2(1 / 320, 1 / 180));
        this._downTexels = [u0];
        this._blurTexel = u0;
        this._downMats.push(makeKawase(this._targets[0].texture, u0, 0.5, "WfeFastBloom_Kawase0", false));
        this._blurMat = makeKawase(this._upTargets[0].texture, u0, 1.5, "WfeFastBloom_Kawase1", true);
      }
    } else if (!this._downMats.length) {
      for (let i = 0; i < this._levels; i++) {
        this._downTexels.push(uniform(new THREE3.Vector2(1 / 320, 1 / 180)));
        this._upTexels.push(uniform(new THREE3.Vector2(1 / 320, 1 / 180)));
      }
      for (let i = 1; i < this._levels; i++) {
        this._downMats.push(
          makeKawase(this._targets[i - 1].texture, this._downTexels[i - 1], 0.5, `WfeFastBloom_Down${i}`, false)
        );
      }
      for (let i = this._levels - 2; i >= 0; i--) {
        const lowerTex = i === this._levels - 2 ? this._targets[i + 1].texture : this._upTargets[i + 1].texture;
        const baseTex = this._targets[i].texture;
        const uTexel = this._upTexels[i + 1];
        const isFinal = i === 0;
        const m = new THREE3.NodeMaterial();
        m.name = `WfeFastBloom_Up${i}`;
        m.fragmentNode = Fn(() => {
          const st = uv();
          const o = uTexel.mul(this.radius.add(float(0.85)));
          const h1 = texture(lowerTex, st.add(vec2(o.x.negate(), float(0)))).rgb;
          const h2 = texture(lowerTex, st.add(vec2(o.x, float(0)))).rgb;
          const v1 = texture(lowerTex, st.add(vec2(float(0), o.y.negate()))).rgb;
          const v2 = texture(lowerTex, st.add(vec2(float(0), o.y))).rgb;
          const d1 = texture(lowerTex, st.add(vec2(o.x.negate(), o.y.negate()))).rgb.mul(2);
          const d2 = texture(lowerTex, st.add(vec2(o.x, o.y.negate()))).rgb.mul(2);
          const d3 = texture(lowerTex, st.add(vec2(o.x.negate(), o.y))).rgb.mul(2);
          const d4 = texture(lowerTex, st.add(vec2(o.x, o.y))).rgb.mul(2);
          const up = h1.add(h2).add(v1).add(v2).add(d1).add(d2).add(d3).add(d4).div(12);
          const base = texture(baseTex, st).rgb;
          let out = mix2(base, up, float(0.62)).add(up.mul(0.35));
          if (isFinal) out = out.mul(this.strength);
          return vec4(out, float(1));
        })();
        m.needsUpdate = true;
        this._upMats[i] = m;
      }
    }
    return this._textureOutput;
  }
  dispose() {
    for (const rt of this._targets) rt.dispose();
    for (const rt of this._upTargets) rt.dispose();
    this._highPassMat?.dispose();
    this._blurMat?.dispose();
    for (const m of this._downMats) m.dispose();
    for (const m of this._upMats) m?.dispose();
    super.dispose();
  }
};
var fastBloom = (inputNode, opts) => nodeObject(new FastBloomNode(nodeObject(inputNode), opts));

// src/render/RenderPipeline.ts
import { fxaa } from "three/addons/tsl/display/FXAANode.js";
import { ao as gtao } from "three/addons/tsl/display/GTAONode.js";

// src/render/DynamicResolution.ts
var DynamicResolution = class {
  enabled;
  targetMs;
  steps;
  windowSize;
  hysteresisSec;
  stepIdx;
  elapsed = 0;
  fastWindows = 0;
  constructor(opts = {}) {
    this.enabled = opts.enabled ?? true;
    this.targetMs = opts.targetMs ?? 16.7;
    this.steps = opts.steps ?? [0.5, 0.625, 0.75, 0.875, 1];
    this.windowSize = opts.window ?? 120;
    this.hysteresisSec = opts.hysteresisSec ?? 2;
    this.stepIdx = this.steps.length - 1;
  }
  get scale() {
    return this.steps[this.stepIdx];
  }
  reset() {
    this.stepIdx = this.steps.length - 1;
    this.elapsed = 0;
    this.fastWindows = 0;
  }
  /** Returns true when scale changed and render targets should resize. */
  update(dt, stats) {
    if (!this.enabled || dt <= 0 || dt > 0.5) return false;
    this.elapsed += dt;
    if (this.elapsed < this.hysteresisSec) return false;
    this.elapsed = 0;
    const snap = stats.snapshot(this.windowSize);
    if (snap.samples < 30) return false;
    if (snap.p95 > this.targetMs * 1.18 && this.stepIdx > 0) {
      this.stepIdx--;
      this.fastWindows = 0;
      return true;
    }
    if (snap.p95 < this.targetMs * 0.78 && this.stepIdx < this.steps.length - 1) {
      this.fastWindows++;
      if (this.fastWindows >= 2) {
        this.stepIdx++;
        this.fastWindows = 0;
        return true;
      }
    } else {
      this.fastWindows = 0;
    }
    return false;
  }
};

// src/render/AutoExposure.ts
var clamp2 = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
var bounded = (v, fallback, lo, hi) => Number.isFinite(v) ? clamp2(v, lo, hi) : fallback;
var empty = { luminance: 0, highlights: 0, p90: 0, p99: 0, peak: 0, coverage: 0 };
function measureLuminance(values) {
  const stops = new Float32Array(values.length);
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v) && v > 0) stops[count++] = Math.log2(v);
  }
  if (!count || count < values.length * 0.05) return null;
  const sorted = stops.subarray(0, count).sort();
  const mean = (start, end) => {
    const lo = Math.floor(start * count);
    const hi = Math.ceil(end * count);
    let sum = 0;
    for (let i = lo; i < hi; i++) sum += sorted[i];
    return 2 ** (sum / (hi - lo));
  };
  const percentile = (p) => 2 ** sorted[Math.ceil(count * p) - 1];
  return {
    luminance: mean(0.15, 0.85),
    highlights: mean(0.75, 0.95),
    p90: percentile(0.9),
    p99: percentile(0.99),
    peak: percentile(1),
    coverage: count / values.length
  };
}
var AutoExposure = class {
  options;
  active;
  paused = false;
  locked = false;
  reduced;
  ev = 0;
  goal = 0;
  reading = empty;
  samples = 0;
  nextRead = 0;
  pending = false;
  error = null;
  generation = 0;
  constructor(config = true) {
    const o = typeof config === "object" ? config : {};
    this.options = Object.freeze({
      key: bounded(o.key, 0.12, 1e-6, 16),
      response: bounded(o.response, 0.6, 0, 1),
      minMultiplier: bounded(o.minMultiplier, 0.4, 1 / 64, 1),
      maxMultiplier: bounded(o.maxMultiplier, 4, 1, 64),
      darkHalfLife: bounded(o.darkHalfLife, 1.4, 0.02, 30),
      brightHalfLife: bounded(o.brightHalfLife, 0.23, 0.02, 30),
      highlightLimit: bounded(o.highlightLimit, 0.85, 0.01, 100),
      deadBand: bounded(o.deadBand, 0.05, 0, 1),
      meterHz: bounded(o.meterHz, 10, 1, 30),
      centerWeight: bounded(o.centerWeight, 0, 0, 0.6),
      foregroundDistance: bounded(o.foregroundDistance, 0, 0, 1e3),
      reducedFlash: o.reducedFlash ?? false
    });
    this.active = config !== false;
    this.reduced = this.options.reducedFlash;
  }
  get multiplier() {
    return 2 ** this.ev;
  }
  get enabled() {
    return this.active;
  }
  get running() {
    return this.active && !this.paused && !this.locked;
  }
  get needsSample() {
    return this.running && !this.pending && this.nextRead <= 1e-8;
  }
  /** Invalidate outstanding GPU work without jumping to another exposure. */
  invalidate() {
    this.generation++;
    this.nextRead = 0;
    this.goal = this.ev;
  }
  /** Reset history, keeping the current on/off, lock and pause modes. */
  reset(multiplier = 1) {
    this.ev = this.active ? this.toEV(multiplier) : 0;
    this.invalidate();
    this.reading = empty;
    this.samples = 0;
    this.error = null;
  }
  toEV(multiplier) {
    return Math.log2(bounded(multiplier, 1, this.options.minMultiplier, this.options.maxMultiplier));
  }
  /** Switching off restores manual exposure immediately, including any player compensation. */
  setEnabled(enabled) {
    if (this.active === enabled) return;
    this.active = enabled;
    this.locked = false;
    this.reset();
  }
  setPaused(paused) {
    if (paused === this.paused) return;
    this.paused = paused;
    this.invalidate();
  }
  setReducedFlash(reduced) {
    if (reduced === this.reduced) return;
    this.reduced = reduced;
    this.invalidate();
  }
  /** Use lock(1) for equal-exposure A/B captures, or lock() to hold the current gain. */
  lock(multiplier) {
    this.locked = true;
    if (multiplier !== void 0 && this.active) this.ev = this.toEV(multiplier);
    this.invalidate();
  }
  unlock() {
    if (!this.locked) return;
    this.locked = false;
    this.invalidate();
  }
  /** Feed linear luminances directly, e.g. from a custom meter or deterministic test. */
  meter(values) {
    if (!this.running) return;
    const reading = measureLuminance(values);
    this.error = null;
    this.reading = reading ?? empty;
    if (!reading) {
      this.goal = this.ev;
      return;
    }
    this.samples++;
    const o = this.options;
    const middle = o.response * Math.log2(o.key / reading.luminance);
    const headroom = Math.log2(o.highlightLimit / reading.highlights);
    const desired = middle - 0.65 * Math.max(0, middle - headroom);
    const limit = this.reduced ? Math.min(o.maxMultiplier, 1.6) : o.maxMultiplier;
    const next = clamp2(desired, Math.log2(o.minMultiplier), Math.log2(limit));
    if (Math.abs(next - this.goal) >= o.deadBand) this.goal = next;
  }
  /** Advance once per rendered frame. Ignore discontinuities instead of integrating a pause. */
  update(dt) {
    if (!this.running || !(dt > 0)) return;
    if (dt > 0.25) {
      this.invalidate();
      return;
    }
    this.nextRead -= dt;
    const half = this.goal > this.ev ? this.options.darkHalfLife : this.options.brightHalfLife * (this.reduced ? 0.55 : 1);
    this.ev += (this.goal - this.ev) * (1 - 2 ** (-dt / half));
  }
  /** Issue at most one transfer at a time. Never wait on the rendering path. */
  async capture(read) {
    if (!this.needsSample) return;
    const generation = this.generation;
    this.pending = true;
    this.nextRead = 1 / this.options.meterHz;
    try {
      const values = await read();
      if (generation === this.generation) this.meter(values);
    } catch (err) {
      if (generation === this.generation) {
        this.error = err instanceof Error ? err.message : String(err);
        this.nextRead = 2;
        this.goal = 0;
      }
    } finally {
      this.pending = false;
    }
  }
  snapshot() {
    return {
      ...this.reading,
      enabled: this.active,
      paused: this.paused,
      locked: this.locked,
      reducedFlash: this.reduced,
      multiplier: this.multiplier,
      target: 2 ** this.goal,
      ev: this.ev,
      samples: this.samples,
      pending: this.pending,
      error: this.error
    };
  }
};

// src/render/ExposureMeter.ts
import * as THREE4 from "three/webgpu";
import { Fn as Fn2, clamp as clamp3, dot, float as float2, floor, log2, max as max2, texture as texture2, uniform as uniform2, uv as uv2, vec2 as vec22, vec3, vec4 as vec42 } from "three/tsl";
var width = 32;
var height = 18;
var floorEV = -20;
var rangeEV = 36;
var ExposureMeter = class {
  constructor(source, foregroundDistance, centerWeight) {
    this.foregroundDistance = foregroundDistance;
    this.target.texture.name = "WfeExposure.logLuminance";
    this.material.name = this.quad.name = "WfeExposure [Meter]";
    this.material.depthTest = this.material.depthWrite = false;
    const color = texture2(source.texture);
    const depth = source.depthTexture && foregroundDistance > 0 ? texture2(source.depthTexture) : null;
    this.material.fragmentNode = Fn2(() => {
      const sample = (grid) => {
        const d = grid.sub(0.5);
        const st = centerWeight > 0 ? d.mul(d.mul(d).mul(4 * centerWeight).add(1 - centerWeight)).add(0.5) : grid;
        const light = dot(color.sample(st).rgb, vec3(0.2126, 0.7152, 0.0722));
        const ev = log2(max2(light, float2(2 ** floorEV)));
        const normalized = clamp3(ev.sub(floorEV).div(rangeEV), 0, 1);
        const code = floor(normalized.mul(65534).add(1.5));
        const high = floor(code.div(256));
        const bytes = vec22(high, code.sub(high.mul(256))).div(255);
        let valid = light.greaterThan(0);
        if (depth) {
          valid = valid.and(st.y.lessThan(0.5).or(depth.sample(st).r.greaterThanEqual(this.depthCut)));
        }
        return valid.select(bytes, vec22(0));
      };
      const offset = vec22(0.25 / width, 0.25 / height);
      return vec42(sample(uv2().sub(offset)), sample(uv2().add(offset)));
    })();
  }
  foregroundDistance;
  target = new THREE4.RenderTarget(width, height, {
    type: THREE4.UnsignedByteType,
    depthBuffer: false,
    minFilter: THREE4.NearestFilter,
    magFilter: THREE4.NearestFilter,
    generateMipmaps: false
  });
  material = new THREE4.NodeMaterial();
  quad = new THREE4.QuadMesh(this.material);
  depthCut = uniform2(0);
  values = new Float32Array(width * height * 2);
  state;
  async read(renderer, camera) {
    const { near, far } = camera;
    const distance = Math.max(near, this.foregroundDistance);
    this.depthCut.value = far * (distance - near) / (distance * (far - near));
    this.state = THREE4.RendererUtils.resetRendererState(renderer, this.state);
    try {
      renderer.setRenderTarget(this.target);
      this.quad.render(renderer);
    } finally {
      THREE4.RendererUtils.restoreRendererState(renderer, this.state);
    }
    const data = await renderer.readRenderTargetPixelsAsync(this.target, 0, 0, width, height);
    if (!(data instanceof Uint8Array) || data.length !== this.values.length * 2) {
      throw new Error("Exposure meter requires packed RGBA8 readback");
    }
    for (let i = 0; i < this.values.length; i++) {
      const code = data[i * 2] * 256 + data[i * 2 + 1];
      this.values[i] = code === 0 ? 0 : 2 ** (floorEV + (code - 1) * rangeEV / 65534);
    }
    return this.values;
  }
  dispose() {
    this.material.dispose();
    this.target.dispose();
  }
};

// src/render/chunks/tsl.ts
import {
  Fn as Fn3,
  float as float3,
  vec2 as vec23,
  vec3 as vec32,
  vec4 as vec43,
  dot as dot2,
  fract,
  sin,
  clamp as clamp4,
  pow,
  mix as mix3,
  smoothstep as smoothstep2,
  max as max3,
  length,
  sub,
  mul,
  add
} from "three/tsl";
var acesFilm = Fn3(([col]) => {
  const x = max3(col, vec32(0));
  const a = x.mul(x.mul(2.51).add(0.03));
  const b = x.mul(x.mul(2.43).add(0.59)).add(0.14);
  return clamp4(a.div(b), 0, 1);
});
var linearToSrgb = Fn3(([col]) => {
  const c = clamp4(col, 0, 1);
  const lo = c.mul(12.92);
  const hi = pow(c, vec32(1 / 2.4)).mul(1.055).sub(0.055);
  return mix3(lo, hi, smoothstep2(31308e-7, 31309e-7, c));
});
var hash12 = Fn3(([p]) => {
  const h = dot2(p, vec23(127.1, 311.7));
  return fract(sin(h).mul(43758.5453123));
});
var triangularDither = Fn3(([uvNode, timeNode]) => {
  const seed = uvNode.mul(vec23(1920, 1080)).add(fract(timeNode.mul(13.37)).mul(97));
  const r1 = hash12(seed);
  const r2 = hash12(seed.add(vec23(17.13, 31.7)));
  return r1.add(r2).sub(1).div(255);
});
var filmGrain = Fn3(([uvNode, timeNode, amount]) => {
  const seed = uvNode.mul(vec23(1280, 720)).add(fract(timeNode.mul(24)).mul(vec23(137, 293)));
  const n = hash12(seed).sub(0.5);
  return n.mul(amount);
});
var vignette = Fn3(([uvNode, strength, softness]) => {
  const d = length(sub(uvNode, vec23(0.5, 0.5)));
  const v = smoothstep2(float3(0.85), max3(float3(0.1), float3(0.85).sub(softness)), d);
  return mix3(float3(1).sub(strength), float3(1), v);
});
var wfeOpticalGrade = Fn3(([col, warmth, contrast]) => {
  const luma = dot2(col, vec32(0.2126, 0.7152, 0.0722));
  const shadowTint = vec32(0.95, 0.99, 1.05);
  const highTint = mix3(vec32(1, 1, 1), vec32(1.05, 1.01, 0.94), warmth);
  const graded = col.mul(mix3(shadowTint, highTint, smoothstep2(0.14, 0.78, luma)));
  const contrasted = mix3(graded, graded.mul(graded).mul(float3(3).sub(graded.mul(2))), contrast);
  return clamp4(contrasted, 0, 1);
});
function buildDefaultGradeNode(ctx) {
  return Fn3(() => {
    const aoFactor = mix3(float3(1), clamp4(ctx.ao, 0, 1), ctx.aoStrength);
    const halationBloom = ctx.bloom.rgb.mul(vec32(1.04, 0.99, 0.94));
    const hdr = add(mul(ctx.color.rgb, aoFactor), mul(halationBloom, ctx.bloomStrength)).mul(ctx.exposure);
    const mapped = acesFilm(hdr);
    const graded = wfeOpticalGrade(mapped, ctx.warmth, ctx.contrast);
    const vig = vignette(ctx.uv, ctx.vignetteStrength, float3(0.55));
    const gr = filmGrain(ctx.uv, ctx.time, ctx.grainStrength);
    const srgb = linearToSrgb(clamp4(graded.mul(vig).add(gr), 0, 1));
    const dithered = clamp4(srgb.add(triangularDither(ctx.uv, ctx.time)), 0, 1);
    return vec43(dithered, float3(1));
  })();
}

// src/render/RenderPipeline.ts
var RenderPipeline2 = class {
  engine;
  scene;
  camera;
  pipeline;
  dynRes;
  autoExposure;
  uniforms;
  gradeBuilder;
  bloomCfg;
  aoCfg;
  gradeExposure = uniform3(1);
  exposureAwareBloom;
  meter = null;
  lastElapsed;
  scenePass;
  bloomNode = null;
  aoNode = null;
  width = 1;
  height = 1;
  cssWidth = 1;
  cssHeight = 1;
  userScale = 1;
  constructor(engine, opts) {
    this.engine = engine;
    this.scene = opts.scene;
    this.camera = opts.camera;
    this.bloomCfg = opts.bloom === void 0 ? {} : opts.bloom;
    this.aoCfg = opts.ao === void 0 ? {} : opts.ao;
    this.autoExposure = new AutoExposure(opts.autoExposure ?? false);
    this.exposureAwareBloom = this.bloomCfg !== false && (this.bloomCfg.exposureAware ?? this.autoExposure.enabled);
    this.gradeExposure.value = opts.exposure ?? 1;
    this.gradeBuilder = opts.gradeNode ?? ((ctx) => buildDefaultGradeNode(ctx));
    this.dynRes = opts.dynamicResolution === false ? null : new DynamicResolution(opts.dynamicResolution);
    const bloomOn = this.bloomCfg !== false && engine.tier.bloomLevels > 0;
    const aoOn = this.aoCfg !== false && engine.tier.ao !== "off";
    this.uniforms = {
      pixel: uniform3(new THREE5.Vector2(1 / 1280, 1 / 720)),
      time: uniform3(0),
      near: uniform3(this.camera.near),
      far: uniform3(this.camera.far),
      bloomStrength: uniform3(bloomOn ? typeof this.bloomCfg === "object" ? this.bloomCfg.strength ?? 0.35 : 0.35 : 0),
      aoStrength: uniform3(aoOn ? 1 : 0),
      exposure: uniform3(opts.exposure ?? 1),
      vignetteStrength: uniform3(opts.vignette ?? 0.28),
      grainStrength: uniform3(opts.grain ?? 0.018),
      warmth: uniform3(opts.warmth ?? 0.35),
      contrast: uniform3(opts.contrast ?? 0.12)
    };
    this.pipeline = new THREE5.RenderPipeline(engine.renderer);
    this.pipeline.outputColorTransform = false;
    this.rebuildGraph(engine.tier);
    const w = typeof window !== "undefined" ? window.innerWidth : 1280;
    const h = typeof window !== "undefined" ? window.innerHeight : 720;
    this.resize(w, h);
  }
  get renderWidth() {
    return this.width;
  }
  get effectiveExposure() {
    return this.uniforms.exposure.value * this.autoExposure.multiplier;
  }
  get renderHeight() {
    return this.height;
  }
  setUserScale(scale) {
    this.userScale = Math.max(0.5, Math.min(1.5, scale));
    this.resize(this.cssWidth, this.cssHeight);
  }
  /** Rebuild the TSL post-processing node graph for a given quality tier. */
  rebuildGraph(tier) {
    this.releaseGraph();
    this.scenePass = pass(this.scene, this.camera);
    const sceneColor = this.scenePass.getTextureNode("output");
    const sceneDepth = this.scenePass.getTextureNode("depth");
    const viewDistance = this.scenePass.getViewZNode().negate();
    const linearDepth = this.scenePass.getLinearDepthNode();
    const useBloom = this.bloomCfg !== false && tier.bloomLevels > 0;
    let bloomOut = vec44(0, 0, 0, 0);
    if (useBloom) {
      const cfg = typeof this.bloomCfg === "object" ? this.bloomCfg : {};
      const strength = cfg.strength ?? 0.35;
      const radius = cfg.radius ?? 0.45;
      const threshold = cfg.threshold ?? 0.9;
      const useCinema = cfg.mode === "cinema" || cfg.mode === void 0 && tier.bloomLevels >= 4;
      if (useCinema) {
        this.bloomNode = bloom(sceneColor, 1, radius, threshold);
        if (cfg.smoothWidth !== void 0 && this.bloomNode.smoothWidth) {
          this.bloomNode.smoothWidth.value = cfg.smoothWidth;
        }
      } else {
        this.bloomNode = fastBloom(sceneColor, {
          strength: 1,
          radius,
          threshold,
          smoothWidth: cfg.smoothWidth ?? 0.15,
          levels: cfg.levels ?? tier.bloomLevels,
          resolutionScale: cfg.resolutionScale ?? 0.25,
          prefilter: this.exposureAwareBloom
        });
      }
      this.uniforms.bloomStrength.value = strength;
      bloomOut = this.bloomNode;
    } else {
      this.bloomNode = null;
      this.uniforms.bloomStrength.value = 0;
    }
    const useAO = this.aoCfg !== false && tier.ao !== "off";
    let aoOut = float4(1);
    if (useAO) {
      const cfg = typeof this.aoCfg === "object" ? this.aoCfg : {};
      this.aoNode = gtao(sceneDepth, null, this.camera);
      this.aoNode.resolutionScale = cfg.resolutionScale ?? (tier.ao === "full" ? 1 : 0.5);
      if (cfg.radius !== void 0) this.aoNode.radius.value = cfg.radius;
      if (cfg.distanceExponent !== void 0) this.aoNode.distanceExponent.value = cfg.distanceExponent;
      if (cfg.thickness !== void 0) this.aoNode.thickness.value = cfg.thickness;
      if (cfg.scale !== void 0) this.aoNode.scale.value = cfg.scale;
      if (cfg.samples !== void 0) this.aoNode.samples.value = cfg.samples;
      else this.aoNode.samples.value = tier.ao === "full" ? 12 : 8;
      this.uniforms.aoStrength.value = 1;
      aoOut = clamp5(this.aoNode.getTextureNode().r, 0, 1);
    } else {
      this.aoNode = null;
      this.uniforms.aoStrength.value = 0;
    }
    const bloomTexture = this.bloomNode?.getTextureNode();
    const aoTexture = this.aoNode?.getTextureNode();
    const ctx = {
      color: sceneColor,
      depth: sceneDepth,
      viewDistance,
      linearDepth,
      bloom: bloomOut,
      ao: aoOut,
      uv: screenUV,
      pixel: this.uniforms.pixel,
      time: this.uniforms.time,
      near: this.uniforms.near,
      far: this.uniforms.far,
      bloomStrength: this.uniforms.bloomStrength,
      aoStrength: this.uniforms.aoStrength,
      exposure: this.gradeExposure,
      vignetteStrength: this.uniforms.vignetteStrength,
      grainStrength: this.uniforms.grainStrength,
      warmth: this.uniforms.warmth,
      contrast: this.uniforms.contrast,
      sampleAt: (uv5) => {
        const depth = sceneDepth.sample(uv5).r;
        const near = this.uniforms.near;
        const far = this.uniforms.far;
        return {
          color: sceneColor.sample(uv5),
          depth,
          viewDistance: near.mul(far).div(far.sub(depth.mul(far.sub(near)))),
          bloom: bloomTexture ? bloomTexture.sample(uv5) : bloomOut,
          ao: aoTexture ? clamp5(aoTexture.sample(uv5).r, 0, 1) : aoOut
        };
      },
      scenePass: this.scenePass
    };
    const graded = this.gradeBuilder(ctx);
    this.pipeline.outputNode = tier.aa === "fxaa" ? fxaa(graded) : graded;
    this.pipeline.needsUpdate = true;
  }
  onTier(tier) {
    this.rebuildGraph(tier);
    this.dynRes?.reset();
    this.resize(this.cssWidth, this.cssHeight);
  }
  resize(cssWidth, cssHeight) {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    const tier = this.engine.tier;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const capScale = Math.sqrt(tier.maxPixels / (this.cssWidth * this.cssHeight));
    const dynScale = this.dynRes ? this.dynRes.scale : 1;
    const ratio = Math.min(dpr, tier.dpr, capScale) * this.userScale * dynScale;
    const w = Math.max(160, Math.round(this.cssWidth * ratio));
    const h = Math.max(90, Math.round(this.cssHeight * ratio));
    this.width = w;
    this.height = h;
    this.engine.renderer.setPixelRatio(1);
    this.engine.renderer.setSize(w, h, false);
    this.camera.aspect = this.cssWidth / this.cssHeight;
    this.camera.updateProjectionMatrix();
    this.uniforms.pixel.value.set(1 / w, 1 / h);
    this.uniforms.near.value = this.camera.near;
    this.uniforms.far.value = this.camera.far;
  }
  render(dt, elapsed) {
    if (this.dynRes?.update(dt, this.engine.stats)) {
      this.resize(this.cssWidth, this.cssHeight);
    }
    this.uniforms.time.value = elapsed ?? 0;
    this.uniforms.near.value = this.camera.near;
    this.uniforms.far.value = this.camera.far;
    const advance = elapsed === void 0 || elapsed !== this.lastElapsed;
    if (elapsed !== void 0 && this.lastElapsed !== void 0 && (elapsed < this.lastElapsed || elapsed - this.lastElapsed > 0.35)) this.autoExposure.invalidate();
    this.lastElapsed = elapsed;
    if (advance && !this.engine.isPaused) this.autoExposure.update(dt);
    this.gradeExposure.value = this.effectiveExposure;
    if (this.bloomNode && this.bloomCfg) {
      const gain = Math.max(1e-4, this.gradeExposure.value);
      if (this.bloomNode instanceof FastBloomNode) {
        this.bloomNode.enabled = this.uniforms.bloomStrength.value !== 0;
        if (this.exposureAwareBloom) this.bloomNode.exposure.value = gain;
      } else if (this.exposureAwareBloom) {
        this.bloomNode.threshold.value = (this.bloomCfg.threshold ?? 0.9) / gain;
        this.bloomNode.smoothWidth.value = (this.bloomCfg.smoothWidth ?? 0.15) / gain;
      }
    }
    this.pipeline.render();
    if (advance && !this.engine.isPaused && this.autoExposure.needsSample) {
      void this.autoExposure.capture(() => {
        const { foregroundDistance, centerWeight } = this.autoExposure.options;
        this.meter ??= new ExposureMeter(this.scenePass.renderTarget, foregroundDistance, centerWeight);
        return this.meter.read(this.engine.renderer, this.camera);
      });
    }
  }
  releaseGraph() {
    this.autoExposure.invalidate();
    this.meter?.dispose();
    this.meter = null;
    this.bloomNode?.dispose();
    this.aoNode?.dispose();
    this.scenePass?.dispose();
  }
  dispose() {
    this.releaseGraph();
    this.pipeline.dispose();
  }
};

// src/render/PlanarReflection.ts
import * as THREE6 from "three/webgpu";
import {
  Fn as Fn4,
  texture as texture3,
  uniform as uniform4,
  screenUV as screenUV2,
  vec2 as vec25,
  vec3 as vec34,
  float as float5,
  clamp as clamp6,
  max as max4,
  pow as pow2,
  dot as dot3,
  normalize,
  normalWorld,
  positionWorld,
  cameraPosition
} from "three/tsl";
var PlanarReflection = class {
  target;
  camera;
  planeY;
  resolutionScale;
  updateEvery;
  excludeObjects;
  enabled = true;
  _planeY;
  _frame = 0;
  _width = 256;
  _height = 144;
  _savedVis = [];
  constructor(opts = {}) {
    this._planeY = opts.planeY ?? 0;
    this.planeY = uniform4(this._planeY);
    this.resolutionScale = Math.max(0.15, Math.min(0.75, opts.resolutionScale ?? 0.35));
    this.updateEvery = Math.max(1, Math.round(opts.updateEvery ?? 1));
    this.excludeObjects = opts.excludeObjects ? [...opts.excludeObjects] : [];
    this.target = new THREE6.RenderTarget(this._width, this._height, {
      minFilter: THREE6.LinearFilter,
      magFilter: THREE6.LinearFilter,
      depthBuffer: true,
      type: THREE6.UnsignedByteType
    });
    this.target.texture.name = "WfePlanarReflection";
    this.target.texture.generateMipmaps = false;
    this.camera = new THREE6.PerspectiveCamera(65, 16 / 9, 0.08, 120);
  }
  get texture() {
    return this.target.texture;
  }
  setPlaneY(y) {
    this._planeY = y;
    this.planeY.value = y;
  }
  exclude(...objects) {
    for (const o of objects) {
      if (!this.excludeObjects.includes(o)) this.excludeObjects.push(o);
    }
    return this;
  }
  resize(mainWidth, mainHeight) {
    const w = Math.max(64, Math.round(mainWidth * this.resolutionScale));
    const h = Math.max(36, Math.round(mainHeight * this.resolutionScale));
    if (w !== this._width || h !== this._height) {
      this._width = w;
      this._height = h;
      this.target.setSize(w, h);
    }
  }
  /**
   * Render the mirrored scene into `this.target` before the main scene pass.
   * Safe for WebGPU because excluded floor meshes are hidden during the render pass.
   */
  render(renderer, scene, mainCamera) {
    if (!this.enabled) return false;
    if (mainCamera.position.y <= this._planeY + 0.02) return false;
    if (this._frame++ % this.updateEvery !== 0) return false;
    const cam = this.camera;
    cam.fov = mainCamera.fov;
    cam.aspect = mainCamera.aspect;
    cam.near = mainCamera.near;
    cam.far = mainCamera.far;
    cam.updateProjectionMatrix();
    cam.position.copy(mainCamera.position);
    cam.position.y = 2 * this._planeY - mainCamera.position.y;
    const fwd = new THREE6.Vector3(0, 0, -1).applyQuaternion(mainCamera.quaternion);
    const up = new THREE6.Vector3(0, 1, 0).applyQuaternion(mainCamera.quaternion);
    fwd.y = -fwd.y;
    up.y = -up.y;
    cam.up.copy(up);
    cam.lookAt(cam.position.x + fwd.x, cam.position.y + fwd.y, cam.position.z + fwd.z);
    cam.updateMatrixWorld();
    const ex = this.excludeObjects;
    this._savedVis.length = ex.length;
    for (let i = 0; i < ex.length; i++) {
      this._savedVis[i] = ex[i].visible;
      ex[i].visible = false;
    }
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget);
    for (let i = 0; i < ex.length; i++) {
      ex[i].visible = this._savedVis[i];
    }
    return true;
  }
  dispose() {
    this.target.dispose();
  }
};
function planarReflectionNode(reflection, opts = {}) {
  const uStrength = uniform4(opts.strength ?? 0.42);
  const uPower = uniform4(opts.fresnelPower ?? 3.2);
  const uDistort = uniform4(opts.distortion ?? 4e-3);
  const tint = opts.tint ?? [0.95, 0.96, 1];
  return Fn4(() => {
    const viewDir = normalize(cameraPosition.sub(positionWorld));
    const ndv = clamp6(dot3(normalize(normalWorld), viewDir), 0, 1);
    const fresnel = pow2(float5(1).sub(ndv), uPower).mul(0.85).add(0.15);
    const wobble = vec25(
      positionWorld.x.mul(1.7).sin().mul(uDistort),
      positionWorld.z.mul(1.9).cos().mul(uDistort)
    );
    const ruv = clamp6(vec25(screenUV2.x, float5(1).sub(screenUV2.y)).add(wobble), vec25(2e-3), vec25(0.998));
    const refl = texture3(reflection.texture, ruv).rgb;
    const fadeDist = clamp6(float5(1).sub(cameraPosition.sub(positionWorld).length().div(42)), 0, 1);
    return refl.mul(vec34(tint[0], tint[1], tint[2])).mul(fresnel).mul(uStrength).mul(max4(fadeDist, float5(0.15)));
  })();
}

// src/render/LiveMonitor.ts
import * as THREE7 from "three/webgpu";
import {
  Fn as Fn5,
  texture as texture4,
  uniform as uniform5,
  uv as uv3,
  vec2 as vec26,
  vec3 as vec35,
  vec4 as vec45,
  float as float6,
  sin as sin2,
  fract as fract2,
  dot as dot4,
  clamp as clamp7,
  smoothstep as smoothstep3
} from "three/tsl";
var LiveMonitor = class {
  target;
  camera;
  excludeObjects;
  enabled = true;
  fps;
  accum = 999;
  savedVis = [];
  constructor(opts = {}) {
    const w = Math.max(32, Math.round(opts.width ?? 320));
    const h = Math.max(32, Math.round(opts.height ?? 180));
    this.fps = Math.max(1, opts.fps ?? 15);
    this.excludeObjects = opts.excludeObjects ? [...opts.excludeObjects] : [];
    this.target = new THREE7.RenderTarget(w, h, {
      minFilter: THREE7.LinearFilter,
      magFilter: THREE7.LinearFilter,
      depthBuffer: true,
      type: THREE7.UnsignedByteType
    });
    this.target.texture.name = "WfeLiveMonitor";
    this.target.texture.generateMipmaps = false;
    this.camera = new THREE7.PerspectiveCamera(opts.fov ?? 58, w / h, opts.near ?? 0.1, opts.far ?? 60);
  }
  get texture() {
    return this.target.texture;
  }
  setPose(pos, lookAt) {
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    this.camera.updateMatrixWorld();
    return this;
  }
  exclude(...objects) {
    for (const o of objects) {
      if (!this.excludeObjects.includes(o)) this.excludeObjects.push(o);
    }
    return this;
  }
  /** Render if the monitor's refresh interval has elapsed. Returns true when updated. */
  update(renderer, scene, dt, force = false) {
    if (!this.enabled) return false;
    this.accum += Math.max(0, dt);
    const interval = 1 / this.fps;
    if (!force && this.accum < interval) return false;
    this.accum = 0;
    const ex = this.excludeObjects;
    this.savedVis.length = ex.length;
    for (let i = 0; i < ex.length; i++) {
      this.savedVis[i] = ex[i].visible;
      ex[i].visible = false;
    }
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(prev);
    for (let i = 0; i < ex.length; i++) {
      ex[i].visible = this.savedVis[i];
    }
    return true;
  }
  dispose() {
    this.target.dispose();
  }
};
var PoseHistory = class {
  buf;
  head = 0;
  count = 0;
  constructor(capacity = 240) {
    const cap = Math.max(8, capacity);
    this.buf = Array.from({ length: cap }, () => ({ time: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }));
  }
  push(time, x, y, z, yaw, pitch) {
    const s = this.buf[this.head];
    s.time = time;
    s.x = x;
    s.y = y;
    s.z = z;
    s.yaw = yaw;
    s.pitch = pitch;
    this.head = (this.head + 1) % this.buf.length;
    if (this.count < this.buf.length) this.count++;
  }
  /** Sample the recorded pose `delaySec` seconds ago (clamped to oldest sample). */
  sample(now4, delaySec, out) {
    if (this.count === 0) return null;
    const target = now4 - Math.max(0, delaySec);
    const cap = this.buf.length;
    let best = this.buf[(this.head - 1 + cap) % cap];
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - 1 - i + cap) % cap;
      const s = this.buf[idx];
      best = s;
      if (s.time <= target) break;
    }
    if (out) {
      out.time = best.time;
      out.x = best.x;
      out.y = best.y;
      out.z = best.z;
      out.yaw = best.yaw;
      out.pitch = best.pitch;
      return out;
    }
    return { ...best };
  }
  clear() {
    this.head = 0;
    this.count = 0;
  }
};
function createMonitorMaterial(monitor, opts = {}) {
  const uTime = opts.time ?? uniform5(0);
  const uScan = uniform5(opts.scanlines ?? 0.16);
  const uStatic = uniform5(opts.staticAmount ?? 0.06);
  const uBright = uniform5(opts.brightness ?? 1.25);
  const scanCount = opts.scanlineCount ?? 140;
  const tint = opts.tint ?? [0.88, 0.97, 0.94];
  const mat = new THREE7.MeshBasicNodeMaterial({ fog: false });
  mat.colorNode = Fn5(() => {
    const st = uv3();
    const base = texture4(monitor.texture, st).rgb;
    const scan = sin2(st.y.mul(float6(scanCount * Math.PI * 2))).mul(0.5).add(0.5);
    const scanMul = float6(1).sub(uScan.mul(scan));
    const snow = fract2(sin2(dot4(st.mul(vec26(240, 140)).add(uTime.mul(19)), vec26(12.9898, 78.233))).mul(43758.5453));
    const vig = clamp7(
      smoothstep3(0, 0.08, st.x).mul(smoothstep3(0, 0.08, float6(1).sub(st.x))).mul(smoothstep3(0, 0.08, st.y)).mul(smoothstep3(0, 0.08, float6(1).sub(st.y))),
      0.35,
      1
    );
    const col = base.mul(vec35(tint[0], tint[1], tint[2])).mul(scanMul).add(vec35(snow.sub(0.5).mul(uStatic))).mul(uBright).mul(vig);
    return vec45(clamp7(col, 0, 3), float6(1));
  })();
  return { material: mat, time: uTime, staticAmount: uStatic, brightness: uBright };
}

// src/render/InstancePool.ts
import * as THREE8 from "three/webgpu";
var InstancePool = class {
  mesh;
  geometry;
  material;
  baseCenter = new THREE8.Vector3();
  baseRadius;
  dynamic;
  capacity;
  count = 0;
  nextHandle = 0;
  matrices;
  // 16 floats per slot
  spheres;
  // 4 floats (cx, cy, cz, r) per slot
  visible;
  // 1 byte per slot
  slotToHandle;
  handleToSlot;
  freeHandles = [];
  dirtyAll = true;
  dirtyMin = 0;
  dirtyMax = -1;
  lastCullHash = -1;
  lastVisibleCount = -1;
  constructor(geometry, material, opts = {}) {
    this.geometry = geometry;
    this.material = material;
    this.dynamic = opts.dynamic ?? false;
    this.capacity = Math.max(8, opts.capacity ?? 64);
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (geometry.boundingSphere) {
      this.baseCenter.copy(geometry.boundingSphere.center);
      this.baseRadius = opts.radius ?? geometry.boundingSphere.radius;
    } else {
      this.baseRadius = opts.radius ?? 1;
    }
    this.matrices = new Float32Array(this.capacity * 16);
    this.spheres = new Float32Array(this.capacity * 4);
    this.visible = new Uint8Array(this.capacity);
    this.slotToHandle = new Uint32Array(this.capacity);
    this.handleToSlot = new Int32Array(this.capacity).fill(-1);
    this.mesh = new THREE8.InstancedMesh(geometry, material, this.capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = opts.castShadow ?? true;
    this.mesh.receiveShadow = opts.receiveShadow ?? true;
    if (this.dynamic) {
      this.mesh.instanceMatrix.setUsage(THREE8.DynamicDrawUsage);
    }
  }
  get size() {
    return this.count;
  }
  grow() {
    const nextCap = this.capacity * 2;
    const m = new Float32Array(nextCap * 16);
    m.set(this.matrices);
    this.matrices = m;
    const s = new Float32Array(nextCap * 4);
    s.set(this.spheres);
    this.spheres = s;
    const v = new Uint8Array(nextCap);
    v.set(this.visible);
    this.visible = v;
    const s2h = new Uint32Array(nextCap);
    s2h.set(this.slotToHandle);
    this.slotToHandle = s2h;
    const h2s = new Int32Array(nextCap).fill(-1);
    h2s.set(this.handleToSlot);
    this.handleToSlot = h2s;
    const gpuArr = new Float32Array(nextCap * 16);
    gpuArr.set(this.mesh.instanceMatrix.array);
    const nextAttr = new THREE8.InstancedBufferAttribute(gpuArr, 16);
    if (this.dynamic) nextAttr.setUsage(THREE8.DynamicDrawUsage);
    this.mesh.instanceMatrix = nextAttr;
    this.capacity = nextCap;
    this.dirtyAll = true;
    this.lastCullHash = -1;
  }
  writeSphere(slot, m) {
    const e = m.elements;
    const sx = Math.hypot(e[0], e[1], e[2]);
    const sy = Math.hypot(e[4], e[5], e[6]);
    const sz = Math.hypot(e[8], e[9], e[10]);
    const maxScale = sx > sy ? sx > sz ? sx : sz : sy > sz ? sy : sz;
    const bx = this.baseCenter.x;
    const by = this.baseCenter.y;
    const bz = this.baseCenter.z;
    const off = slot * 4;
    this.spheres[off] = e[0] * bx + e[4] * by + e[8] * bz + e[12];
    this.spheres[off + 1] = e[1] * bx + e[5] * by + e[9] * bz + e[13];
    this.spheres[off + 2] = e[2] * bx + e[6] * by + e[10] * bz + e[14];
    this.spheres[off + 3] = this.baseRadius * maxScale;
  }
  add(matrix, visible = true) {
    if (this.count >= this.capacity) this.grow();
    const handle = this.freeHandles.length > 0 ? this.freeHandles.pop() : this.nextHandle++;
    if (handle >= this.handleToSlot.length) this.grow();
    const slot = this.count++;
    this.handleToSlot[handle] = slot;
    this.slotToHandle[slot] = handle;
    this.visible[slot] = visible ? 1 : 0;
    this.matrices.set(matrix.elements, slot * 16);
    this.writeSphere(slot, matrix);
    this.markDirty(slot);
    return handle;
  }
  set(handle, matrix) {
    const slot = this.handleToSlot[handle];
    if (slot < 0) return;
    this.matrices.set(matrix.elements, slot * 16);
    this.writeSphere(slot, matrix);
    this.markDirty(slot);
  }
  setTRS(handle, pos, quat, scale) {
    scratch.m4a.compose(pos, quat, scale);
    this.set(handle, scratch.m4a);
  }
  setVisible(handle, on) {
    const slot = this.handleToSlot[handle];
    if (slot < 0) return;
    const next = on ? 1 : 0;
    if (this.visible[slot] === next) return;
    this.visible[slot] = next;
    this.dirtyAll = true;
    this.lastCullHash = -1;
  }
  remove(handle) {
    const slot = this.handleToSlot[handle];
    if (slot < 0) return;
    const last = --this.count;
    if (slot !== last) {
      const movedHandle = this.slotToHandle[last];
      this.matrices.copyWithin(slot * 16, last * 16, last * 16 + 16);
      this.spheres.copyWithin(slot * 4, last * 4, last * 4 + 4);
      this.visible[slot] = this.visible[last];
      this.slotToHandle[slot] = movedHandle;
      this.handleToSlot[movedHandle] = slot;
    }
    this.handleToSlot[handle] = -1;
    this.freeHandles.push(handle);
    this.dirtyAll = true;
    this.lastCullHash = -1;
  }
  markDirty(slot) {
    if (this.dirtyMax < 0) {
      this.dirtyMin = slot;
      this.dirtyMax = slot;
    } else {
      if (slot < this.dirtyMin) this.dirtyMin = slot;
      if (slot > this.dirtyMax) this.dirtyMax = slot;
    }
  }
  /**
   * Compact all visible instances passing ANY of the provided frustums into GPU instanceMatrix.
   * Pass `forceAll = true` when rendering a static shadow map that needs off-camera casters.
   */
  cull(frustums, forceAll = false) {
    const n = this.count;
    if (n === 0) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      return 0;
    }
    const dst = this.mesh.instanceMatrix.array;
    const mats = this.matrices;
    const spheres = this.spheres;
    const vis = this.visible;
    const sphere = scratch.sphere;
    const fCount = frustums.length;
    let outCount = 0;
    let hash = 2166136261 >>> 0;
    if (forceAll && !this.dirtyAll && this.lastVisibleCount === n && this.dirtyMax >= 0) {
      const start = this.dirtyMin * 16;
      const end = (this.dirtyMax + 1) * 16;
      dst.set(mats.subarray(start, end), start);
      this.mesh.instanceMatrix.clearUpdateRanges();
      this.mesh.instanceMatrix.addUpdateRange(start, end - start);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.dirtyMin = 0;
      this.dirtyMax = -1;
      return n;
    }
    const hadMatrixMutation = this.dirtyAll || this.dirtyMax >= 0;
    let writeOffset = 0;
    for (let i = 0; i < n; i++) {
      if (!vis[i]) continue;
      let keep = forceAll || fCount === 0;
      if (!keep) {
        const sOff = i * 4;
        sphere.center.set(spheres[sOff], spheres[sOff + 1], spheres[sOff + 2]);
        sphere.radius = spheres[sOff + 3];
        for (let f = 0; f < fCount; f++) {
          if (frustums[f].intersectsSphere(sphere)) {
            keep = true;
            break;
          }
        }
      }
      if (keep) {
        hash = Math.imul(hash ^ i, 16777619) >>> 0;
        if (hadMatrixMutation || hash !== this.lastCullHash || outCount >= this.lastVisibleCount) {
          dst.set(mats.subarray(i * 16, i * 16 + 16), writeOffset);
        }
        writeOffset += 16;
        outCount++;
      }
    }
    const changed = hadMatrixMutation || hash !== this.lastCullHash || outCount !== this.lastVisibleCount;
    if (changed) {
      if (!hadMatrixMutation && outCount > 0) {
        let w = 0;
        for (let i = 0; i < n; i++) {
          if (!vis[i]) continue;
          let keep = forceAll || fCount === 0;
          if (!keep) {
            const sOff = i * 4;
            sphere.center.set(spheres[sOff], spheres[sOff + 1], spheres[sOff + 2]);
            sphere.radius = spheres[sOff + 3];
            for (let f = 0; f < fCount; f++) {
              if (frustums[f].intersectsSphere(sphere)) {
                keep = true;
                break;
              }
            }
          }
          if (keep) {
            dst.set(mats.subarray(i * 16, i * 16 + 16), w);
            w += 16;
          }
        }
      }
      this.mesh.count = outCount;
      this.mesh.visible = outCount > 0;
      if (outCount > 0) {
        this.mesh.instanceMatrix.clearUpdateRanges();
        this.mesh.instanceMatrix.addUpdateRange(0, outCount * 16);
        this.mesh.instanceMatrix.needsUpdate = true;
      }
      this.lastCullHash = hash;
      this.lastVisibleCount = outCount;
      this.dirtyAll = false;
      this.dirtyMin = 0;
      this.dirtyMax = -1;
    }
    return outCount;
  }
  dispose() {
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
};

// src/render/Particles.ts
import * as THREE9 from "three/webgpu";
import { uv as uv4, length as length2, smoothstep as smoothstep4, float as float7, vec4 as vec46, uniform as uniform6, color as tslColor } from "three/tsl";
var _m4 = new THREE9.Matrix4();
var _pos = new THREE9.Vector3();
var _quat = new THREE9.Quaternion();
var _scale = new THREE9.Vector3();
var ParticlePool = class {
  mesh;
  /** Alias kept for ergonomics when adding to a scene (`scene.add(pool.points)`). */
  points;
  pos;
  vel;
  life;
  count;
  size;
  floorY;
  next = 0;
  alive = 0;
  constructor(opts) {
    this.count = opts.count;
    this.size = opts.size;
    this.floorY = opts.floorY ?? 0.02;
    this.pos = new Float32Array(opts.count * 3).fill(-999);
    this.vel = new Float32Array(opts.count * 3);
    this.life = new Float32Array(opts.count);
    const geo = new THREE9.PlaneGeometry(1, 1);
    const mat = new THREE9.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE9.AdditiveBlending
    });
    const col = new THREE9.Color(opts.color);
    if (opts.glow && opts.glow !== 1) col.multiplyScalar(opts.glow);
    const uColor = uniform6(col);
    const uOpacity = uniform6(opts.opacity ?? 1);
    if (opts.map) {
      mat.map = opts.map;
      mat.colorNode = tslColor(col);
      mat.opacityNode = uOpacity;
    } else {
      const dist = length2(uv4().sub(0.5));
      const disc = float7(1).sub(smoothstep4(0.08, 0.5, dist));
      mat.colorNode = vec46(uColor, disc.mul(uOpacity));
    }
    this.mesh = new THREE9.InstancedMesh(geo, mat, opts.count);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE9.DynamicDrawUsage);
    this.points = this.mesh;
  }
  emit(x, y, z, n, spread, up, out, span) {
    const pos = this.pos;
    const vel = this.vel;
    const life = this.life;
    const cap = this.count;
    for (let k = 0; k < n; k++) {
      const i = this.next++ % cap;
      const j = i * 3;
      pos[j] = x + (Math.random() - 0.5) * spread;
      pos[j + 1] = y;
      pos[j + 2] = z + (Math.random() - 0.5) * spread;
      vel[j] = (Math.random() - 0.5) * out;
      vel[j + 1] = (Math.random() - 0.3) * up;
      vel[j + 2] = (Math.random() - 0.5) * out;
      life[i] = span * (0.5 + Math.random() * 0.8);
    }
    this.alive = cap;
    this.syncInstances();
  }
  update(dt, gravity, drag) {
    if (this.alive === 0) return;
    let live = 0;
    const keep = Math.exp(-drag * dt);
    const pos = this.pos;
    const vel = this.vel;
    const life = this.life;
    const floor2 = this.floorY;
    const cap = this.count;
    for (let i = 0; i < cap; i++) {
      if (life[i] <= 0) continue;
      const j = i * 3;
      life[i] -= dt;
      if (life[i] <= 0) {
        pos[j + 1] = -999;
        continue;
      }
      live++;
      vel[j + 1] -= gravity * dt;
      vel[j] *= keep;
      vel[j + 1] *= keep;
      vel[j + 2] *= keep;
      pos[j] += vel[j] * dt;
      pos[j + 1] += vel[j + 1] * dt;
      pos[j + 2] += vel[j + 2] * dt;
      if (pos[j + 1] < floor2) {
        pos[j + 1] = floor2;
        vel[j + 1] *= -0.3;
        vel[j] *= 0.5;
        vel[j + 2] *= 0.5;
      }
    }
    this.alive = live;
    this.syncInstances();
  }
  syncInstances() {
    const pos = this.pos;
    const life = this.life;
    const cap = this.count;
    const s = this.size;
    let out = 0;
    _quat.identity();
    _scale.set(s, s, s);
    for (let i = 0; i < cap; i++) {
      if (life[i] <= 0) continue;
      const j = i * 3;
      _pos.set(pos[j], pos[j + 1], pos[j + 2]);
      _m4.compose(_pos, _quat, _scale);
      this.mesh.setMatrixAt(out++, _m4);
    }
    this.mesh.count = out;
    this.mesh.visible = out > 0;
    if (out > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
};

// src/world/FirstPersonController.ts
var FirstPersonController = class {
  world;
  tune;
  state;
  strideDist = 0;
  kick = 0;
  constructor(world, tune = {}) {
    this.world = world;
    this.tune = {
      eye: tune.eye ?? 1.6,
      crouchEye: tune.crouchEye ?? 1.04,
      radius: tune.radius ?? 0.23,
      walkSpeed: tune.walkSpeed ?? 2.3,
      sprintSpeed: tune.sprintSpeed ?? 3.7,
      crouchSpeed: tune.crouchSpeed ?? 1.1,
      zoomSpeed: tune.zoomSpeed ?? 1.32,
      accel: tune.accel ?? 16,
      bobAmp: tune.bobAmp ?? 0.02,
      stepLength: tune.stepLength ?? 0.8,
      crouchStepLength: tune.crouchStepLength ?? 0.57,
      fov: tune.fov ?? 67,
      sprintFov: tune.sprintFov ?? 71,
      zoomFov: tune.zoomFov ?? 42,
      minPitch: tune.minPitch ?? -1.46,
      maxPitch: tune.maxPitch ?? 1.44,
      mask: tune.mask ?? MASK_SOLID
    };
    this.state = {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      eyeHeight: this.tune.eye,
      moving: false,
      sprint: false,
      crouch: false,
      step: false,
      pace: 0,
      bob: 0,
      fov: this.tune.fov
    };
  }
  update(dt, input) {
    const s = this.state;
    const t = this.tune;
    s.yaw -= input.lookDx;
    s.pitch = clamp(s.pitch - input.lookDy, t.minPitch, t.maxPitch);
    const fx = input.right;
    const fz = -input.forward;
    const mag = Math.hypot(fx, fz);
    const inv = mag > 1 ? 1 / mag : 1;
    s.crouch = input.crouch;
    s.sprint = !s.crouch && !input.zoom && input.sprint && mag > 0.05;
    const speed = s.crouch ? t.crouchSpeed : input.zoom ? t.zoomSpeed : s.sprint ? t.sprintSpeed : t.walkSpeed;
    const cos = Math.cos(s.yaw);
    const sin3 = Math.sin(s.yaw);
    const targetVx = (fx * cos + fz * sin3) * inv * speed;
    const targetVz = (fz * cos - fx * sin3) * inv * speed;
    s.vx = damp(s.vx, targetVx, t.accel, dt);
    s.vz = damp(s.vz, targetVz, t.accel, dt);
    const oldX = s.x;
    const oldZ = s.z;
    this.world.move(s, s.vx * dt, s.vz * dt, t.radius, s.eyeHeight + 0.14, t.mask);
    const moved = Math.hypot(s.x - oldX, s.z - oldZ);
    s.moving = moved > 5e-4;
    s.eyeHeight = damp(s.eyeHeight, s.crouch ? t.crouchEye : t.eye, 13.5, dt);
    const targetBob = clamp(moved / Math.max(dt, 1e-3) / t.walkSpeed, 0, 1.35);
    s.bob = damp(s.bob, targetBob, 9, dt);
    s.pace += moved * (s.crouch ? 5.4 : s.sprint ? 4.3 : 4.6);
    const stepLen = s.crouch ? t.crouchStepLength : t.stepLength;
    this.strideDist += moved;
    if (this.strideDist >= stepLen) {
      this.strideDist %= stepLen;
      s.step = true;
      this.kick = s.sprint ? 1.2 : s.crouch ? 0.3 : 0.9;
    } else {
      s.step = false;
    }
    this.kick *= Math.exp(-dt * 10);
    const targetFov = input.zoom ? t.zoomFov : s.sprint && s.moving ? t.sprintFov : t.fov;
    s.fov = damp(s.fov, targetFov, 10, dt);
  }
  applyCamera(cam, motionScale = 1, shake = 0) {
    const s = this.state;
    const bob = s.bob * motionScale;
    const sway = s.sprint ? 1.35 : s.crouch ? 0.45 : 1;
    const q = shake * motionScale * 0.014;
    cam.position.set(
      s.x + (q ? (Math.random() - 0.5) * q : 0),
      s.y + s.eyeHeight + Math.sin(s.pace * 2) * this.tune.bobAmp * bob * sway - this.kick * 6e-3 * motionScale,
      s.z + (q ? (Math.random() - 0.5) * q : 0)
    );
    cam.rotation.set(s.pitch + Math.sin(s.pace * 2 + 0.7) * 3e-3 * bob, s.yaw, 0, "YXZ");
    if (Math.abs(cam.fov - s.fov) > 0.01) {
      cam.fov = s.fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }
  snapshot() {
    const s = this.state;
    return [s.x, s.y, s.z, s.yaw, s.pitch];
  }
  restore(a) {
    const s = this.state;
    s.x = a[0] ?? 0;
    s.y = a[1] ?? 0;
    s.z = a[2] ?? 0;
    s.yaw = a[3] ?? 0;
    s.pitch = a[4] ?? 0;
    s.vx = 0;
    s.vz = 0;
    s.bob = 0;
    s.step = false;
    this.strideDist = 0;
    this.kick = 0;
  }
};

// src/assets/AssetManager.ts
import * as THREE10 from "three/webgpu";

// src/assets/payload.ts
var MANIFEST_SELECTOR = 'script[type="application/wfe-manifest"]';
var ASSET_TYPE = "application/wfe-asset";
var EMPTY_MANIFEST = { v: 1, assets: {} };
var DECODE_WORKER_SRC = `"use strict";
self.onmessage = function (e) {
  var d = e.data, u8;
  try {
    if (typeof Uint8Array.fromBase64 === "function") {
      u8 = Uint8Array.fromBase64(d.s);
    } else {
      var bin = atob(d.s.replace(/[\\t\\n\\f\\r ]+/g, "")), n = bin.length;
      u8 = new Uint8Array(n);
      for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
    }
    self.postMessage({ id: d.id, buf: u8.buffer }, [u8.buffer]);
  } catch (err) {
    self.postMessage({ id: d.id, error: String(err) });
  }
};`;
function b64Len(bytes) {
  return Math.ceil(bytes / 3) * 4;
}
var now = typeof performance !== "undefined" && typeof performance.now === "function" ? () => performance.now() : () => Date.now();
var yieldToLoop = () => new Promise((r) => setTimeout(r, 0));
async function decodeBase64Sliced(text, sliceMs = 8) {
  const s = /[\t\n\f\r ]/.test(text) ? text.replace(/[\t\n\f\r ]+/g, "") : text;
  const fromB64 = Uint8Array.fromBase64;
  if (typeof fromB64 === "function" && s.length < 1 << 20) {
    const u = fromB64(s);
    return u.buffer.byteLength === u.byteLength ? u.buffer : u.slice().buffer;
  }
  let pad = 0;
  if (s.endsWith("==")) pad = 2;
  else if (s.endsWith("=")) pad = 1;
  const out = new Uint8Array(s.length / 4 * 3 - pad);
  const CHUNK = 1 << 16;
  let o = 0;
  let t0 = now();
  for (let i = 0; i < s.length; i += CHUNK) {
    const bin = atob(s.slice(i, i + CHUNK));
    const n = bin.length;
    for (let j = 0; j < n; j++) out[o++] = bin.charCodeAt(j);
    if (now() - t0 > sliceMs) {
      await yieldToLoop();
      t0 = now();
    }
  }
  return out.buffer;
}
var Payload = class {
  manifest;
  doc;
  useWorker;
  sliceMs;
  blobs = /* @__PURE__ */ new Map();
  inflight = /* @__PURE__ */ new Map();
  legacy = /* @__PURE__ */ new Map();
  decoded = /* @__PURE__ */ new Set();
  released = /* @__PURE__ */ new Set();
  worker = null;
  workerUrl = null;
  workerBroken = false;
  seq = 0;
  jobs = /* @__PURE__ */ new Map();
  pendingChars = 0;
  blobTotal = 0;
  domReady = null;
  constructor(o = {}) {
    this.doc = o.doc === void 0 ? typeof document !== "undefined" ? document : null : o.doc;
    this.useWorker = o.worker !== false;
    this.sliceMs = o.sliceMs ?? 8;
    this.manifest = this.readManifest();
    for (const id in this.manifest.assets) this.pendingChars += b64Len(this.manifest.assets[id].bytes);
  }
  /** Characters of Base64 not yet decoded (DOM blocks + legacy strings + in-flight). */
  get base64Pending() {
    return this.pendingChars;
  }
  /** Bytes currently held in Blobs. */
  get blobBytes() {
    return this.blobTotal;
  }
  /** Every known asset id (manifest, registered, legacy). */
  ids() {
    const s = new Set(Object.keys(this.manifest.assets));
    for (const k of this.blobs.keys()) s.add(k);
    for (const k of this.legacy.keys()) s.add(k);
    for (const k of this.released) s.delete(k);
    return [...s];
  }
  has(id) {
    if (this.released.has(id)) return false;
    return this.blobs.has(id) || this.legacy.has(id) || id in this.manifest.assets || this.findNode(id) !== null;
  }
  /** MIME type when known. */
  mime(id) {
    return this.blobs.get(id)?.type || this.manifest.assets[id]?.mime || this.legacy.get(id)?.mime || this.findNode(id)?.getAttribute("data-mime") || "application/octet-stream";
  }
  /** Decoded byte size when known (manifest or Blob), else 0. */
  size(id) {
    return this.blobs.get(id)?.size ?? this.manifest.assets[id]?.bytes ?? 0;
  }
  /** Register raw bytes (e.g. from `fetch` in dev, tests, or procedural output). */
  register(id, data, mime = "application/octet-stream") {
    let blob;
    if (data instanceof Blob) blob = data;
    else if (data instanceof ArrayBuffer) blob = new Blob([data], { type: mime });
    else blob = new Blob([new Uint8Array(data.buffer, data.byteOffset, data.byteLength)], { type: mime });
    this.released.delete(id);
    this.dropLegacy(id);
    this.setBlob(id, blob);
  }
  /**
   * Register a legacy `{ id: base64 }` map (e.g. `window.VOICES`, the old `PAYLOAD.files`) for gradual
   * migration. Strings are decoded lazily and the map entries are deleted as they are consumed, so the
   * caller should drop its own reference to the map right after this call.
   */
  registerBase64Map(map, mimes) {
    for (const id of Object.keys(map)) {
      const text = map[id];
      if (typeof text !== "string") continue;
      const mime = typeof mimes === "function" ? mimes(id) : mimes?.[id] ?? guessMime(id);
      const prev = this.legacy.get(id);
      if (prev) this.pendingChars -= prev.text.length;
      this.legacy.set(id, { text: stripDataUrl(text), mime });
      this.pendingChars += text.length;
      this.released.delete(id);
      delete map[id];
    }
  }
  /** Resolve the Blob for an asset, decoding (once) if necessary. */
  get(id) {
    const b = this.blobs.get(id);
    if (b) return Promise.resolve(b);
    if (this.released.has(id)) return Promise.reject(new Error(`wfe: asset "${id}" was released`));
    let p = this.inflight.get(id);
    if (!p) {
      p = this.load(id).finally(() => this.inflight.delete(id));
      this.inflight.set(id, p);
    }
    return p;
  }
  /** Drop the Blob and any undecoded source (asset never needed again). */
  release(id) {
    const b = this.blobs.get(id);
    if (b) {
      this.blobTotal -= b.size;
      this.blobs.delete(id);
    }
    this.dropLegacy(id);
    const node = this.findNode(id);
    if (node) {
      node.remove();
      if (!this.decoded.has(id) && this.manifest.assets[id]) this.pendingChars -= b64Len(this.manifest.assets[id].bytes);
    }
    this.decoded.add(id);
    this.released.add(id);
  }
  /** Terminate the decode worker (decoding keeps working via the main-thread path). */
  dispose() {
    this.worker?.terminate();
    this.worker = null;
    if (this.workerUrl) URL.revokeObjectURL(this.workerUrl);
    this.workerUrl = null;
  }
  // ---------------------------------------------------------------------------
  readManifest() {
    if (!this.doc) return { ...EMPTY_MANIFEST, assets: {} };
    const el = this.doc.querySelector(MANIFEST_SELECTOR);
    if (!el) return { ...EMPTY_MANIFEST, assets: {} };
    try {
      const m = JSON.parse(el.textContent || "{}");
      return { v: m.v ?? 1, id: m.id, build: m.build, assets: m.assets ?? {} };
    } catch {
      return { ...EMPTY_MANIFEST, assets: {} };
    }
  }
  findNode(id) {
    if (!this.doc) return null;
    const el = this.doc.getElementById("a:" + id);
    return el && el.getAttribute("type") === ASSET_TYPE ? el : null;
  }
  waitForDom() {
    const doc = this.doc;
    if (!doc || doc.readyState !== "loading") return Promise.resolve();
    if (!this.domReady) {
      this.domReady = new Promise((r) => doc.addEventListener("DOMContentLoaded", () => r(), { once: true }));
    }
    return this.domReady;
  }
  async load(id) {
    const leg = this.legacy.get(id);
    if (leg) {
      this.legacy.delete(id);
      const buf2 = await this.decode(leg.text);
      this.pendingChars -= leg.text.length;
      return this.setBlob(id, new Blob([buf2], { type: leg.mime }));
    }
    let node = this.findNode(id);
    if (!node) {
      await this.waitForDom();
      node = this.findNode(id);
    }
    if (!node) throw new Error(`wfe: unknown asset "${id}"`);
    const mime = node.getAttribute("data-mime") || this.manifest.assets[id]?.mime || guessMime(id);
    let text = node.textContent || "";
    node.remove();
    node = null;
    const p = this.decode(text);
    text = null;
    const buf = await p;
    if (this.manifest.assets[id] && !this.decoded.has(id)) this.pendingChars -= b64Len(this.manifest.assets[id].bytes);
    this.decoded.add(id);
    return this.setBlob(id, new Blob([buf], { type: mime }));
  }
  setBlob(id, blob) {
    const prev = this.blobs.get(id);
    if (prev) this.blobTotal -= prev.size;
    this.blobs.set(id, blob);
    this.blobTotal += blob.size;
    return blob;
  }
  dropLegacy(id) {
    const leg = this.legacy.get(id);
    if (leg) {
      this.pendingChars -= leg.text.length;
      this.legacy.delete(id);
    }
  }
  decode(text) {
    const w = this.ensureWorker();
    if (!w) return decodeBase64Sliced(text, this.sliceMs);
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject, text });
      try {
        w.postMessage({ id, s: text });
      } catch (err) {
        this.breakWorker(err);
      }
    });
  }
  ensureWorker() {
    if (this.worker) return this.worker;
    if (this.workerBroken || !this.useWorker) return null;
    if (typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined") {
      this.workerBroken = true;
      return null;
    }
    try {
      this.workerUrl = URL.createObjectURL(new Blob([DECODE_WORKER_SRC], { type: "text/javascript" }));
      const w = new Worker(this.workerUrl);
      w.onmessage = (e) => {
        const job = this.jobs.get(e.data.id);
        if (!job) return;
        this.jobs.delete(e.data.id);
        if (e.data.buf) {
          job.text = null;
          job.resolve(e.data.buf);
        } else {
          const t = job.text;
          job.text = null;
          if (t === null) job.reject(new Error(e.data.error || "wfe: decode failed"));
          else decodeBase64Sliced(t, this.sliceMs).then(job.resolve, job.reject);
        }
      };
      w.onerror = (ev) => {
        ev.preventDefault?.();
        this.breakWorker(ev);
      };
      this.worker = w;
      return w;
    } catch (err) {
      this.breakWorker(err);
      return null;
    }
  }
  breakWorker(_reason) {
    this.workerBroken = true;
    this.dispose();
    const jobs = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of jobs) {
      const t = job.text;
      job.text = null;
      if (t === null) job.reject(new Error("wfe: decode worker failed"));
      else decodeBase64Sliced(t, this.sliceMs).then(job.resolve, job.reject);
    }
  }
};
function stripDataUrl(s) {
  if (s.startsWith("data:")) {
    const i = s.indexOf(",");
    return i >= 0 ? s.slice(i + 1) : s;
  }
  return s;
}
var MIME_BY_EXT = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  avif: "image/avif",
  gif: "image/gif",
  svg: "image/svg+xml",
  ktx2: "image/ktx2",
  glb: "model/gltf-binary",
  gltf: "model/gltf+json",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf",
  json: "application/json",
  bin: "application/octet-stream"
};
function guessMime(name) {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m && MIME_BY_EXT[m[1].toLowerCase()] || "application/octet-stream";
}

// src/assets/bakeCache.ts
var DB_NAME = "wfe-bake";
var STORE = "bakes";
var OPEN_TIMEOUT_MS = 1500;
var BakeCache = class {
  game;
  build;
  db = null;
  disabled;
  prune;
  /** Whether the last open succeeded. `null` until tried. */
  available = null;
  constructor(o) {
    this.game = o.game;
    this.build = o.build;
    this.prune = o.prune !== false;
    this.disabled = !!o.disabled || typeof indexedDB === "undefined";
    if (this.disabled) this.available = false;
  }
  key(key) {
    return `${this.game}:${key}:${this.build}`;
  }
  async get(key) {
    const db = await this.open();
    if (!db) return void 0;
    try {
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE, "readonly");
        const rq = tx.objectStore(STORE).get(this.key(key));
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => resolve(void 0);
        tx.onabort = () => resolve(void 0);
      });
    } catch {
      return void 0;
    }
  }
  /** Store a value. The structured clone happens synchronously, so the caller may transfer buffers afterwards. */
  async put(key, value) {
    const db = await this.open();
    if (!db) return;
    try {
      await new Promise((resolve) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, this.key(key));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } catch {
    }
  }
  async delete(key) {
    const db = await this.open();
    if (!db) return;
    try {
      await new Promise((resolve) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(this.key(key));
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      });
    } catch {
    }
  }
  /** Remove every entry of this game (all builds). */
  async clear() {
    await this.sweep(() => true);
  }
  close() {
    const p = this.db;
    this.db = null;
    void p?.then((db) => db?.close());
  }
  open() {
    if (this.disabled) return Promise.resolve(null);
    if (this.db) return this.db;
    this.db = new Promise((resolve) => {
      let done = false;
      const finish = (db) => {
        if (done) {
          db?.close();
          return;
        }
        done = true;
        this.available = !!db;
        resolve(db);
      };
      const timer = setTimeout(() => finish(null), OPEN_TIMEOUT_MS);
      try {
        const rq = indexedDB.open(DB_NAME, 1);
        rq.onupgradeneeded = () => {
          if (!rq.result.objectStoreNames.contains(STORE)) rq.result.createObjectStore(STORE);
        };
        rq.onsuccess = () => {
          clearTimeout(timer);
          const db = rq.result;
          db.onversionchange = () => db.close();
          finish(db);
        };
        rq.onerror = () => {
          clearTimeout(timer);
          finish(null);
        };
        rq.onblocked = () => {
          clearTimeout(timer);
          finish(null);
        };
      } catch {
        clearTimeout(timer);
        finish(null);
      }
    });
    if (this.prune) {
      void this.db.then((db) => {
        if (db) void this.sweep((k) => !k.endsWith(":" + this.build));
      });
    }
    return this.db;
  }
  async sweep(match) {
    const db = await this.open();
    if (!db) return;
    const prefix = this.game + ":";
    try {
      await new Promise((resolve) => {
        const tx = db.transaction(STORE, "readwrite");
        const range = IDBKeyRange.bound(prefix, prefix + "\uFFFF");
        const rq = tx.objectStore(STORE).openKeyCursor(range);
        rq.onsuccess = () => {
          const c = rq.result;
          if (!c) return;
          const k = String(c.key);
          if (match(k)) tx.objectStore(STORE).delete(c.primaryKey);
          c.continue();
        };
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      });
    } catch {
    }
  }
};

// src/assets/bakeProtocol.ts
var BAKE_SCRIPT_ID = "wfe-bake";
var BAKE_SCRIPT_TYPE = "application/wfe-bake";
function collectTransfers(r) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const add2 = (b) => {
    if (b instanceof ArrayBuffer && !seen.has(b)) {
      seen.add(b);
      out.push(b);
    }
  };
  const visit = (v, depth) => {
    if (!v || typeof v !== "object") return;
    if (v instanceof ArrayBuffer) return add2(v);
    if (ArrayBuffer.isView(v)) return add2(v.buffer);
    if (typeof ImageData !== "undefined" && v instanceof ImageData) return add2(v.data.buffer);
    if (depth > 1) return;
    if (Array.isArray(v)) {
      for (const x of v) visit(x, depth + 1);
      return;
    }
    for (const k in v) visit(v[k], depth + 1);
  };
  visit(r, 0);
  return out;
}
function isIterator(r) {
  return !!r && typeof r.next === "function" && typeof r[Symbol.iterator] === "function";
}

// src/assets/BakeHost.ts
var now2 = typeof performance !== "undefined" && typeof performance.now === "function" ? () => performance.now() : () => Date.now();
var yieldToLoop2 = () => new Promise((r) => setTimeout(r, 0));
function defaultWorkers() {
  const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2;
  return Math.max(1, Math.min(4, cores - 1));
}
var BakeHost = class {
  cache;
  source;
  poolSize;
  sliceMs;
  fallback;
  fallbackJobs = null;
  slots = [];
  jobs = /* @__PURE__ */ new Map();
  seq = 0;
  broken = false;
  mainChain = Promise.resolve();
  inflight = /* @__PURE__ */ new Map();
  constructor(o = {}) {
    const doc = o.doc === void 0 ? typeof document !== "undefined" ? document : null : o.doc;
    let src = o.source ?? null;
    if (src === null && doc) {
      const el = doc.getElementById(BAKE_SCRIPT_ID);
      if (el && el.getAttribute("type") === BAKE_SCRIPT_TYPE) {
        src = el.textContent;
        el.remove();
      }
    }
    this.source = src;
    this.poolSize = Math.max(1, o.workers ?? defaultWorkers());
    this.sliceMs = o.sliceMs ?? 8;
    this.fallback = o.fallback;
    if (o.cache === false || o.cache === void 0) this.cache = null;
    else if (o.cache instanceof BakeCache) this.cache = o.cache;
    else this.cache = new BakeCache(o.cache);
  }
  /** Where the next uncached job would run ('worker' until a worker actually fails to start). */
  get mode() {
    if (this.canUseWorkers()) return "worker";
    return this.fallback ? "main" : "none";
  }
  /**
   * Run `job(params)`. With a `key`, the result is looked up in / written to the cache first
   * (`game:key:build`). Concurrent calls with the same key share one run.
   */
  run(key, job, params, transfer = []) {
    if (key === null) return this.exec(job, params, transfer);
    const hit = this.inflight.get(key);
    if (hit) return hit;
    const p = (async () => {
      const cached = this.cache ? await this.cache.get(key) : void 0;
      if (cached !== void 0) return cached;
      const r = await this.exec(job, params, transfer);
      if (this.cache) void this.cache.put(key, r);
      return r;
    })().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }
  /** Terminate all workers. Further jobs use the main-thread fallback. */
  dispose() {
    this.terminateWorkers();
    this.source = null;
    this.cache?.close();
  }
  // ---------------------------------------------------------------------------
  canUseWorkers() {
    return !this.broken && !!this.source && typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined";
  }
  exec(job, params, transfer) {
    if (this.canUseWorkers()) {
      const slot = this.pickSlot();
      if (slot) {
        return new Promise((resolve, reject) => {
          const id = ++this.seq;
          const j = { job, params, transfer, resolve, reject, slot };
          this.jobs.set(id, j);
          slot.busy++;
          try {
            slot.worker.postMessage({ id, job, params }, transfer);
          } catch (err) {
            slot.busy--;
            this.jobs.delete(id);
            if (err instanceof DOMException && err.name === "DataCloneError") reject(err);
            else {
              this.breakPool(err);
              this.runMain(job, params).then(resolve, reject);
            }
          }
        });
      }
    }
    return this.runMain(job, params);
  }
  pickSlot() {
    if (this.slots.length < this.poolSize) {
      const idle = this.slots.find((s2) => s2.busy === 0);
      if (idle) return idle;
      const s = this.spawn();
      if (s) return s;
      if (!this.slots.length) return null;
    }
    let best = null;
    for (const s of this.slots) if (!best || s.busy < best.busy) best = s;
    return best;
  }
  spawn() {
    let url = "";
    try {
      url = URL.createObjectURL(new Blob([this.source], { type: "text/javascript" }));
      const worker = new Worker(url);
      const slot = { worker, url, busy: 0, ready: false };
      worker.onmessage = (e) => {
        const d = e.data;
        if (d.ready) {
          slot.ready = true;
          return;
        }
        if (d.id === void 0) return;
        const j = this.jobs.get(d.id);
        if (!j) return;
        this.jobs.delete(d.id);
        slot.busy--;
        if (d.ok) j.resolve(d.result);
        else j.reject(new Error(d.error || "wfe: bake failed"));
      };
      worker.onerror = (ev) => {
        ev.preventDefault?.();
        if (!slot.ready) this.breakPool(ev);
      };
      this.slots.push(slot);
      return slot;
    } catch (err) {
      if (url) URL.revokeObjectURL(url);
      if (!this.slots.length) this.breakPool(err);
      return null;
    }
  }
  breakPool(_reason) {
    if (this.broken) return;
    this.broken = true;
    const pending = [...this.jobs.values()];
    this.jobs.clear();
    this.terminateWorkers();
    for (const j of pending) this.runMain(j.job, j.params).then(j.resolve, j.reject);
  }
  terminateWorkers() {
    for (const s of this.slots) {
      s.worker.terminate();
      URL.revokeObjectURL(s.url);
    }
    this.slots.length = 0;
  }
  loadFallback() {
    if (!this.fallbackJobs) {
      const f = this.fallback;
      this.fallbackJobs = (async () => {
        if (!f) return null;
        if (typeof f !== "function") return f;
        const m = await f();
        const def = m.default;
        return def && typeof def === "object" ? def : m;
      })();
    }
    return this.fallbackJobs;
  }
  /** Main-thread path: serialized, generators stepped in `sliceMs` slices. */
  runMain(job, params) {
    const p = this.mainChain.then(async () => {
      const jobs = await this.loadFallback();
      const fn = jobs?.[job];
      if (typeof fn !== "function") {
        throw new Error(
          jobs ? `wfe: unknown bake job "${job}"` : `wfe: bake "${job}" needs workers or a fallback, neither is available`
        );
      }
      await yieldToLoop2();
      let r = fn(params);
      if (isIterator(r)) {
        const it = r;
        let t0 = now2();
        for (; ; ) {
          const s = it.next();
          if (s.done) {
            r = s.value;
            break;
          }
          if (now2() - t0 > this.sliceMs) {
            await yieldToLoop2();
            t0 = now2();
          }
        }
      }
      return await r;
    });
    this.mainChain = p.catch(() => void 0);
    return p;
  }
};

// src/assets/AssetManager.ts
var AssetManager = class {
  payload;
  keepCPU;
  pcmBudget;
  meshoptWorkers;
  bakeOpt;
  bakeHost = null;
  textures = /* @__PURE__ */ new Map();
  live = /* @__PURE__ */ new Map();
  liveById = /* @__PURE__ */ new Map();
  releasePending = /* @__PURE__ */ new Set();
  pcm = /* @__PURE__ */ new Map();
  // insertion order = LRU order
  pcmInflight = /* @__PURE__ */ new Map();
  pcmTotal = 0;
  gltfs = /* @__PURE__ */ new Map();
  gltfMods = null;
  fonts = /* @__PURE__ */ new Map();
  constructor(o = {}) {
    this.payload = o.payload instanceof Payload ? o.payload : new Payload(o.payload);
    this.keepCPU = !!o.keepCPU;
    this.pcmBudget = (o.pcmBudgetMB ?? 48) * 1024 * 1024;
    this.meshoptWorkers = o.meshoptWorkers ?? 2;
    this.bakeOpt = o.bake ?? (o.workers !== void 0 ? { workers: o.workers } : void 0);
  }
  /** Memory snapshot (cheap; safe to poll from QA). */
  get memory() {
    return {
      base64Pending: this.payload.base64Pending,
      blobBytes: this.payload.blobBytes,
      pcmBytes: this.pcmTotal,
      textureCount: this.live.size
    };
  }
  /** The bake host (created lazily). */
  get bakes() {
    if (!this.bakeHost) {
      const o = this.bakeOpt;
      if (o instanceof BakeHost) this.bakeHost = o;
      else {
        const m = this.payload.manifest;
        const cache = o?.cache !== void 0 ? o.cache : m.id && m.build ? new BakeCache({ game: m.id, build: m.build }) : false;
        this.bakeHost = new BakeHost({ ...o, cache });
      }
    }
    return this.bakeHost;
  }
  /** Decode a set of assets to Blobs. Progress is weighted by decoded size when the manifest knows it. */
  async preload(ids, onProgress) {
    if (!ids.length) {
      onProgress?.(1);
      return;
    }
    const weights = ids.map((id) => Math.max(1, this.payload.size(id)));
    const total = weights.reduce((a, b) => a + b, 0);
    let done = 0;
    onProgress?.(0);
    await Promise.all(
      ids.map(
        (id, i) => this.payload.get(id).then(() => {
          done += weights[i];
          onProgress?.(done / total);
        })
      )
    );
  }
  bytes(id) {
    return this.payload.get(id);
  }
  async arrayBuffer(id) {
    return (await this.payload.get(id)).arrayBuffer();
  }
  async text(id) {
    return (await this.payload.get(id)).text();
  }
  async json(id) {
    return JSON.parse(await this.text(id));
  }
  /**
   * Texture from an image asset. Calls with the same id and colour/flip options share one texture.
   * Wrapping/anisotropy apply to the shared instance (last call wins).
   */
  texture(id, o = {}) {
    const srgb = o.srgb !== false;
    const flipY = o.flipY !== false;
    const k = `${id}|${srgb ? "s" : "l"}|${flipY ? "f" : "n"}|${o.mipmaps === false ? "n" : "m"}`;
    let p = this.textures.get(k);
    if (!p) {
      p = this.makeTexture(id, o).catch((err) => {
        this.textures.delete(k);
        throw err;
      });
      this.textures.set(k, p);
    }
    return p.then((t) => {
      this.applySampler(t, o);
      return t;
    });
  }
  /** Parse a glTF/GLB asset. Each call returns a fresh `clone(true)` sharing geometry and materials. */
  async gltf(id) {
    let p = this.gltfs.get(id);
    if (!p) {
      p = this.parseGltf(id).catch((err) => {
        this.gltfs.delete(id);
        throw err;
      });
      this.gltfs.set(id, p);
    }
    const g = await p;
    return g.scene.clone(true);
  }
  /** Full glTF result (animations, cameras) — the scene is shared, not cloned. */
  async gltfRaw(id) {
    await this.gltf(id);
    return this.gltfs.get(id);
  }
  /** Decoded audio. PCM is cached LRU within `pcmBudgetMB`; the compressed Blob stays for re-decoding. */
  audio(id, ctx) {
    const hit = this.pcm.get(id);
    if (hit) {
      this.pcm.delete(id);
      this.pcm.set(id, hit);
      return Promise.resolve(hit.buf);
    }
    let p = this.pcmInflight.get(id);
    if (!p) {
      p = this.arrayBuffer(id).then((ab) => decodeAudio(ctx, ab)).then((buf) => {
        this.storePcm(id, buf);
        return buf;
      }).finally(() => this.pcmInflight.delete(id));
      this.pcmInflight.set(id, p);
    }
    return p;
  }
  /** Decode PCM ahead of time without holding a reference. */
  prefetchAudio(ids, ctx) {
    return Promise.all(ids.map((id) => this.audio(id, ctx))).then(() => void 0);
  }
  /** Drop decoded PCM for an asset (the Blob stays). */
  evictAudio(id) {
    const e = this.pcm.get(id);
    if (!e) return;
    this.pcm.delete(id);
    this.pcmTotal -= e.bytes;
  }
  /** Register a font face from an asset into `document.fonts`. Resolves once loaded. No-op without a DOM. */
  font(family, id, desc) {
    const k = `${family}|${id}|${desc ? JSON.stringify(desc) : ""}`;
    let p = this.fonts.get(k);
    if (!p) {
      p = (async () => {
        if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) return null;
        const face = new FontFace(family, await this.arrayBuffer(id), desc);
        await face.load();
        document.fonts.add(face);
        return face;
      })();
      p.catch(() => this.fonts.delete(k));
      this.fonts.set(k, p);
    }
    return p.then(() => void 0);
  }
  /** Run (or fetch from cache) a procedural bake. `key` names the cache entry (`game:key:build`). */
  bake(key, job, params) {
    return this.bakes.run(key, job, params);
  }
  /**
   * The asset will never be needed again: drop the Blob, PCM and glTF cache. While a texture made from it is
   * still alive the Blob is kept (context restore needs it) and released when the texture is disposed.
   */
  release(id) {
    this.evictAudio(id);
    this.gltfs.delete(id);
    for (const k of [...this.textures.keys()]) if (k.startsWith(id + "|")) this.textures.delete(k);
    if ((this.liveById.get(id) ?? 0) > 0) {
      this.releasePending.add(id);
      return;
    }
    this.payload.release(id);
  }
  /** After a WebGL context restore: re-decode closed bitmaps from their Blobs and re-upload. */
  async restoreGPU() {
    const jobs = [];
    for (const [tex, rec] of this.live) {
      jobs.push(
        (async () => {
          if (!rec.bitmap) {
            rec.bitmap = await this.decodeImage(rec.id, rec.opts.flipY !== false);
            tex.image = rec.bitmap;
            if (!rec.keepCPU) this.armClose(tex, rec);
          }
          tex.needsUpdate = true;
        })().catch((err) => console.warn(`wfe: restore of texture "${rec.id}" failed`, err))
      );
    }
    await Promise.all(jobs);
  }
  dispose() {
    for (const [tex] of this.live) tex.dispose();
    this.live.clear();
    this.pcm.clear();
    this.pcmTotal = 0;
    this.bakeHost?.dispose();
    this.payload.dispose();
  }
  // ---------------------------------------------------------------------------
  async makeTexture(id, o) {
    const flipY = o.flipY !== false;
    const bitmap = await this.decodeImage(id, flipY);
    const tex = new THREE10.Texture(bitmap);
    tex.name = id;
    tex.flipY = isBitmap(bitmap) ? false : flipY;
    tex.colorSpace = o.srgb === false ? THREE10.NoColorSpace : THREE10.SRGBColorSpace;
    tex.generateMipmaps = o.mipmaps !== false;
    tex.minFilter = o.mipmaps === false ? THREE10.LinearFilter : THREE10.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
    const keepCPU = o.keepCPU ?? this.keepCPU;
    const rec = { id, opts: { ...o }, keepCPU, bitmap };
    this.live.set(tex, rec);
    this.liveById.set(id, (this.liveById.get(id) ?? 0) + 1);
    if (!keepCPU) this.armClose(tex, rec);
    const onDispose = () => {
      tex.removeEventListener("dispose", onDispose);
      if (!this.live.delete(tex)) return;
      if (rec.bitmap && isBitmap(rec.bitmap)) rec.bitmap.close();
      rec.bitmap = null;
      const n = (this.liveById.get(id) ?? 1) - 1;
      if (n > 0) this.liveById.set(id, n);
      else {
        this.liveById.delete(id);
        if (this.releasePending.delete(id)) this.payload.release(id);
      }
      for (const [k, p] of this.textures) {
        if (k.startsWith(id + "|")) void p.then((t) => t === tex && this.textures.delete(k));
      }
    };
    tex.addEventListener("dispose", onDispose);
    return tex;
  }
  /** Close the CPU copy right after three uploads it. */
  armClose(tex, rec) {
    tex.onUpdate = () => {
      tex.onUpdate = null;
      const b = rec.bitmap;
      if (b && isBitmap(b)) {
        b.close();
        rec.bitmap = null;
      }
    };
  }
  applySampler(t, o) {
    const wrap = o.repeat ? THREE10.RepeatWrapping : THREE10.ClampToEdgeWrapping;
    const aniso = Math.max(1, o.aniso ?? 1);
    if (t.wrapS !== wrap || t.wrapT !== wrap || t.anisotropy !== aniso) {
      t.wrapS = t.wrapT = wrap;
      t.anisotropy = aniso;
      const rec = this.live.get(t);
      if (rec && !rec.bitmap) {
        void this.decodeImage(rec.id, rec.opts.flipY !== false).then((b) => {
          rec.bitmap = b;
          t.image = b;
          if (!rec.keepCPU) this.armClose(t, rec);
          t.needsUpdate = true;
        });
      } else t.needsUpdate = true;
    }
  }
  async decodeImage(id, flipY) {
    const blob = await this.payload.get(id);
    if (typeof createImageBitmap === "function") {
      try {
        return await createImageBitmap(blob, {
          imageOrientation: flipY ? "flipY" : "from-image",
          premultiplyAlpha: "none",
          colorSpaceConversion: "none"
        });
      } catch {
        try {
          return await createImageBitmap(blob);
        } catch {
        }
      }
    }
    if (typeof Image === "undefined") throw new Error(`wfe: cannot decode image "${id}" without a DOM`);
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  loadGltfModules() {
    if (!this.gltfMods) {
      this.gltfMods = Promise.all([
        import("three/examples/jsm/loaders/GLTFLoader.js"),
        import("three/examples/jsm/libs/meshopt_decoder.module.js")
      ]).then(([l, m]) => {
        const MeshoptDecoder = m.MeshoptDecoder;
        if (this.meshoptWorkers > 0) {
          try {
            MeshoptDecoder.useWorkers(this.meshoptWorkers);
          } catch {
          }
        }
        return { GLTFLoader: l.GLTFLoader, MeshoptDecoder };
      });
      this.gltfMods.catch(() => this.gltfMods = null);
    }
    return this.gltfMods;
  }
  async parseGltf(id) {
    const [{ GLTFLoader, MeshoptDecoder }, ab] = await Promise.all([this.loadGltfModules(), this.arrayBuffer(id)]);
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    return loader.parseAsync(ab, "");
  }
  storePcm(id, buf) {
    const bytes = buf.length * buf.numberOfChannels * 4;
    const prev = this.pcm.get(id);
    if (prev) {
      this.pcmTotal -= prev.bytes;
      this.pcm.delete(id);
    }
    this.pcm.set(id, { buf, bytes });
    this.pcmTotal += bytes;
    for (const [k, e] of this.pcm) {
      if (this.pcmTotal <= this.pcmBudget || k === id) break;
      this.pcm.delete(k);
      this.pcmTotal -= e.bytes;
    }
  }
};
function isBitmap(b) {
  return typeof ImageBitmap !== "undefined" && b instanceof ImageBitmap;
}
function decodeAudio(ctx, ab) {
  return new Promise((resolve, reject) => {
    const r = ctx.decodeAudioData(ab, resolve, reject);
    if (r && typeof r.then === "function") r.then(resolve, reject);
  });
}

// src/audio/impulse.ts
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function fillImpulse(left, right, sampleRate, o) {
  const len = left.length;
  const rnd = mulberry32(o.seed ?? 1);
  const width2 = o.width ?? 1;
  const pre = Math.min(len, Math.max(0, Math.round((o.preDelay ?? 0) * sampleRate)));
  const tail = Math.max(1, len - pre);
  const damp2 = Math.min(0.99, Math.max(0, o.damping ?? 0));
  let lpL = 0;
  let lpR = 0;
  for (let i = 0; i < len; i++) {
    if (i < pre) {
      left[i] = 0;
      right[i] = 0;
      continue;
    }
    const t = (i - pre) / tail;
    const env = Math.pow(1 - t, o.decay);
    const a = rnd() * 2 - 1;
    const b = rnd() * 2 - 1;
    const nl = a;
    const nr = a * (1 - width2) + b * width2;
    const k = damp2 * t;
    lpL += (nl - lpL) * (1 - k);
    lpR += (nr - lpR) * (1 - k);
    left[i] = lpL * env;
    right[i] = lpR * env;
  }
  if (o.early) {
    const e = o.early === true ? {} : o.early;
    const count = Math.max(0, e.count ?? 8);
    const win = Math.max(1e-3, e.time ?? 0.08);
    const gain = e.gain ?? 0.6;
    for (let n = 0; n < count; n++) {
      const tt = (0.15 + 0.85 * rnd()) * win;
      const idx = pre + Math.round(tt * sampleRate);
      if (idx >= len) continue;
      const g = gain * (1 - n / Math.max(1, count)) * (rnd() < 0.5 ? -1 : 1);
      const pan = rnd();
      left[idx] += g * (1 - pan * 0.6);
      right[idx] += g * (0.4 + pan * 0.6);
    }
  }
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const m = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (m > peak) peak = m;
  }
  if (peak > 0) {
    const s = 0.9 / peak;
    for (let i = 0; i < len; i++) {
      left[i] *= s;
      right[i] *= s;
    }
  }
}
function createImpulse(ctx, o) {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.round(Math.max(0.01, o.seconds) * rate));
  const buf = ctx.createBuffer(2, len, rate);
  fillImpulse(buf.getChannelData(0), buf.getChannelData(1), rate, o);
  return buf;
}

// src/audio/VoiceQueue.ts
var wait = (s) => new Promise((r) => setTimeout(r, Math.max(0, s * 1e3)));
var VoiceQueue = class {
  play;
  onCaption;
  onDuck;
  onLineStart;
  onLineEnd;
  gap;
  historySize;
  cps;
  queue = [];
  hist = [];
  current = null;
  playback = null;
  cancelWait = null;
  running = false;
  ducked = false;
  seq = 0;
  epoch = 0;
  constructor(o = {}) {
    this.play = o.play ?? null;
    this.onCaption = o.onCaption ?? null;
    this.onDuck = o.onDuck ?? null;
    this.onLineStart = o.onLineStart ?? null;
    this.onLineEnd = o.onLineEnd ?? null;
    this.gap = o.gap ?? 0.25;
    this.historySize = o.historySize ?? 50;
    this.cps = o.cps ?? 14;
  }
  /** Whether a line is playing. */
  get speaking() {
    return this.current !== null;
  }
  /** Currently playing line. */
  get now() {
    return this.current?.line ?? null;
  }
  /** Lines waiting. */
  get pending() {
    return this.queue.length;
  }
  /** Lines played so far (oldest first). */
  get history() {
    return this.hist;
  }
  /** Enqueue a line. Resolves when it finishes, is interrupted, or is dropped. */
  say(line) {
    if (line.unique && line.id !== void 0 && this.isQueuedOrPlaying(line.id)) return Promise.resolve();
    return new Promise((resolve) => {
      const e = { line, resolve, seq: ++this.seq };
      const pr = line.priority ?? 0;
      let i = this.queue.length;
      while (i > 0 && (this.queue[i - 1].line.priority ?? 0) < pr) i--;
      this.queue.splice(i, 0, e);
      void this.pump();
    });
  }
  /** Stop the current line, drop the queue, and optionally start `line` right away. */
  interrupt(line) {
    this.stop();
    return line ? this.say(line) : Promise.resolve();
  }
  /** Drop queued lines (the current line keeps playing). */
  clear() {
    const q = this.queue.splice(0);
    for (const e of q) e.resolve();
  }
  /** Stop the current line and drop the queue. */
  stop() {
    this.clear();
    this.epoch++;
    const pb = this.playback;
    this.playback = null;
    pb?.stop();
    this.cancelWait?.();
    this.cancelWait = null;
  }
  /** Replay a past line (default: the most recent). `back = 1` is the one before it. */
  replay(back = 0) {
    const line = this.hist[this.hist.length - 1 - back];
    if (!line) return Promise.resolve();
    return this.interrupt({ ...line, noHistory: true, priority: Infinity });
  }
  isQueuedOrPlaying(id) {
    if (this.current?.line.id === id) return true;
    for (const e of this.queue) if (e.line.id === id) return true;
    return false;
  }
  setDuck(on) {
    if (on === this.ducked) return;
    this.ducked = on;
    this.onDuck?.(on);
  }
  captionText(line) {
    const c = typeof line.caption === "function" ? line.caption() : line.caption;
    return c ?? null;
  }
  readingTime(text) {
    if (!text) return 1.5;
    let w = 0;
    for (const ch of text) w += ch.charCodeAt(0) > 11904 ? 2 : 1;
    return Math.max(1.5, w / this.cps + 0.6);
  }
  async pump() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const e = this.queue.shift();
        await this.run(e);
      }
    } finally {
      this.running = false;
      this.current = null;
      this.setDuck(false);
      this.onCaption?.(null, null);
    }
  }
  async run(e) {
    const epoch = this.epoch;
    const line = e.line;
    this.current = e;
    let interrupted = false;
    try {
      let buf = null;
      if (typeof line.buffer === "function") {
        try {
          buf = await line.buffer();
        } catch (err) {
          console.warn("wfe: voice line failed to load", line.id, err);
        }
      } else buf = line.buffer ?? null;
      if (epoch !== this.epoch) {
        interrupted = true;
        return;
      }
      const text = this.captionText(line);
      this.setDuck(true);
      this.onLineStart?.(line);
      this.onCaption?.(text, line);
      if (!line.noHistory) {
        this.hist.push(line);
        if (this.hist.length > this.historySize) this.hist.splice(0, this.hist.length - this.historySize);
      }
      const minDur = line.duration ?? (buf ? 0 : this.readingTime(text));
      const timers = [this.sleep(minDur)];
      if (buf && this.play) {
        const pb = this.play(buf, line);
        this.playback = pb;
        timers.push(pb.ended);
      }
      await Promise.all(timers);
      if (epoch !== this.epoch) {
        interrupted = true;
        return;
      }
      this.playback = null;
      const gap = line.gap ?? this.gap;
      if (gap > 0 && this.queue.length) {
        this.onCaption?.(null, null);
        await this.sleep(gap);
      }
      interrupted = epoch !== this.epoch;
    } finally {
      this.current = null;
      this.onLineEnd?.(line, interrupted);
      e.resolve();
    }
  }
  /** Cancellable sleep (stop() cuts it short). */
  sleep(s) {
    if (s <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const fin = () => {
        if (done) return;
        done = true;
        if (this.cancelWait === fin) this.cancelWait = null;
        resolve();
      };
      this.cancelWait = fin;
      void wait(s).then(fin);
    });
  }
};

// src/audio/AudioEngine.ts
var OPEN_HZ = 22e3;
var DEFAULT_BUSES = ["master", "music", "sfx", "voice", "ambience"];
var AudioEngine = class {
  ctx;
  master;
  buses = {};
  compressor;
  limiter;
  voice;
  convolver = null;
  reverbReturn;
  ducks = {};
  duckLevel;
  panning;
  maxVoices;
  dist;
  poolSpatial = [];
  poolFlat = [];
  active = /* @__PURE__ */ new Map();
  loops = /* @__PURE__ */ new Map();
  noiseCache = /* @__PURE__ */ new Map();
  seq = 0;
  unlocked = false;
  userSuspended = false;
  hidden = false;
  volumes = {};
  unlockCleanup = null;
  visCleanup = null;
  constructor(o = {}) {
    const Ctor = typeof AudioContext !== "undefined" ? AudioContext : globalThis.webkitAudioContext;
    if (!o.ctx && !Ctor) throw new Error("wfe: Web Audio is not available");
    this.ctx = o.ctx ?? new Ctor({ latencyHint: "interactive" });
    const ctx = this.ctx;
    this.panning = o.panning ?? "HRTF";
    this.maxVoices = o.maxVoices ?? 32;
    this.duckLevel = o.duck ?? 0.35;
    this.dist = {
      model: o.distance?.model ?? "inverse",
      ref: o.distance?.ref ?? 1.5,
      max: o.distance?.max ?? 60,
      rolloff: o.distance?.rolloff ?? 1
    };
    this.limiter = ctx.createDynamicsCompressor();
    setParams(this.limiter, { threshold: -1, knee: 0, ratio: 20, attack: 2e-3, release: 0.12 });
    this.compressor = ctx.createDynamicsCompressor();
    setParams(this.compressor, { threshold: -18, knee: 12, ratio: 3, attack: 0.01, release: 0.25 });
    this.master = ctx.createGain();
    this.master.connect(this.compressor);
    this.compressor.connect(this.limiter);
    this.limiter.connect(ctx.destination);
    for (const b of o.buses ?? DEFAULT_BUSES) {
      if (b === "master") continue;
      const g = ctx.createGain();
      if (b === "music" || b === "ambience") {
        const d = ctx.createGain();
        g.connect(d);
        d.connect(this.master);
        this.ducks[b] = d;
      } else g.connect(this.master);
      this.buses[b] = g;
    }
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = o.reverbLevel ?? 1;
    this.reverbReturn.connect(this.master);
    if (o.reverb) this.setReverb(o.reverb);
    this.voice = new VoiceQueue({
      play: (buf) => {
        const h = this.play(buf, { bus: this.buses.voice ? "voice" : "sfx" });
        return { stop: () => h.stop(0.04), ended: h.ended };
      },
      onDuck: (on) => this.duck(on)
    });
    if (o.pauseOnHidden !== false && typeof document !== "undefined") {
      const onVis = () => {
        this.hidden = document.visibilityState === "hidden";
        this.syncRunning();
      };
      document.addEventListener("visibilitychange", onVis);
      this.visCleanup = () => document.removeEventListener("visibilitychange", onVis);
    }
  }
  /** True once a gesture has resumed the context. */
  get isUnlocked() {
    return this.unlocked;
  }
  /** Context time. */
  get now() {
    return this.ctx.currentTime;
  }
  /** Resume the context from a user gesture (also primes iOS with a silent buffer). */
  async unlock() {
    const ctx = this.ctx;
    try {
      const b = ctx.createBuffer(1, 1, ctx.sampleRate);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(ctx.destination);
      s.onended = () => s.disconnect();
      s.start(0);
    } catch {
    }
    this.unlocked = true;
    if (!this.userSuspended && !this.hidden) await ctx.resume().catch(() => void 0);
    if (ctx.state === "running") this.unlockCleanup?.();
  }
  /** Install one-shot gesture listeners that call `unlock()` (pointerdown, keydown, touchend). */
  autoUnlock(target = typeof window !== "undefined" ? window : globalThis) {
    if (this.unlockCleanup) return;
    const evs = ["pointerdown", "keydown", "touchend", "mousedown"];
    const h = () => void this.unlock();
    for (const e of evs) target.addEventListener(e, h, { capture: true, passive: true });
    this.unlockCleanup = () => {
      for (const e of evs) target.removeEventListener(e, h, { capture: true });
      this.unlockCleanup = null;
    };
  }
  /** User-level pause (menus, context loss). */
  suspend() {
    this.userSuspended = true;
    this.syncRunning();
  }
  resume() {
    this.userSuspended = false;
    this.syncRunning();
  }
  /** Bus volume, smoothed over ~15 ms. */
  setVolume(bus, v) {
    const node = bus === "master" ? this.master : this.buses[bus];
    this.volumes[bus] = v;
    if (!node) return;
    const p = node.gain;
    const t = this.ctx.currentTime;
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
    p.setTargetAtTime(Math.max(0, v), t, 0.015);
  }
  getVolume(bus) {
    return this.volumes[bus] ?? 1;
  }
  /** Replace the reverb impulse (e.g. per zone). */
  setReverb(o) {
    if (o === null) {
      this.convolver?.disconnect();
      this.convolver = null;
      return;
    }
    const buf = o instanceof AudioBuffer ? o : createImpulse(this.ctx, o);
    if (!this.convolver) {
      this.convolver = this.ctx.createConvolver();
      this.convolver.connect(this.reverbReturn);
      for (const c of this.poolSpatial) c.send.connect(this.convolver);
      for (const c of this.poolFlat) c.send.connect(this.convolver);
      for (const v of this.active.values()) v.chain.send.connect(this.convolver);
    }
    this.convolver.buffer = buf;
  }
  setReverbLevel(v) {
    this.reverbReturn.gain.value = v;
  }
  /** Shared cached white noise (mono, deterministic per seed). */
  noise(seconds = 2, seed = 7) {
    const k = `${seconds}:${seed}`;
    let b = this.noiseCache.get(k);
    if (!b) {
      const len = Math.max(1, Math.round(seconds * this.ctx.sampleRate));
      b = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = b.getChannelData(0);
      const r = mulberry32(seed);
      for (let i = 0; i < len; i++) d[i] = r() * 2 - 1;
      this.noiseCache.set(k, b);
    }
    return b;
  }
  /** Bus input node (for game-side synthesis: oscillators, procedural sfx). */
  bus(name) {
    return name === "master" ? this.master : this.buses[name] ?? this.master;
  }
  /** Play a buffer. Returns a handle; one-shots clean themselves up when they end. */
  play(buf, o = {}) {
    const ctx = this.ctx;
    const spatial = !!o.at;
    if (!o.loop) this.enforceCap();
    const chain = this.takeChain(spatial);
    const busName = o.bus && this.buses[o.bus] ? o.bus : this.buses.sfx ? "sfx" : firstBus(this.buses);
    const out = this.buses[busName] ?? this.master;
    (chain.panner ?? chain.filter).connect(out);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = !!o.loop;
    src.playbackRate.value = o.rate ?? 1;
    if (o.detune) src.detune.value = o.detune;
    src.connect(chain.gain);
    const id = ++this.seq;
    let resolve;
    const ended = new Promise((r) => resolve = r);
    const v = {
      id,
      src,
      chain,
      bus: busName,
      loop: !!o.loop,
      userGain: o.gain ?? 1,
      lowpass: o.lowpass ?? OPEN_HZ,
      occlusion: 0,
      playing: true,
      handle: null,
      resolve,
      onEnded: o.onEnded
    };
    const when = o.when ?? ctx.currentTime;
    if (o.fadeIn && o.fadeIn > 0) {
      chain.gain.gain.setValueAtTime(0, when);
      chain.gain.gain.linearRampToValueAtTime(v.userGain, when + o.fadeIn);
    } else chain.gain.gain.value = v.userGain;
    chain.filter.frequency.value = v.lowpass;
    chain.send.gain.value = o.reverb ?? (spatial && this.convolver ? 0.25 : 0);
    if (chain.panner && o.at) {
      const p = chain.panner;
      p.refDistance = o.refDistance ?? this.dist.ref;
      p.maxDistance = o.maxDistance ?? this.dist.max;
      p.rolloffFactor = o.rolloff ?? this.dist.rolloff;
      writePos(p, o.at);
    }
    src.onended = () => this.finish(v);
    v.handle = this.makeHandle(v, ended);
    this.active.set(id, v);
    src.start(when, o.offset ?? 0);
    return v.handle;
  }
  /**
   * Named loop (ambience beds, machinery hum). Calling again with the same id and buffer updates gain and
   * position in place; a different buffer crossfades to it.
   */
  loop(id, buf, o = {}) {
    const cur = this.loops.get(id);
    if (cur && cur.v.playing) {
      if (cur.buf === buf) {
        if (o.gain !== void 0) cur.v.handle.setGain(o.gain, 0.1);
        if (o.at) cur.v.handle.setPosition(o.at);
        if (o.lowpass !== void 0) cur.v.handle.setLowpass(o.lowpass);
        if (o.reverb !== void 0) cur.v.handle.setReverb(o.reverb);
        return cur.v.handle;
      }
      cur.v.handle.stop(o.crossfade ?? 0.5);
    }
    const h = this.play(buf, { ...o, loop: true, fadeIn: o.fadeIn ?? o.crossfade ?? (cur ? 0.5 : 0) });
    const v = this.active.get(h.id);
    this.loops.set(id, { v, buf });
    return h;
  }
  stopLoop(id, fade = 0.3) {
    const cur = this.loops.get(id);
    if (!cur) return;
    this.loops.delete(id);
    cur.v.handle.stop(fade);
  }
  getLoop(id) {
    const cur = this.loops.get(id);
    return cur && cur.v.playing ? cur.v.handle : null;
  }
  /** Stop everything (optionally only one bus). */
  stopAll(bus, fade = 0.05) {
    for (const v of [...this.active.values()]) if (!bus || v.bus === bus) v.handle.stop(fade);
    if (!bus || bus === "voice") this.voice.stop();
  }
  /** Listener pose. Direct `.value` writes: zero automation events per frame. */
  setListener(pos, fwd, up = UP) {
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x;
      l.positionY.value = pos.y;
      l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x;
      l.forwardY.value = fwd.y;
      l.forwardZ.value = fwd.z;
      l.upX.value = up.x;
      l.upY.value = up.y;
      l.upZ.value = up.z;
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }
  /** Occlusion 0..1: lowpass (22 kHz → ~500 Hz, exponential) plus up to −8 dB. */
  occlude(h, amount) {
    const v = this.active.get(h.id);
    if (!v) return;
    const a = amount < 0 ? 0 : amount > 1 ? 1 : amount;
    if (Math.abs(a - v.occlusion) < 1e-3) return;
    v.occlusion = a;
    this.applyFilter(v);
    v.chain.gain.gain.value = v.userGain * (1 - 0.6 * a);
  }
  dispose() {
    this.stopAll(void 0, 0);
    this.unlockCleanup?.();
    this.visCleanup?.();
    void this.ctx.close().catch(() => void 0);
  }
  // ---------------------------------------------------------------------------
  syncRunning() {
    const want = this.unlocked && !this.userSuspended && !this.hidden;
    if (want && this.ctx.state === "suspended") void this.ctx.resume().catch(() => void 0);
    else if (!want && this.ctx.state === "running") void this.ctx.suspend().catch(() => void 0);
  }
  duck(on) {
    if (this.duckLevel >= 1) return;
    const t = this.ctx.currentTime;
    for (const k in this.ducks) {
      const p = this.ducks[k].gain;
      p.cancelScheduledValues(t);
      p.setValueAtTime(p.value, t);
      p.setTargetAtTime(on ? this.duckLevel : 1, t, on ? 0.08 : 0.4);
    }
  }
  applyFilter(v) {
    const occl = v.occlusion > 0 ? OPEN_HZ * Math.pow(500 / OPEN_HZ, v.occlusion) : OPEN_HZ;
    v.chain.filter.frequency.value = Math.min(v.lowpass, occl);
  }
  enforceCap() {
    let n = 0;
    let oldest = null;
    for (const v of this.active.values()) {
      if (v.loop) continue;
      n++;
      if (!oldest) oldest = v;
    }
    if (n >= this.maxVoices && oldest) oldest.handle.stop(0.02);
  }
  takeChain(spatial) {
    const pool = spatial ? this.poolSpatial : this.poolFlat;
    const c = pool.pop();
    if (c) return c;
    const ctx = this.ctx;
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.5;
    filter.frequency.value = OPEN_HZ;
    const send = ctx.createGain();
    send.gain.value = 0;
    gain.connect(filter);
    gain.connect(send);
    if (this.convolver) send.connect(this.convolver);
    let panner = null;
    if (spatial) {
      panner = ctx.createPanner();
      panner.panningModel = this.panning;
      panner.distanceModel = this.dist.model;
      filter.connect(panner);
    }
    return { gain, filter, send, panner };
  }
  releaseChain(c) {
    ;
    (c.panner ?? c.filter).disconnect();
    const t = this.ctx.currentTime;
    c.gain.gain.cancelScheduledValues(t);
    c.gain.gain.value = 1;
    c.send.gain.value = 0;
    c.filter.frequency.value = OPEN_HZ;
    const pool = c.panner ? this.poolSpatial : this.poolFlat;
    if (pool.length < 64) pool.push(c);
    else {
      c.gain.disconnect();
      c.filter.disconnect();
      c.send.disconnect();
      c.panner?.disconnect();
    }
  }
  finish(v) {
    if (!v.playing) return;
    v.playing = false;
    v.src.onended = null;
    try {
      v.src.disconnect();
    } catch {
    }
    this.active.delete(v.id);
    for (const [k, l] of this.loops) if (l.v === v) this.loops.delete(k);
    this.releaseChain(v.chain);
    v.onEnded?.();
    v.resolve();
  }
  makeHandle(v, ended) {
    const eng = this;
    return {
      id: v.id,
      ended,
      get playing() {
        return v.playing;
      },
      stop(fade = 0) {
        if (!v.playing) return;
        const t = eng.ctx.currentTime;
        if (fade > 0) {
          const g = v.chain.gain.gain;
          g.cancelScheduledValues(t);
          g.setValueAtTime(g.value, t);
          g.linearRampToValueAtTime(0, t + fade);
          try {
            v.src.stop(t + fade + 0.01);
          } catch {
            eng.finish(v);
          }
        } else {
          try {
            v.src.stop();
          } catch {
          }
          eng.finish(v);
        }
      },
      setPosition(p) {
        if (v.playing && v.chain.panner) writePos(v.chain.panner, p);
      },
      setGain(val, ramp = 0) {
        if (!v.playing) return;
        v.userGain = val;
        const target = val * (1 - 0.6 * v.occlusion);
        const g = v.chain.gain.gain;
        if (ramp > 0) {
          const t = eng.ctx.currentTime;
          g.cancelScheduledValues(t);
          g.setValueAtTime(g.value, t);
          g.linearRampToValueAtTime(target, t + ramp);
        } else g.value = target;
      },
      setRate(val) {
        if (v.playing) v.src.playbackRate.value = val;
      },
      setLowpass(hz) {
        if (!v.playing) return;
        v.lowpass = hz;
        eng.applyFilter(v);
      },
      setReverb(val) {
        if (v.playing) v.chain.send.gain.value = val;
      }
    };
  }
};
var UP = { x: 0, y: 1, z: 0 };
function writePos(p, at) {
  if (p.positionX) {
    p.positionX.value = at.x;
    p.positionY.value = at.y;
    p.positionZ.value = at.z;
  } else p.setPosition(at.x, at.y, at.z);
}
function setParams(c, o) {
  c.threshold.value = o.threshold;
  c.knee.value = o.knee;
  c.ratio.value = o.ratio;
  c.attack.value = o.attack;
  c.release.value = o.release;
}
function firstBus(b) {
  return Object.keys(b)[0] ?? "sfx";
}

// src/ui/TouchPad.ts
var now3 = () => typeof performance !== "undefined" ? performance.now() : Date.now();
var TouchPad = class {
  /** Stick vector, x right, y forward (screen up), magnitude ≤ 1 after deadzone remap. */
  stick = { x: 0, y: 0, active: false };
  /** Becomes true on the first touch (games switch HUD hints on it). */
  used = false;
  enabled = true;
  el;
  mode;
  radius;
  dead;
  fixedAt;
  split;
  lookScale;
  tapMs;
  tapPx;
  onTap;
  move = null;
  lookT = null;
  cx = 0;
  cy = 0;
  dx = 0;
  dy = 0;
  taps = 0;
  base = null;
  knob = null;
  cleanup = [];
  constructor(o) {
    this.el = o.element;
    this.mode = o.mode ?? "floating";
    this.radius = o.radius ?? 56;
    this.dead = o.deadzone ?? 0.12;
    this.fixedAt = o.fixedAt ?? { x: 96, y: 112 };
    this.split = o.split ?? 0.5;
    this.lookScale = o.lookScale ?? 1;
    this.tapMs = o.tapMs ?? 240;
    this.tapPx = o.tapPx ?? 12;
    this.onTap = o.onTap;
    this.el.style.touchAction = "none";
    if (o.visual !== false && typeof document !== "undefined") {
      this.buildVisual();
      if (this.mode === "fixed") requestAnimationFrame(() => this.paint());
    }
    const opts = { passive: false };
    this.listen(this.el, "pointerdown", this.onDown, opts);
    this.listen(window, "pointermove", this.onMove, opts);
    this.listen(window, "pointerup", this.onUp, opts);
    this.listen(window, "pointercancel", this.onUp, opts);
    this.listen(window, "blur", this.reset, opts);
  }
  /** Accumulated look pixels since the last call (added to `out`, then zeroed). Zero allocation. */
  look(out) {
    out.dx += this.dx * this.lookScale;
    out.dy += this.dy * this.lookScale;
    this.dx = 0;
    this.dy = 0;
  }
  /** Whether a tap happened since the last call. */
  consumeTap() {
    if (!this.taps) return false;
    this.taps = 0;
    return true;
  }
  /** Release every touch (blur, overlay opened). */
  reset = () => {
    this.move = null;
    this.lookT = null;
    this.stick.x = this.stick.y = 0;
    this.stick.active = false;
    this.dx = this.dy = 0;
    this.taps = 0;
    this.paint();
  };
  dispose() {
    for (const c of this.cleanup) c();
    this.cleanup.length = 0;
    this.base?.remove();
    this.base = this.knob = null;
  }
  // ---------------------------------------------------------------------------
  listen(t, type, h, o) {
    t.addEventListener(type, h, o);
    this.cleanup.push(() => t.removeEventListener(type, h, o));
  }
  local(e) {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  }
  onDown = (e) => {
    if (e.pointerType !== "touch" || !this.enabled) return;
    this.used = true;
    const p = this.local(e);
    const tr = { id: e.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, t0: now3(), moved: 0 };
    if (p.x < p.w * this.split) {
      if (this.move) return;
      this.move = tr;
      if (this.mode === "fixed") {
        this.cx = this.fixedAt.x;
        this.cy = p.h - this.fixedAt.y;
      } else {
        this.cx = p.x;
        this.cy = p.y;
      }
      this.stick.active = true;
      this.updateStick(p.x, p.y);
    } else {
      if (this.lookT) return;
      this.lookT = tr;
    }
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
    }
    e.preventDefault();
  };
  onMove = (e) => {
    if (e.pointerType !== "touch") return;
    if (this.move && e.pointerId === this.move.id) {
      const p = this.local(e);
      this.move.x = p.x;
      this.move.y = p.y;
      this.updateStick(p.x, p.y);
      e.preventDefault();
    } else if (this.lookT && e.pointerId === this.lookT.id) {
      const p = this.local(e);
      const mx = p.x - this.lookT.x;
      const my = p.y - this.lookT.y;
      this.lookT.x = p.x;
      this.lookT.y = p.y;
      this.lookT.moved += Math.abs(mx) + Math.abs(my);
      this.dx += mx;
      this.dy += my;
      e.preventDefault();
    }
  };
  onUp = (e) => {
    if (e.pointerType !== "touch") return;
    if (this.move && e.pointerId === this.move.id) {
      this.move = null;
      this.stick.x = this.stick.y = 0;
      this.stick.active = false;
      this.paint();
    } else if (this.lookT && e.pointerId === this.lookT.id) {
      const t = this.lookT;
      this.lookT = null;
      if (e.type === "pointerup" && now3() - t.t0 <= this.tapMs && t.moved <= this.tapPx) {
        this.taps++;
        this.onTap?.(t.x, t.y);
      }
    }
  };
  /** Recalibrate after rotation or a profile switch, without replacing
   * pointer listeners or stealing an active right-hand drag. */
  setStick(radius, deadzone = this.dead) {
    if (!(Number.isFinite(radius) && radius > 0 && deadzone >= 0 && deadzone < 1)) return;
    this.radius = radius;
    this.dead = deadzone;
    if (this.base && this.knob) {
      const k = Math.round(radius * 0.8);
      this.base.style.width = this.base.style.height = radius * 2 + "px";
      this.base.style.margin = -radius + "px 0 0 " + -radius + "px";
      this.knob.style.width = this.knob.style.height = k + "px";
      this.knob.style.margin = -k / 2 + "px 0 0 " + -k / 2 + "px";
    }
    if (this.move) this.updateStick(this.move.x, this.move.y);
    else this.paint();
  }
  updateStick(x, y) {
    let vx = (x - this.cx) / this.radius;
    let vy = (y - this.cy) / this.radius;
    const m = Math.hypot(vx, vy);
    if (m > 1) {
      vx /= m;
      vy /= m;
      if (this.mode === "floating") {
        this.cx = x - vx * this.radius;
        this.cy = y - vy * this.radius;
      }
    }
    const mag = Math.min(1, m);
    if (mag < this.dead) {
      this.stick.x = this.stick.y = 0;
    } else {
      const s = (mag - this.dead) / (1 - this.dead) / (mag || 1);
      this.stick.x = vx * s;
      this.stick.y = -vy * s;
    }
    this.paint();
  }
  buildVisual() {
    const base = document.createElement("div");
    base.className = "wfe-stick";
    const d = this.radius * 2;
    base.style.cssText = `position:absolute;width:${d}px;height:${d}px;margin:${-this.radius}px 0 0 ${-this.radius}px;border-radius:50%;border:2px solid rgba(255,255,255,.28);background:rgba(0,0,0,.12);pointer-events:none;display:none;z-index:5`;
    const knob = document.createElement("div");
    knob.className = "wfe-knob";
    const k = Math.round(this.radius * 0.8);
    knob.style.cssText = `position:absolute;left:50%;top:50%;width:${k}px;height:${k}px;margin:${-k / 2}px 0 0 ${-k / 2}px;border-radius:50%;background:rgba(255,255,255,.35)`;
    base.appendChild(knob);
    const parent = this.el.parentElement ?? document.body;
    if (parent !== document.body && getComputedStyle(parent).position === "static") parent.style.position = "relative";
    parent.appendChild(base);
    this.base = base;
    this.knob = knob;
  }
  paint() {
    if (!this.base || !this.knob) return;
    if (!this.stick.active && this.mode === "floating") {
      this.base.style.display = "none";
      return;
    }
    const off = this.el.offsetParent === this.base.parentElement ? { l: this.el.offsetLeft, t: this.el.offsetTop } : { l: 0, t: 0 };
    if (this.mode === "fixed" && !this.stick.active) {
      const h = this.el.clientHeight;
      this.cx = this.fixedAt.x;
      this.cy = h - this.fixedAt.y;
    }
    this.base.style.display = "block";
    this.base.style.left = `${off.l + this.cx}px`;
    this.base.style.top = `${off.t + this.cy}px`;
    this.knob.style.transform = `translate(${this.stick.x * this.radius}px,${-this.stick.y * this.radius}px)`;
  }
};

// src/ui/Input.ts
var TEXT_INPUT = /^(INPUT|TEXTAREA|SELECT)$/;
var Input = class {
  target;
  touch;
  sensitivity;
  invertY;
  dragLook;
  arrowLook;
  padLook;
  /** Set false to ignore all input (cutscenes); held states are released. */
  _enabled = true;
  _state = "unlocked";
  actions = /* @__PURE__ */ new Map();
  byKey = /* @__PURE__ */ new Map();
  byMouse = /* @__PURE__ */ new Map();
  heldKeys = /* @__PURE__ */ new Set();
  heldMouse = /* @__PURE__ */ new Set();
  padHeld = [];
  touchButtons = [];
  lockListeners = [];
  cleanup = [];
  spike;
  axes;
  ldx = 0;
  ldy = 0;
  dragging = false;
  padX = 0;
  padY = 0;
  padLX = 0;
  padLY = 0;
  arrowDx = 0;
  arrowDy = 0;
  lastUnlock = -1e9;
  constructor(o) {
    this.target = o.target;
    this.sensitivity = o.sensitivity ?? 1;
    this.invertY = !!o.invertY;
    this.dragLook = o.dragLook !== false;
    this.arrowLook = o.arrowLook ?? 600;
    this.padLook = o.padLook ?? 900;
    this.spike = o.spikeClamp ?? 250;
    this.axes = o.axes ?? { forward: "forward", back: "back", left: "left", right: "right" };
    for (const name of Object.keys(o.actions)) this.bind(name, o.actions[name]);
    const hasTouch = typeof navigator !== "undefined" && (navigator.maxTouchPoints > 0 || "ontouchstart" in window);
    const wantTouch = o.touch === void 0 ? hasTouch : !!o.touch;
    if (wantTouch) {
      const t = typeof o.touch === "object" ? o.touch : {};
      this.touch = new TouchPad({ element: this.target, ...t });
    } else this.touch = null;
    const doc = this.target.ownerDocument;
    this.on(doc, "pointerlockchange", this.onLockChange);
    this.on(doc, "pointerlockerror", this.onLockError);
    this.on(window, "keydown", this.onKeyDown);
    this.on(window, "keyup", this.onKeyUp);
    this.on(this.target, "mousedown", this.onMouseDown);
    this.on(window, "mouseup", this.onMouseUp);
    this.on(doc, "mousemove", this.onMouseMove);
    this.on(this.target, "contextmenu", ((e) => e.preventDefault()));
    this.on(window, "blur", this.releaseAll);
    this.on(doc, "visibilitychange", () => {
      if (doc.visibilityState === "hidden") this.releaseAll();
    });
    this.bindTouchButtons();
  }
  // --- actions ---------------------------------------------------------------
  /** Add or replace an action binding at runtime (rebinding menus). */
  bind(name, b) {
    this.unbind(name);
    const st = { binding: b, down: false, pressed: false, released: false, holds: 0 };
    this.actions.set(name, st);
    for (const k of b.keys ?? []) push(this.byKey, k, st);
    for (const m of b.mouse ?? []) push(this.byMouse, m, st);
  }
  unbind(name) {
    const st = this.actions.get(name);
    if (!st) return;
    for (const list of this.byKey.values()) remove(list, st);
    for (const list of this.byMouse.values()) remove(list, st);
    this.actions.delete(name);
  }
  binding(name) {
    return this.actions.get(name)?.binding;
  }
  /** Held right now. */
  down(a) {
    return this.actions.get(a)?.down ?? false;
  }
  /** Went down since the last `endFrame()` (or `consumePressed`). */
  pressed(a) {
    return this.actions.get(a)?.pressed ?? false;
  }
  /** Went up since the last `endFrame()`. */
  released(a) {
    return this.actions.get(a)?.released ?? false;
  }
  /** `pressed(a)`, clearing the edge so only one consumer sees it. */
  consumePressed(a) {
    const st = this.actions.get(a);
    if (!st || !st.pressed) return false;
    st.pressed = false;
    return true;
  }
  /** −1..1 from two actions (digital), e.g. `axis('left', 'right')`. */
  axis(neg, pos) {
    return (this.down(pos) ? 1 : 0) - (this.down(neg) ? 1 : 0);
  }
  /**
   * Movement intent (x right, y forward), merging keys, gamepad left stick and the touch stick.
   * Length ≤ 1. Writes into `out`.
   */
  move(out) {
    let x = this.axis(this.axes.left, this.axes.right) + this.padLX;
    let y = this.axis(this.axes.back, this.axes.forward) - this.padLY;
    if (this.touch?.stick.active) {
      x += this.touch.stick.x;
      y += this.touch.stick.y;
    }
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    out.x = x;
    out.y = y;
  }
  /** Accumulated look delta in pixels since the last call (sensitivity & invert applied). Zero allocation. */
  look(out) {
    out.dx = 0;
    out.dy = 0;
    if (this.touch) this.touch.look(out);
    out.dx += (this.ldx + this.arrowDx + this.padX) * this.sensitivity;
    out.dy += (this.ldy + this.arrowDy + this.padY) * this.sensitivity;
    if (this.invertY) out.dy = -out.dy;
    this.ldx = this.ldy = 0;
    this.arrowDx = this.arrowDy = this.padX = this.padY = 0;
  }
  /** Consume all look channels once in radians. This alternative to look()
   * preserves native pointer deltas for physical dragging. Rates replace
   * pixel sensitivity; gain is the user's dimensionless adjustment.
   * If pan is supplied, write keyboard / stick angular travel there and
   * leave only direct mouse and touch travel in out. */
  lookRadians(out, rates, gain = 1, pointer, pan) {
    if (pointer) {
      pointer.x = this.ldx;
      pointer.y = this.ldy;
    }
    out.dx = out.dy = 0;
    this.touch?.look(out);
    const scale = this.locked ? rates.mouse : rates.drag;
    const pad = this.padLook > 0 ? rates.stick / this.padLook : 0;
    const arrow = this.arrowLook > 0 ? 1 / this.arrowLook : 0;
    const gainY = gain * (this.invertY ? -1 : 1);
    const dx = (this.padX * pad + this.arrowDx * arrow * rates.horizontal) * gain;
    const dy = (this.padY * pad + this.arrowDy * arrow * rates.vertical) * gainY;
    out.dx = (out.dx * rates.touch + this.ldx * scale) * gain + (pan ? 0 : dx);
    out.dy = (out.dy * rates.touch + this.ldy * scale) * gainY + (pan ? 0 : dy);
    if (pan) {
      pan.dx = dx;
      pan.dy = dy;
    }
    this.ldx = this.ldy = 0;
    this.arrowDx = this.arrowDy = this.padX = this.padY = 0;
  }
  /** Per-frame integration: gamepad poll, arrow-key look, touch taps. Call once before reading. */
  update(dt) {
    if (!this._enabled) return;
    if (this.arrowLook > 0) {
      const ax = (this.heldKeys.has("ArrowRight") ? 1 : 0) - (this.heldKeys.has("ArrowLeft") ? 1 : 0);
      const ay = (this.heldKeys.has("ArrowDown") ? 1 : 0) - (this.heldKeys.has("ArrowUp") ? 1 : 0);
      this.arrowDx += ax * this.arrowLook * dt;
      this.arrowDy += ay * this.arrowLook * dt;
    }
    if (this.touch && this.touch.consumeTap()) {
      for (const st of this.actions.values()) if (st.binding.touch === "tap") this.edge(st);
    }
    this.pollPad(dt);
  }
  /** Clear `pressed`/`released` edges. Call at the end of each frame. */
  endFrame() {
    for (const st of this.actions.values()) {
      st.pressed = false;
      st.released = false;
    }
  }
  get enabled() {
    return this._enabled;
  }
  set enabled(v) {
    if (v === this._enabled) return;
    this._enabled = v;
    if (!v) this.releaseAll();
    if (this.touch) this.touch.enabled = v;
  }
  // --- pointer lock --------------------------------------------------------
  get lockState() {
    return this._state;
  }
  get locked() {
    return this._state === "locked";
  }
  /** Whether the user is on touch (no pointer lock needed). */
  get touchMode() {
    return !!this.touch?.used;
  }
  /** Request pointer lock (call from a user gesture). Resolves with the resulting lock state. */
  lock() {
    if (this._state === "locked") return Promise.resolve(true);
    if (this.touchMode || typeof this.target.requestPointerLock !== "function") return Promise.resolve(false);
    if (performance.now() - this.lastUnlock < 1100) return Promise.resolve(false);
    if (this._state === "requesting") return this.waitLock();
    this._state = "requesting";
    const wait2 = this.waitLock();
    try {
      const r = this.target.requestPointerLock();
      if (r && typeof r.catch === "function") {
        r.catch(() => {
          if (this._state === "requesting") this.setState("unlocked");
        });
      }
    } catch {
      this.setState("unlocked");
    }
    return wait2;
  }
  unlock() {
    if (this._state === "requesting") this.setState("unlocked");
    const doc = this.target.ownerDocument;
    if (doc.pointerLockElement === this.target) doc.exitPointerLock();
  }
  /** Subscribe to lock changes. Returns an unsubscribe function. */
  onLock(cb) {
    this.lockListeners.push(cb);
    return () => remove(this.lockListeners, cb);
  }
  /** Release every held key/button and zero look (blur, overlay, visibility). */
  releaseAll = () => {
    this.heldKeys.clear();
    this.heldMouse.clear();
    this.padHeld.length = 0;
    for (const st of this.actions.values()) {
      if (st.down) st.released = true;
      st.down = false;
      st.holds = 0;
    }
    this.dragging = false;
    this.ldx = this.ldy = this.arrowDx = this.arrowDy = this.padX = this.padY = 0;
    this.padLX = this.padLY = 0;
    this.touch?.reset();
  };
  dispose() {
    this.unlock();
    for (const c of this.cleanup) c();
    this.cleanup.length = 0;
    this.touch?.dispose();
  }
  // ---------------------------------------------------------------------------
  on(t, type, h) {
    t.addEventListener(type, h);
    this.cleanup.push(() => t.removeEventListener(type, h));
  }
  waitLock() {
    return new Promise((resolve) => {
      const off = this.onLock((locked) => {
        off();
        resolve(locked);
      });
    });
  }
  setState(s) {
    const was = this._state === "locked";
    this._state = s;
    const is = s === "locked";
    if (was && !is) this.lastUnlock = performance.now();
    if (was !== is || s === "unlocked") {
      if (!is) this.releaseMouse();
      const ls = this.lockListeners.slice();
      for (const cb of ls) cb(is);
    }
  }
  onLockChange = () => {
    const locked = this.target.ownerDocument.pointerLockElement === this.target;
    if (locked && this._state !== "locked") this.setState("locked");
    else if (!locked && this._state !== "unlocked") this.setState("unlocked");
  };
  onLockError = () => {
    if (this._state !== "locked") this.setState("unlocked");
  };
  hold(st) {
    st.holds++;
    if (!st.down) this.edge(st);
  }
  edge(st) {
    st.down = st.holds > 0;
    st.pressed = true;
  }
  unhold(st) {
    st.holds = Math.max(0, st.holds - 1);
    if (st.holds === 0 && st.down) {
      st.down = false;
      st.released = true;
    }
  }
  releaseMouse() {
    for (const b of this.heldMouse) for (const st of this.byMouse.get(b) ?? []) this.unhold(st);
    this.heldMouse.clear();
    this.dragging = false;
  }
  onKeyDown = (e) => {
    if (!this._enabled || isTextTarget(e.target)) return;
    const list = this.byKey.get(e.code);
    if (e.code !== "Escape" && (list?.length || this.arrowLook > 0 && e.code.startsWith("Arrow"))) e.preventDefault();
    if (e.repeat || this.heldKeys.has(e.code)) return;
    this.heldKeys.add(e.code);
    if (list) for (const st of list) this.hold(st);
  };
  onKeyUp = (e) => {
    if (!this.heldKeys.delete(e.code)) return;
    const list = this.byKey.get(e.code);
    if (list) for (const st of list) this.unhold(st);
  };
  onMouseDown = (e) => {
    if (!this._enabled) return;
    if (this._state !== "locked" && this.dragLook) this.dragging = true;
    if (this.heldMouse.has(e.button)) return;
    const list = this.byMouse.get(e.button);
    if (!list) return;
    let any = false;
    for (const st of list) {
      if (this._state === "locked" || st.binding.mouseUnlocked) {
        this.hold(st);
        any = true;
      }
    }
    if (any) this.heldMouse.add(e.button);
  };
  onMouseUp = (e) => {
    if (e.buttons === 0) this.dragging = false;
    if (!this.heldMouse.delete(e.button)) return;
    for (const st of this.byMouse.get(e.button) ?? []) this.unhold(st);
  };
  onMouseMove = (e) => {
    if (!this._enabled) return;
    if (this._state === "locked" || this.dragging && e.buttons !== 0) {
      const c = this.spike;
      const mx = e.movementX;
      const my = e.movementY;
      this.ldx += mx > c ? c : mx < -c ? -c : mx;
      this.ldy += my > c ? c : my < -c ? -c : my;
    }
  };
  bindTouchButtons() {
    const doc = this.target.ownerDocument;
    for (const st of this.actions.values()) {
      const sel = st.binding.touch;
      if (!sel || sel === "tap") continue;
      let el = null;
      try {
        el = doc.querySelector(sel);
      } catch {
        el = null;
      }
      if (!el) continue;
      const rec = { el, st, id: -1 };
      this.touchButtons.push(rec);
      const down = (e) => {
        const pe = e;
        if (!this._enabled || rec.id !== -1) return;
        rec.id = pe.pointerId;
        this.hold(st);
        e.preventDefault();
        e.stopPropagation();
      };
      const up = (e) => {
        if (e.pointerId !== rec.id) return;
        rec.id = -1;
        this.unhold(st);
      };
      this.on(el, "pointerdown", down);
      this.on(window, "pointerup", up);
      this.on(window, "pointercancel", up);
    }
  }
  pollPad(dt) {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return;
    let pads;
    try {
      pads = navigator.getGamepads();
    } catch {
      return;
    }
    let gp = null;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) {
        gp = pads[i];
        break;
      }
    }
    if (!gp) {
      this.padLX = this.padLY = 0;
      return;
    }
    const dz = (v) => Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85;
    this.padLX = dz(gp.axes[0] ?? 0);
    this.padLY = dz(gp.axes[1] ?? 0);
    this.padX += dz(gp.axes[2] ?? 0) * this.padLook * dt;
    this.padY += dz(gp.axes[3] ?? 0) * this.padLook * dt;
    const btn = gp.buttons;
    for (let b = 0; b < btn.length; b++) {
      const on = btn[b].pressed;
      if (on === !!this.padHeld[b]) continue;
      this.padHeld[b] = on;
      for (const st of this.actions.values()) {
        const pb = st.binding.pad;
        if (!pb || pb.indexOf(b) < 0) continue;
        if (on) this.hold(st);
        else this.unhold(st);
      }
    }
  }
};
function isTextTarget(t) {
  const el = t;
  return !!el && !!el.tagName && (TEXT_INPUT.test(el.tagName) || el.isContentEditable);
}
function push(m, k, v) {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
}
function remove(list, v) {
  const i = list.indexOf(v);
  if (i >= 0) list.splice(i, 1);
}

// src/save/SaveStore.ts
var MemoryStorage = class {
  m = /* @__PURE__ */ new Map();
  getItem(k) {
    return this.m.has(k) ? this.m.get(k) : null;
  }
  setItem(k, v) {
    this.m.set(k, v);
  }
  removeItem(k) {
    this.m.delete(k);
  }
};
function probeLocalStorage() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return null;
    const k = "__wfe_probe__";
    ls.setItem(k, "1");
    ls.removeItem(k);
    return ls;
  } catch {
    return null;
  }
}
var SaveStore = class {
  key;
  version;
  migrate;
  storage;
  _persistent;
  onFallback;
  validate;
  notified = false;
  stopAuto = null;
  constructor(key, version, migrate = {}, o = {}) {
    this.key = key;
    this.version = version;
    this.migrate = migrate;
    this.onFallback = o.onFallback;
    this.validate = o.validate;
    const s = o.storage === void 0 ? probeLocalStorage() : o.storage;
    this.storage = s ?? new MemoryStorage();
    this._persistent = !!s;
  }
  /** False when saves only live in memory for this session. */
  get persistent() {
    return this._persistent;
  }
  /** Load and migrate. Returns null when absent, unreadable, from a newer version, or unmigratable. */
  load() {
    let raw;
    try {
      raw = this.storage.getItem(this.key);
    } catch (err) {
      this.fallback(err);
      raw = this.storage.getItem(this.key);
    }
    if (raw === null) return null;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
    const env = isEnvelope(parsed) ? parsed : { v: 0, d: parsed };
    if (env.v > this.version) return null;
    let data = env.d;
    for (let v = env.v; v < this.version; v++) {
      const step = this.migrate[v];
      if (!step) return null;
      try {
        data = step(data);
      } catch {
        return null;
      }
      if (data === null || data === void 0) return null;
    }
    if (this.validate && !this.validate(data)) return null;
    return data;
  }
  /** Persist. Returns false when the write had to go to memory (quota / storage disabled). */
  save(v) {
    const text = JSON.stringify({ v: this.version, t: Date.now(), d: v });
    try {
      this.storage.setItem(this.key, text);
      return this._persistent;
    } catch (err) {
      this.fallback(err);
      this.storage.setItem(this.key, text);
      return false;
    }
  }
  clear() {
    try {
      this.storage.removeItem(this.key);
    } catch {
    }
  }
  /** Timestamp of the stored save (ms), or null. */
  savedAt() {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return null;
      const p = JSON.parse(raw);
      return isEnvelope(p) && typeof p.t === "number" ? p.t : null;
    } catch {
      return null;
    }
  }
  /**
   * Save `get()` every `everySec` seconds and on `pagehide` / tab hidden. `get` may return null/undefined to
   * skip (e.g. on the title screen). Returns a stop function; calling again replaces the previous autosave.
   */
  autosave(get, everySec) {
    this.stopAuto?.();
    const tick = () => {
      try {
        const v = get();
        if (v !== null && v !== void 0) this.save(v);
      } catch (err) {
        console.warn("wfe: autosave failed", err);
      }
    };
    const id = everySec > 0 ? setInterval(tick, everySec * 1e3) : null;
    const g = globalThis;
    const onVis = () => {
      if (g.document?.visibilityState === "hidden") tick();
    };
    g.addEventListener?.("pagehide", tick);
    g.document?.addEventListener?.("visibilitychange", onVis);
    const stop = () => {
      if (id !== null) clearInterval(id);
      g.removeEventListener?.("pagehide", tick);
      g.document?.removeEventListener?.("visibilitychange", onVis);
      if (this.stopAuto === stop) this.stopAuto = null;
    };
    this.stopAuto = stop;
    return stop;
  }
  fallback(reason) {
    if (this._persistent) {
      const mem = new MemoryStorage();
      try {
        const cur = this.storage.getItem(this.key);
        if (cur !== null) mem.setItem(this.key, cur);
      } catch {
      }
      this.storage = mem;
      this._persistent = false;
    } else if (!(this.storage instanceof MemoryStorage)) {
      this.storage = new MemoryStorage();
    }
    if (!this.notified) {
      this.notified = true;
      this.onFallback?.(reason);
    }
  }
};
function isEnvelope(p) {
  return !!p && typeof p === "object" && !Array.isArray(p) && typeof p.v === "number" && "d" in p && Object.keys(p).every((k) => k === "v" || k === "t" || k === "d");
}
export {
  AssetManager,
  Atmosphere,
  AudioEngine,
  AutoExposure,
  BODY_CAMERA,
  BakeCache,
  BakeHost,
  BodyCamera,
  CameraPose,
  CameraRig,
  CameraTransition,
  CanvasSurface,
  CarryController,
  ContextGuard,
  DEFAULT_TIERS,
  DetentedDial,
  DynamicResolution,
  Engine,
  EntityBus,
  Escalator,
  FOOTSTEP_SURFACES,
  FastBloomNode,
  FirstPersonController,
  FlashlightRig,
  GripInput,
  GripMemory,
  HALF_PI,
  I18n,
  Input,
  InstancePool,
  InteractionSystem,
  Inventory,
  LIGHTSTYLE_PRESETS,
  LeverStroke,
  LightRig,
  LightStyle,
  LinearTravel,
  LiveMonitor,
  Loop,
  MASK_ALL,
  MASK_DOOR,
  MASK_PHYSICS,
  MASK_SIGHT,
  MASK_SOLID,
  MATERIAL_NAMES,
  ObservationWatcher,
  OverlayManager,
  PI,
  PROP_KINDS,
  ParticlePool,
  Payload,
  PerformanceMeter,
  PlanarReflection,
  PoseHistory,
  PrefabKit,
  RailStroke,
  RenderPipeline2 as RenderPipeline,
  SFX_INFO,
  SFX_PRESETS,
  SaveStore,
  SceneBuilder,
  SeamlessLoopSystem,
  SequencePlayer,
  SoundLibrary,
  SpatialWorld,
  Spring,
  Stats,
  SystemUI,
  TAU,
  TileNoise,
  TouchPad,
  ViewLightMount,
  ViewModel,
  VoiceQueue,
  acesFilm,
  applyEase,
  applyWfeSignature,
  applyWorldUVs,
  bodyCameraInput,
  buildDefaultGradeNode,
  catmullRom,
  clamp,
  clearTextCache,
  collectTransfers,
  containsPoint,
  createBrushGeometry,
  createDoor,
  createFlashlightCookie,
  createImpulse,
  createLcg,
  createLightFixture,
  createMaterialLibrary,
  createMonitorMaterial,
  createProp,
  createReflectorCookie,
  createRng,
  createSkyDome,
  createSwitch,
  createUITheme,
  createWeatheringUniforms,
  cylinderGeometry,
  damp,
  decodeBase64Sliced,
  drawBox,
  drawText,
  drawUIGlyph,
  ease,
  fastBloom,
  fillImpulse,
  filmGrain,
  fitText,
  footstepPresetFor,
  generateMaterialPixels,
  generateSfxSamples,
  gripReach,
  guessMime,
  hash12,
  insetRect,
  intersectRects,
  lightStyleLetter,
  linearToSrgb,
  materialInfo,
  measureLuminance,
  measureTextBlock,
  meterUVs,
  mix,
  mulberry32,
  noise1,
  parseLightStyle,
  performanceSetting,
  pickDefaultTier,
  planarReflectionNode,
  probeCaps,
  projectTrack,
  resolveLightStyle,
  sampleLightStyle,
  scratch,
  triangularDither,
  vignette,
  wfeOpticalGrade,
  wrapAngle,
  wrapText
};
