/**
 * In-page WebGL / frame / long-task / audio instrumentation, injected with `addInitScript` before any game
 * code runs (every frame, including sandboxed `srcdoc` iframes). It needs no cooperation from the game, so
 * the same numbers are measured on today's unmodified builds (M0 baseline) and on engine builds.
 *
 * Exposes `window.__wfeBench`:
 * - per frame (while recording): frame delta ms, draw calls, triangles (instancing-aware, all GL contexts)
 * - `drawFrames` counter (frames in which anything was drawn) → loop-alive detection
 * - long tasks (PerformanceObserver), context lost/restored counts, AudioContexts, errors, CSP violations
 * - `lose()` / `restore()` via `WEBGL_lose_context` on every captured context
 */

export interface BenchRaw {
  frames: number[]
  draws: number[]
  tris: number[]
  longTasks: { start: number; duration: number }[]
  drawFrames: number
  firstDrawAt: number
  lost: number
  restored: number
  audio: string[]
  errors: string[]
  csp: string[]
  contexts: number
}

export const INSTRUMENT_SCRIPT = String.raw`(() => {
  if (window.__wfeBench) return;
  var B = window.__wfeBench = {
    fBuf: null, dBuf: null, tBuf: null, n: 0, longTasks: [], bootLongTasks: [],
    curDraws: 0, curTris: 0, drawFrames: 0, firstDrawAt: -1,
    lost: 0, restored: 0, contexts: [], audioCtx: [], errors: [], csp: [], recording: false, max: 100000
  };
  function prims(mode, count, inst) {
    inst = inst || 1;
    if (mode === 4) return Math.floor(count / 3) * inst;           // TRIANGLES
    if (mode === 5 || mode === 6) return Math.max(0, count - 2) * inst; // STRIP / FAN
    return 0;
  }
  function wrap(obj, name, pre) {
    var orig = obj && obj[name];
    if (typeof orig !== 'function' || orig.__wfe) return;
    var w = function () { pre.apply(this, arguments); return orig.apply(this, arguments); };
    w.__wfe = true;
    obj[name] = w;
  }
  [window.WebGL2RenderingContext, window.WebGLRenderingContext].forEach(function (C) {
    if (!C) return;
    var p = C.prototype;
    wrap(p, 'drawArrays', function (m, f, c) { B.curDraws++; B.curTris += prims(m, c); });
    wrap(p, 'drawElements', function (m, c) { B.curDraws++; B.curTris += prims(m, c); });
    wrap(p, 'drawArraysInstanced', function (m, f, c, i) { B.curDraws++; B.curTris += prims(m, c, i); });
    wrap(p, 'drawElementsInstanced', function (m, c, t, o, i) { B.curDraws++; B.curTris += prims(m, c, i); });
    wrap(p, 'drawRangeElements', function (m, s, e, c) { B.curDraws++; B.curTris += prims(m, c); });
    var ge = p.getExtension;
    p.getExtension = function (name) {
      var ext = ge.apply(this, arguments);
      if (ext && /multi_draw/i.test(String(name)) && !ext.__wfe) {
        ext.__wfe = true;
        wrap(ext, 'multiDrawArraysWEBGL', function (m, f, fo, c, co, n) {
          B.curDraws += n; for (var k = 0; k < n; k++) B.curTris += prims(m, c[co + k]);
        });
        wrap(ext, 'multiDrawElementsWEBGL', function (m, c, co, t, o, oo, n) {
          B.curDraws += n; for (var k = 0; k < n; k++) B.curTris += prims(m, c[co + k]);
        });
        wrap(ext, 'multiDrawArraysInstancedWEBGL', function (m, f, fo, c, co, ic, ico, n) {
          B.curDraws += n; for (var k = 0; k < n; k++) B.curTris += prims(m, c[co + k], ic[ico + k]);
        });
        wrap(ext, 'multiDrawElementsInstancedWEBGL', function (m, c, co, t, o, oo, ic, ico, n) {
          B.curDraws += n; for (var k = 0; k < n; k++) B.curTris += prims(m, c[co + k], ic[ico + k]);
        });
      }
      return ext;
    };
  });
  function capture(canvas, ctx, type) {
    if (!ctx || !/webgl/i.test(type) || B.contexts.indexOf(ctx) >= 0) return;
    B.contexts.push(ctx);
    if (canvas.addEventListener) {
      canvas.addEventListener('webglcontextlost', function () { B.lost++; });
      canvas.addEventListener('webglcontextrestored', function () { B.restored++; });
    }
  }
  [window.HTMLCanvasElement, window.OffscreenCanvas].forEach(function (C) {
    if (!C) return;
    var gc = C.prototype.getContext;
    C.prototype.getContext = function (type) {
      var ctx = gc.apply(this, arguments);
      capture(this, ctx, String(type));
      return ctx;
    };
  });
  var raf = window.requestAnimationFrame.bind(window), last = 0;
  function tick(t) {
    if (B.curDraws > 0) {
      B.drawFrames++;
      if (B.firstDrawAt < 0) B.firstDrawAt = performance.now();
    }
    // Preallocated typed buffers: recording itself allocates nothing per frame.
    if (B.recording && last && B.n < B.fBuf.length) {
      B.fBuf[B.n] = t - last; B.dBuf[B.n] = B.curDraws; B.tBuf[B.n] = B.curTris; B.n++;
    }
    B.curDraws = 0; B.curTris = 0; last = t;
    raf(tick);
  }
  raf(tick);
  try {
    new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (e) {
        var rec = { start: e.startTime, duration: e.duration };
        (B.recording ? B.longTasks : B.bootLongTasks).push(rec);
      });
    }).observe({ type: 'longtask', buffered: true });
  } catch (e) {}
  ['AudioContext', 'webkitAudioContext'].forEach(function (n) {
    var AC = window[n];
    if (!AC) return;
    var Sub = function () { var c = new (Function.prototype.bind.apply(AC, [null].concat([].slice.call(arguments))))(); B.audioCtx.push(c); return c; };
    Sub.prototype = AC.prototype;
    try { Object.defineProperty(window, n, { value: Sub, configurable: true, writable: true }); } catch (e) {}
  });
  window.addEventListener('error', function (e) { B.errors.push(String(e.message || e.error || e)); });
  window.addEventListener('unhandledrejection', function (e) { B.errors.push('unhandledrejection: ' + String(e.reason && (e.reason.stack || e.reason.message) || e.reason)); });
  document.addEventListener('securitypolicyviolation', function (e) { B.csp.push(e.violatedDirective + ' ' + e.blockedURI); });
  B.start = function (cap) {
    cap = Math.max(1, Math.min(B.max, cap || 20000));
    B.fBuf = new Float64Array(cap); B.dBuf = new Uint32Array(cap); B.tBuf = new Float64Array(cap);
    B.n = 0; B.longTasks = []; last = 0; B.recording = true;
  };
  Object.defineProperty(B, 'recorded', { get: function () { return B.n; } });
  B.stop = function () { B.recording = false; return B.raw(); };
  B.raw = function () {
    var n = B.n, sl = function (a) { return a ? Array.prototype.slice.call(a.subarray(0, n)) : []; };
    return { frames: sl(B.fBuf), draws: sl(B.dBuf), tris: sl(B.tBuf), longTasks: B.longTasks, drawFrames: B.drawFrames,
      firstDrawAt: B.firstDrawAt, lost: B.lost, restored: B.restored,
      audio: B.audioCtx.map(function (c) { return c.state; }), errors: B.errors.slice(), csp: B.csp.slice(),
      contexts: B.contexts.length };
  };
  B.exts = [];
  B.lose = function () {
    B.exts = B.contexts.map(function (c) { return c.getExtension('WEBGL_lose_context'); }).filter(Boolean);
    B.exts.forEach(function (e) { e.loseContext(); });
    return B.exts.length;
  };
  B.restore = function () { B.exts.forEach(function (e) { e.restoreContext(); }); return B.exts.length; };
})();`

export interface FrameStats {
  frames: number
  fps: number
  meanMs: number
  p50: number
  p95: number
  p99: number
  maxMs: number
  hitches: number
  draws: { mean: number; max: number }
  tris: { mean: number; max: number }
  longTasks: { count: number; totalMs: number; maxMs: number }
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))
  return sorted[i]
}

const round = (n: number, d = 2): number => Math.round(n * 10 ** d) / 10 ** d

export function frameStats(raw: Pick<BenchRaw, 'frames' | 'draws' | 'tris' | 'longTasks'>): FrameStats {
  const f = raw.frames
  const sorted = [...f].sort((a, b) => a - b)
  const sum = f.reduce((a, b) => a + b, 0)
  const mean = f.length ? sum / f.length : 0
  const avg = (a: number[]): number => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
  const max = (a: number[]): number => a.reduce((x, y) => (y > x ? y : x), 0)
  return {
    frames: f.length,
    fps: round(mean ? 1000 / mean : 0, 1),
    meanMs: round(mean),
    p50: round(quantile(sorted, 0.5)),
    p95: round(quantile(sorted, 0.95)),
    p99: round(quantile(sorted, 0.99)),
    maxMs: round(sorted[sorted.length - 1] ?? 0),
    hitches: f.filter((x) => x > 33.4).length,
    draws: { mean: round(avg(raw.draws), 1), max: max(raw.draws) },
    tris: { mean: Math.round(avg(raw.tris)), max: max(raw.tris) },
    longTasks: {
      count: raw.longTasks.length,
      totalMs: round(raw.longTasks.reduce((a, t) => a + t.duration, 0), 1),
      maxMs: round(max(raw.longTasks.map((t) => t.duration)), 1),
    },
  }
}
