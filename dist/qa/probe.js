import {
  formatPerf,
  quickPerf,
  sampleFrames
} from "../chunk-GVY6SYA6.js";

// src/qa/probe.ts
var TEST = typeof __TEST__ !== "undefined" && __TEST__;
function installProbe(ctx) {
  if (!TEST) return void 0;
  const g = globalThis;
  const probe = {
    version: 1,
    get stats() {
      return ctx.stats ?? ctx.engine?.stats ?? null;
    },
    get marks() {
      if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") return [];
      const out = [];
      for (const e of performance.getEntriesByType("mark")) {
        if (e.name.startsWith("wfe:")) out.push({ name: e.name.slice(4), t: e.startTime });
      }
      return out;
    },
    get assets() {
      return ctx.assets?.memory ?? null;
    },
    get renderer() {
      return ctx.engine?.renderer?.info ?? null;
    },
    get engine() {
      return ctx.engine ?? null;
    },
    set engine(v) {
      ctx.engine = v;
    },
    get pipe() {
      return ctx.pipe ?? null;
    },
    set pipe(v) {
      ctx.pipe = v;
    },
    get audio() {
      return ctx.audio ?? null;
    },
    set audio(v) {
      ctx.audio = v;
    },
    get game() {
      return ctx.game ?? null;
    },
    set game(v) {
      ctx.game = v;
    },
    counters: {},
    ready: false,
    ctx
  };
  g.__wfe = probe;
  if (typeof performance !== "undefined" && typeof performance.mark === "function") performance.mark("wfe:probe");
  return probe;
}
function probeReady() {
  if (!TEST) return;
  const g = globalThis;
  if (g.__wfe) g.__wfe.ready = true;
  if (typeof performance !== "undefined" && typeof performance.mark === "function") performance.mark("wfe:ready");
}
export {
  formatPerf,
  installProbe,
  probeReady,
  quickPerf,
  sampleFrames
};
