// src/core/rng.ts
var PI = Math.PI;
var TAU = Math.PI * 2;
var HALF_PI = Math.PI * 0.5;
function clamp(v, lo = 0, hi = 1) {
  return v < lo ? lo : v > hi ? hi : v;
}
function mix(a, b, t) {
  return a + (b - a) * t;
}
function damp(a, b, lambda, dt) {
  return b + (a - b) * Math.exp(-lambda * dt);
}
function ease(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}
function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
function createRng(seed = 1949) {
  let s = seed | 0;
  const next = (() => {
    s = s + 1831565813 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  });
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * next());
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  return next;
}
function createLcg(seed = 15773) {
  let s = seed >>> 0;
  return (lo = 0, hi = 1) => {
    s = Math.imul(1664525, s) + 1013904223 >>> 0;
    return lo + s / 4294967296 * (hi - lo);
  };
}

export {
  PI,
  TAU,
  HALF_PI,
  clamp,
  mix,
  damp,
  ease,
  wrapAngle,
  createRng,
  createLcg
};
