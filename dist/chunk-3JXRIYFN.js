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

// src/world/SpatialWorld.ts
var MASK_SOLID = 1 << 0;
var MASK_SIGHT = 1 << 1;
var MASK_DOOR = 1 << 2;
var MASK_PHYSICS = 1 << 3;
var MASK_ALL = 4294967295;
var SpatialWorld = class {
  cell;
  invCell;
  bounds;
  colliders = [];
  uses = [];
  useById = /* @__PURE__ */ new Map();
  heightAt;
  grid = /* @__PURE__ */ new Map();
  internalQuery = new Int32Array(256);
  stamp = 0;
  constructor(opts = {}) {
    this.cell = opts.cell ?? 2;
    this.invCell = 1 / this.cell;
    this.bounds = opts.bounds ?? null;
  }
  cellKey(cx, cz) {
    return (cx + 32768) * 65536 + (cz + 32768);
  }
  addBox(spec) {
    const id = this.colliders.length;
    const hw = spec.w * 0.5;
    const hh = spec.h * 0.5;
    const hd = spec.d * 0.5;
    const yaw = spec.yaw ?? 0;
    const rotated = Math.abs(yaw) > 1e-5;
    const cos = rotated ? Math.cos(yaw) : 1;
    const sin = rotated ? Math.sin(yaw) : 0;
    const ex = rotated ? Math.abs(cos) * hw + Math.abs(sin) * hd : hw;
    const ez = rotated ? Math.abs(sin) * hw + Math.abs(cos) * hd : hd;
    const col = {
      id,
      x: spec.x,
      y: spec.y,
      z: spec.z,
      hw,
      hh,
      hd,
      minY: spec.y - hh,
      maxY: spec.y + hh,
      minX: spec.x - ex,
      maxX: spec.x + ex,
      minZ: spec.z - ez,
      maxZ: spec.z + ez,
      cos,
      sin,
      rotated,
      mask: spec.mask ?? MASK_SOLID | MASK_SIGHT | MASK_PHYSICS,
      enabled: spec.enabled ?? true,
      tag: spec.tag ?? "",
      stamp: 0
    };
    this.colliders.push(col);
    if (id >= this.internalQuery.length) this.internalQuery = new Int32Array(this.internalQuery.length * 2);
    this.insertIntoGrid(col);
    return id;
  }
  addAABB(x0, y0, z0, x1, y1, z1, mask) {
    return this.addBox({
      x: (x0 + x1) * 0.5,
      y: (y0 + y1) * 0.5,
      z: (z0 + z1) * 0.5,
      w: Math.abs(x1 - x0),
      h: Math.abs(y1 - y0),
      d: Math.abs(z1 - z0),
      mask
    });
  }
  insertIntoGrid(col) {
    const x0 = Math.floor(col.minX * this.invCell);
    const x1 = Math.floor(col.maxX * this.invCell);
    const z0 = Math.floor(col.minZ * this.invCell);
    const z1 = Math.floor(col.maxZ * this.invCell);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this.cellKey(cx, cz);
        let bucket = this.grid.get(k);
        if (!bucket) {
          bucket = [];
          this.grid.set(k, bucket);
        }
        bucket.push(col.id);
      }
    }
  }
  setEnabled(id, on) {
    const c = this.colliders[id];
    if (c) c.enabled = on;
  }
  /** Update an AABB collider's XZ bounds in-place (for sliding doors). */
  updateAABB(id, minX, maxX, minZ, maxZ) {
    const c = this.colliders[id];
    if (!c) return;
    const cellsChanged = Math.floor(minX * this.invCell) !== Math.floor(c.minX * this.invCell) || Math.floor(maxX * this.invCell) !== Math.floor(c.maxX * this.invCell) || Math.floor(minZ * this.invCell) !== Math.floor(c.minZ * this.invCell) || Math.floor(maxZ * this.invCell) !== Math.floor(c.maxZ * this.invCell);
    if (cellsChanged) {
      for (let cx = Math.floor(c.minX * this.invCell); cx <= Math.floor(c.maxX * this.invCell); cx++) {
        for (let cz = Math.floor(c.minZ * this.invCell); cz <= Math.floor(c.maxZ * this.invCell); cz++) {
          const key = this.cellKey(cx, cz);
          const bucket = this.grid.get(key);
          if (!bucket) continue;
          const index = bucket.indexOf(id);
          if (index >= 0) bucket.splice(index, 1);
          if (bucket.length === 0) this.grid.delete(key);
        }
      }
    }
    c.minX = minX;
    c.maxX = maxX;
    c.minZ = minZ;
    c.maxZ = maxZ;
    c.x = (minX + maxX) * 0.5;
    c.z = (minZ + maxZ) * 0.5;
    c.hw = (maxX - minX) * 0.5;
    c.hd = (maxZ - minZ) * 0.5;
    if (cellsChanged) this.insertIntoGrid(c);
  }
  /**
   * Query all enabled colliders whose broadphase AABB overlaps (x±r, z±r) and matches `mask`.
   * Writes collider IDs into `out` and returns the count. Zero allocations.
   */
  query(x, z, r, mask, out) {
    const stamp = ++this.stamp;
    const x0 = Math.floor((x - r) * this.invCell);
    const x1 = Math.floor((x + r) * this.invCell);
    const z0 = Math.floor((z - r) * this.invCell);
    const z1 = Math.floor((z + r) * this.invCell);
    const maxOut = out.length;
    let count = 0;
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const bucket = this.grid.get(this.cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const id = bucket[i];
          const c = this.colliders[id];
          if (c.stamp === stamp) continue;
          c.stamp = stamp;
          if (!c.enabled || (c.mask & mask) === 0) continue;
          if (x + r < c.minX || x - r > c.maxX || z + r < c.minZ || z - r > c.maxZ) continue;
          if (count < maxOut) out[count++] = id;
        }
      }
    }
    return count;
  }
  /** Push a vertical cylinder (p.x, p.z, radius r, y0..y1) out of all overlapping colliders. */
  resolveCircle(p, r, y0, y1, mask = MASK_SOLID, passes = 2) {
    let hit = false;
    for (let pass = 0; pass < passes; pass++) {
      const n = this.query(p.x, p.z, r + 0.05, mask, this.internalQuery);
      for (let i = 0; i < n; i++) {
        const c = this.colliders[this.internalQuery[i]];
        if (c.minY >= y1 || c.maxY <= y0) continue;
        const dx = p.x - c.x;
        const dz = p.z - c.z;
        const lx = c.rotated ? dx * c.cos - dz * c.sin : dx;
        const lz = c.rotated ? dx * c.sin + dz * c.cos : dz;
        if (Math.abs(lx) > c.hw + r || Math.abs(lz) > c.hd + r) continue;
        let mx = lx - clamp(lx, -c.hw, c.hw);
        let mz = lz - clamp(lz, -c.hd, c.hd);
        const l2 = mx * mx + mz * mz;
        if (l2 >= r * r) continue;
        hit = true;
        if (l2 < 1e-9) {
          if (c.hw - Math.abs(lx) < c.hd - Math.abs(lz)) {
            mx = (lx < 0 ? -1 : 1) * (c.hw + r - Math.abs(lx));
            mz = 0;
          } else {
            mz = (lz < 0 ? -1 : 1) * (c.hd + r - Math.abs(lz));
            mx = 0;
          }
        } else {
          const dist = Math.sqrt(l2);
          const k = (r - dist) / dist;
          mx *= k;
          mz *= k;
        }
        if (c.rotated) {
          p.x += mx * c.cos + mz * c.sin;
          p.z += -mx * c.sin + mz * c.cos;
        } else {
          p.x += mx;
          p.z += mz;
        }
      }
    }
    if (this.bounds) {
      p.x = clamp(p.x, this.bounds[0] + r, this.bounds[2] - r);
      p.z = clamp(p.z, this.bounds[1] + r, this.bounds[3] - r);
    }
    return hit;
  }
  /** Sub-stepped movement with optional step-height constraint (for stairs/multi-floor). */
  move(p, dx, dz, r = 0.24, height = 1.73, mask = MASK_SOLID, maxStepY = 0.24) {
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(dist / 0.08));
    const sx = dx / steps;
    const sz = dz / steps;
    for (let i = 0; i < steps; i++) {
      const prevX = p.x;
      const prevZ = p.z;
      const prevY = p.y;
      p.x += sx;
      p.z += sz;
      this.resolveCircle(p, r, p.y + 0.12, p.y + height, mask, 2);
      if (this.heightAt) {
        const ny = this.heightAt(p.x, p.z, prevY);
        if (Math.abs(ny - prevY) > maxStepY) {
          p.x = prevX;
          p.z = prevZ;
        } else {
          p.y = ny;
        }
      }
    }
  }
  /** Check if a circle overlaps any solid collider (boolean query, no mutation). */
  blocked(x, y, z, r = 0.24, height = 1.73, mask = MASK_SOLID) {
    const n = this.query(x, z, r, mask, this.internalQuery);
    for (let i = 0; i < n; i++) {
      const c = this.colliders[this.internalQuery[i]];
      if (c.minY >= y + height || c.maxY <= y + 0.12) continue;
      const dx = x - c.x;
      const dz = z - c.z;
      const lx = c.rotated ? dx * c.cos - dz * c.sin : dx;
      const lz = c.rotated ? dx * c.sin + dz * c.cos : dz;
      const mx = lx - clamp(lx, -c.hw, c.hw);
      const mz = lz - clamp(lz, -c.hd, c.hd);
      if (mx * mx + mz * mz < r * r) return true;
    }
    return false;
  }
  /** Raycast along unit direction `d` up to `maxDist` against all matching colliders. */
  raycast(o, d, maxDist, mask = MASK_SIGHT, hitOut) {
    const ex = o.x + d.x * maxDist;
    const ez = o.z + d.z * maxDist;
    const midX = (o.x + ex) * 0.5;
    const midZ = (o.z + ez) * 0.5;
    const rad = Math.hypot(ex - o.x, ez - o.z) * 0.5 + 0.5;
    const n = this.query(midX, midZ, rad, mask, this.internalQuery);
    let bestT = maxDist;
    let bestId = -1;
    for (let i = 0; i < n; i++) {
      const c = this.colliders[this.internalQuery[i]];
      const ox = o.x - c.x;
      const oz = o.z - c.z;
      const lx = c.rotated ? ox * c.cos - oz * c.sin : ox;
      const lz = c.rotated ? ox * c.sin + oz * c.cos : oz;
      const dx = c.rotated ? d.x * c.cos - d.z * c.sin : d.x;
      const dz = c.rotated ? d.x * c.sin + d.z * c.cos : d.z;
      const ix = Math.abs(dx) > 1e-8 ? 1 / dx : 1e8;
      const iy = Math.abs(d.y) > 1e-8 ? 1 / d.y : 1e8;
      const iz = Math.abs(dz) > 1e-8 ? 1 / dz : 1e8;
      const tx0 = (-c.hw - lx) * ix;
      const tx1 = (c.hw - lx) * ix;
      const ty0 = (c.minY - o.y) * iy;
      const ty1 = (c.maxY - o.y) * iy;
      const tz0 = (-c.hd - lz) * iz;
      const tz1 = (c.hd - lz) * iz;
      const tmin = Math.max(0, Math.min(tx0, tx1), Math.min(ty0, ty1), Math.min(tz0, tz1));
      const tmax = Math.min(bestT, Math.max(tx0, tx1), Math.max(ty0, ty1), Math.max(tz0, tz1));
      if (tmin <= tmax && tmin < bestT) {
        bestT = tmin;
        bestId = c.id;
      }
    }
    if (bestId < 0) return false;
    if (hitOut) {
      hitOut.t = bestT;
      hitOut.colliderId = bestId;
      hitOut.x = o.x + d.x * bestT;
      hitOut.y = o.y + d.y * bestT;
      hitOut.z = o.z + d.z * bestT;
    }
    return true;
  }
  lineOfSight(a, b, mask = MASK_SIGHT, margin = 0.05) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= margin) return true;
    const inv = 1 / dist;
    const dir = { x: dx * inv, y: dy * inv, z: dz * inv };
    return !this.raycast(a, dir, dist - margin, mask);
  }
  addUse(u) {
    const item = { enabled: true, ...u };
    this.uses.push(item);
    this.useById.set(item.id, item);
    return item;
  }
  setUseEnabled(id, on) {
    const u = this.useById.get(id);
    if (u) u.enabled = on;
  }
  /** Analytic ray/cone interactable picking with LOS verification (no Three Raycaster meshes). */
  pick(eye, dir, filter, losMask = MASK_SIGHT) {
    let best = null;
    let bestScore = 1e9;
    const list = this.uses;
    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      if (!u.enabled) continue;
      if (filter && !filter(u)) continue;
      const vx = u.x - eye.x;
      const vy = u.y - eye.y;
      const vz = u.z - eye.z;
      const d = Math.hypot(vx, vy, vz);
      if (d > u.range || d < 0.025) continue;
      const along = vx * dir.x + vy * dir.y + vz * dir.z;
      if (along < 0.14 * d) continue;
      const miss = Math.sqrt(Math.max(0, d * d - along * along));
      if (miss > u.r + d * 0.08) continue;
      const score = miss / (0.29 + u.r * 0.36) + d * 0.17 + (u.penalty ?? 0);
      if (score < bestScore) {
        if (losMask !== 0 && !this.lineOfSight(eye, u, losMask, Math.min(0.22, d * 0.25))) continue;
        bestScore = score;
        best = u;
      }
    }
    return best;
  }
};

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
  createLcg,
  MASK_SOLID,
  MASK_SIGHT,
  MASK_DOOR,
  MASK_PHYSICS,
  MASK_ALL,
  SpatialWorld
};
