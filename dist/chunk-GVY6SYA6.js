// src/qa/perf.ts
var frame = () => new Promise((r) => requestAnimationFrame(r));
var round = (v, d = 2) => +v.toFixed(d);
var FREEZE_MS = 100;
var SWITCH_LIMIT_MS = 8e3;
var CALM_FRAMES = 6;
async function sampleFrames(durationMs, opts = {}) {
  const budget = opts.budget?.frameMs ?? 1e3 / 60;
  const steps = [];
  const begin = await frame();
  let prev = begin;
  let t = begin;
  while (t - begin < durationMs) {
    t = await frame();
    steps.push(t - prev);
    prev = t;
  }
  const total = t - begin;
  const sorted = steps.slice().sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  const info = opts.renderer?.info;
  const out = {
    frames: steps.length,
    fps: round(total > 0 ? steps.length * 1e3 / total : 0, 1),
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    max: round(sorted[sorted.length - 1] ?? 0),
    longFrames: steps.filter((s) => s > budget * 2).length
  };
  if (opts.stats) out.cpuMs = round(opts.stats.snapshot(steps.length).cpuAvg);
  if (info?.render) {
    out.draws = info.render.drawCalls ?? info.render.calls;
    out.triangles = info.render.triangles;
  }
  if (info?.memory) {
    out.geometries = info.memory.geometries;
    out.textures = info.memory.textures;
  }
  return out;
}
async function measure(s, opts) {
  const t0 = performance.now();
  await s.apply();
  await frame();
  let end = performance.now();
  let calm = 0;
  while (calm < CALM_FRAMES && performance.now() - t0 < SWITCH_LIMIT_MS) {
    const before = performance.now();
    await frame();
    const now = performance.now();
    if (now - before < FREEZE_MS) calm++;
    else {
      calm = 0;
      end = now;
    }
  }
  const switchMs = round(Math.max(0, end - t0), 1);
  for (let i = 0; i < (opts.settleFrames ?? 0); i++) await frame();
  const sample = { name: s.name, switchMs, ...await sampleFrames(opts.sampleMs ?? 1e3, opts) };
  opts.onSample?.(sample);
  return sample;
}
async function quickPerf(scenarios, opts = {}) {
  const budget = {
    frameMs: opts.budget?.frameMs ?? 1e3 / 60,
    stallMs: opts.budget?.stallMs ?? 250,
    jankRatio: opts.budget?.jankRatio ?? 0.05
  };
  const o = { ...opts, budget };
  const start = performance.now();
  const samples = [];
  const issues = [];
  for (const s of scenarios) samples.push(await measure(s, o));
  for (const s of samples) {
    if (s.p50 > budget.frameMs * 1.05)
      issues.push({
        scenario: s.name,
        kind: "slow",
        message: `median frame ${s.p50} ms is over the ${round(budget.frameMs)} ms budget (${s.fps} fps)`
      });
    if (s.frames > 0 && s.longFrames / s.frames > budget.jankRatio)
      issues.push({
        scenario: s.name,
        kind: "jank",
        message: `${s.longFrames} of ${s.frames} frames took over ${round(budget.frameMs * 2)} ms (worst ${s.max} ms)`
      });
    if (s.switchMs > budget.stallMs)
      issues.push({
        scenario: s.name,
        kind: "stall",
        message: `switching in froze the screen for ${s.switchMs} ms (likely shader or pipeline compilation)`
      });
  }
  const first = scenarios[0];
  if ((opts.revisit ?? true) && first && scenarios.length > 1) {
    const before = samples[0];
    const again = await measure({ ...first, name: first.name + " (again)" }, { ...o, sampleMs: 300 });
    samples.push(again);
    for (const key of ["geometries", "textures"]) {
      const a = before[key];
      const b = again[key];
      if (a !== void 0 && b !== void 0 && b > a)
        issues.push({
          scenario: first.name,
          kind: "leak",
          message: `${key} grew from ${a} to ${b} after returning to the same scenario`
        });
    }
  }
  return { samples, issues, totalMs: Math.round(performance.now() - start), budget };
}
function formatPerf(r) {
  const lines = r.samples.map(
    (s) => `${s.name.padEnd(18)} ${String(s.fps).padStart(6)} fps  p50 ${s.p50} ms  p95 ${s.p95} ms  max ${s.max} ms  switch ${s.switchMs} ms` + (s.cpuMs !== void 0 ? `  cpu ${s.cpuMs} ms` : "") + (s.draws !== void 0 ? `  draws ${s.draws}` : "")
  );
  lines.push(r.issues.length ? `${r.issues.length} issue(s):` : "No issues.");
  for (const i of r.issues) lines.push(`  [${i.kind}] ${i.scenario}: ${i.message}`);
  lines.push(`Measured in ${(r.totalMs / 1e3).toFixed(1)} s`);
  return lines.join("\n");
}

export {
  sampleFrames,
  quickPerf,
  formatPerf
};
