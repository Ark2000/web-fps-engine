/**
 * Shared contract between `BakeHost` (runtime) and `wfe build` (which bundles the game's `bakeEntry`).
 *
 * A bake job is a pure function over typed arrays. It may return its result directly, return a Promise,
 * or be a generator that `yield`s periodically: generators let the main-thread fallback run the very same
 * code in 8 ms time slices (in a worker the generator is simply drained).
 *
 * The bake entry module exports its jobs either as named exports or as `export default { jobName: fn }`.
 */
export type BakeResult = ImageData | ArrayBuffer | ArrayBufferView | Record<string, unknown> | unknown;
export type BakeJob<P = any, R = BakeResult> = (params: P) => R | Promise<R> | Generator<unknown, R, unknown>;
export type BakeJobs = Record<string, BakeJob>;
/** Element id of the inert block carrying the bundled bake worker source. */
export declare const BAKE_SCRIPT_ID = "wfe-bake";
/** Script type of that block (never executed by the parser). */
export declare const BAKE_SCRIPT_TYPE = "application/wfe-bake";
/**
 * Worker runtime appended by `wfe build` after the bundled bake module (which must define a global
 * `__wfeBakeJobs`). Kept ES2017-compatible and dependency-free.
 */
export declare const BAKE_WORKER_RUNTIME = ";(function () {\n  var jobs = self.__wfeBakeJobs || {};\n  function transfers(r) {\n    var out = [], seen = new Set();\n    function add(b) { if (b && b instanceof ArrayBuffer && !seen.has(b)) { seen.add(b); out.push(b); } }\n    function visit(v, depth) {\n      if (!v || typeof v !== \"object\") return;\n      if (v instanceof ArrayBuffer) return add(v);\n      if (ArrayBuffer.isView(v)) return add(v.buffer);\n      if (typeof ImageData !== \"undefined\" && v instanceof ImageData) return add(v.data.buffer);\n      if (depth > 1) return;\n      if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) visit(v[i], depth + 1); return; }\n      for (var k in v) visit(v[k], depth + 1);\n    }\n    visit(r, 0);\n    return out;\n  }\n  self.onmessage = function (e) {\n    var d = e.data;\n    Promise.resolve().then(function () {\n      var fn = jobs[d.job];\n      if (typeof fn !== \"function\") throw new Error(\"wfe: unknown bake job \" + d.job);\n      var r = fn(d.params);\n      if (r && typeof r.next === \"function\" && typeof r[Symbol.iterator] === \"function\") {\n        var s; do { s = r.next(); } while (!s.done); r = s.value;\n      }\n      return r;\n    }).then(function (r) {\n      self.postMessage({ id: d.id, ok: true, result: r }, transfers(r));\n    }, function (err) {\n      self.postMessage({ id: d.id, ok: false, error: String((err && err.stack) || err) });\n    });\n  };\n  self.postMessage({ ready: true, jobs: Object.keys(jobs) });\n})();";
/** Collect transferable buffers from a bake result (main-thread twin of the worker helper). */
export declare function collectTransfers(r: unknown): ArrayBuffer[];
export declare function isIterator(r: unknown): r is Generator<unknown, unknown, unknown>;
