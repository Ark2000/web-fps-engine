/**
 * Shared contract between `BakeHost` (runtime) and `wfe build` (which bundles the game's `bakeEntry`).
 *
 * A bake job is a pure function over typed arrays. It may return its result directly, return a Promise,
 * or be a generator that `yield`s periodically: generators let the main-thread fallback run the very same
 * code in 8 ms time slices (in a worker the generator is simply drained).
 *
 * The bake entry module exports its jobs either as named exports or as `export default { jobName: fn }`.
 */

export type BakeResult = ImageData | ArrayBuffer | ArrayBufferView | Record<string, unknown> | unknown
export type BakeJob<P = any, R = BakeResult> = (params: P) => R | Promise<R> | Generator<unknown, R, unknown>
export type BakeJobs = Record<string, BakeJob>

/** Element id of the inert block carrying the bundled bake worker source. */
export const BAKE_SCRIPT_ID = 'wfe-bake'
/** Script type of that block (never executed by the parser). */
export const BAKE_SCRIPT_TYPE = 'application/wfe-bake'

/**
 * Worker runtime appended by `wfe build` after the bundled bake module (which must define a global
 * `__wfeBakeJobs`). Kept ES2017-compatible and dependency-free.
 */
export const BAKE_WORKER_RUNTIME = `;(function () {
  var jobs = self.__wfeBakeJobs || {};
  function transfers(r) {
    var out = [], seen = new Set();
    function add(b) { if (b && b instanceof ArrayBuffer && !seen.has(b)) { seen.add(b); out.push(b); } }
    function visit(v, depth) {
      if (!v || typeof v !== "object") return;
      if (v instanceof ArrayBuffer) return add(v);
      if (ArrayBuffer.isView(v)) return add(v.buffer);
      if (typeof ImageData !== "undefined" && v instanceof ImageData) return add(v.data.buffer);
      if (depth > 1) return;
      if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) visit(v[i], depth + 1); return; }
      for (var k in v) visit(v[k], depth + 1);
    }
    visit(r, 0);
    return out;
  }
  self.onmessage = function (e) {
    var d = e.data;
    Promise.resolve().then(function () {
      var fn = jobs[d.job];
      if (typeof fn !== "function") throw new Error("wfe: unknown bake job " + d.job);
      var r = fn(d.params);
      if (r && typeof r.next === "function" && typeof r[Symbol.iterator] === "function") {
        var s; do { s = r.next(); } while (!s.done); r = s.value;
      }
      return r;
    }).then(function (r) {
      self.postMessage({ id: d.id, ok: true, result: r }, transfers(r));
    }, function (err) {
      self.postMessage({ id: d.id, ok: false, error: String((err && err.stack) || err) });
    });
  };
  self.postMessage({ ready: true, jobs: Object.keys(jobs) });
})();`

/** Collect transferable buffers from a bake result (main-thread twin of the worker helper). */
export function collectTransfers(r: unknown): ArrayBuffer[] {
  const out: ArrayBuffer[] = []
  const seen = new Set<ArrayBuffer>()
  const add = (b: unknown): void => {
    if (b instanceof ArrayBuffer && !seen.has(b)) {
      seen.add(b)
      out.push(b)
    }
  }
  const visit = (v: unknown, depth: number): void => {
    if (!v || typeof v !== 'object') return
    if (v instanceof ArrayBuffer) return add(v)
    if (ArrayBuffer.isView(v)) return add(v.buffer)
    if (typeof ImageData !== 'undefined' && v instanceof ImageData) return add(v.data.buffer)
    if (depth > 1) return
    if (Array.isArray(v)) {
      for (const x of v) visit(x, depth + 1)
      return
    }
    for (const k in v as Record<string, unknown>) visit((v as Record<string, unknown>)[k], depth + 1)
  }
  visit(r, 0)
  return out
}

export function isIterator(r: unknown): r is Generator<unknown, unknown, unknown> {
  return (
    !!r &&
    typeof (r as { next?: unknown }).next === 'function' &&
    typeof (r as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function'
  )
}
