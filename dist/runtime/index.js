// src/runtime/geometry.ts
var Shape = /* @__PURE__ */ ((Shape2) => {
  Shape2[Shape2["Box"] = 0] = "Box";
  Shape2[Shape2["Glass"] = 1] = "Glass";
  Shape2[Shape2["Profile"] = 2] = "Profile";
  Shape2[Shape2["Ring"] = 3] = "Ring";
  Shape2[Shape2["Card"] = 4] = "Card";
  Shape2[Shape2["Low"] = 5] = "Low";
  Shape2[Shape2["Count"] = 6] = "Count";
  return Shape2;
})(Shape || {});
var SEGMENTS = 16;
var RINGS = 9;
var TORUS = 48;
var TUBE = 8;
var topologies = [36, 36, SEGMENTS * (RINGS - 2) * 6, TORUS * TUBE * 6, 6, 96];
function grid(indices, columns2, rows, capped = false) {
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns2; x++) {
      const i = y * (columns2 + 1) + x;
      if (!capped || y > 0) indices.push(i, i + columns2 + 1, i + 1);
      if (!capped || y < rows - 1) indices.push(i + 1, i + columns2 + 1, i + columns2 + 2);
    }
}
var GeometryBank = class {
  meshes = [];
  vertices = [];
  indices = [];
  box;
  glass;
  card;
  constructor() {
    const quad = (x, y, z, dx, dy, dz, ux, uy, uz) => {
      for (const v of [0, 1])
        for (const u of [0, 1]) {
          this.vertices.push(
            (x + dx * (2 * u - 1) + ux * (1 - 2 * v)) / 2,
            (y + dy * (2 * u - 1) + uy * (1 - 2 * v)) / 2,
            (z + dz * (2 * u - 1) + uz * (1 - 2 * v)) / 2,
            x,
            y,
            z,
            u,
            v
          );
        }
    };
    const boxes = () => {
      for (let f = 0; f < 24; f += 4) this.indices.push(f, f + 2, f + 1, f + 1, f + 2, f + 3);
    };
    this.box = this.add(0 /* Box */);
    this.glass = this.add(1 /* Glass */);
    quad(0, 0, 1, 1, 0, 0, 0, 1, 0);
    quad(0, 0, -1, -1, 0, 0, 0, 1, 0);
    quad(1, 0, 0, 0, 0, -1, 0, 1, 0);
    quad(-1, 0, 0, 0, 0, 1, 0, 1, 0);
    quad(0, 1, 0, 1, 0, 0, 0, 0, -1);
    quad(0, -1, 0, 1, 0, 0, 0, 0, 1);
    this.card = this.add(4 /* Card */);
    for (const v of [0, 1]) for (const u of [0, 1]) this.vertices.push(u - 0.5, 0.5 - v, 0, 0, 0, 1, u, v);
    boxes();
    boxes();
    grid(this.indices, SEGMENTS, RINGS - 1, true);
    grid(this.indices, TORUS, TUBE);
    this.indices.push(0, 2, 1, 1, 2, 3);
    const stride = SEGMENTS + 1;
    for (let i = 0; i < SEGMENTS; i += 2) {
      const a = stride * 2 + i, b = stride * 6 + i;
      this.indices.push(i, a, a + 2, a, b, a + 2, a + 2, b, b + 2, b, stride * 8 + i, b + 2);
    }
  }
  add(shape) {
    return this.meshes.push({ shape, first: this.vertices.length / 8, triangles: topologies[shape] / 3 }) - 1;
  }
  /** Keep an explicit seam for UVs. Normals come from the profile tangent and the ring gradient. */
  profile(rows) {
    if (rows.length !== RINGS) throw new Error(`Expected ${RINGS} profile sections`);
    const id = this.add(2 /* Profile */);
    for (let j = 0; j < RINGS; j++) {
      const { y, radius: r, curve = 1, shift = 0 } = rows[j];
      const a = rows[Math.max(0, j - 1)], b = rows[Math.min(RINGS - 1, j + 1)];
      const slope = a.radius - b.radius, h = b.y - a.y;
      const power = (v, p) => Math.sign(v) * Math.pow(Math.abs(v) < 1e-9 ? 0 : Math.abs(v), p);
      for (let i = 0; i <= SEGMENTS; i++) {
        const angle = (i / SEGMENTS - 0.25) * 2 * Math.PI;
        const c = Math.cos(angle), s = Math.sin(angle);
        const nx = power(c, 2 - curve) * h, nz = power(s, 2 - curve) * h;
        const length = Math.hypot(nx, slope, nz) || 1;
        this.vertices.push(
          power(c, curve) * r + shift,
          y,
          power(s, curve) * r,
          nx / length,
          slope / length,
          nz / length,
          1 - i / SEGMENTS,
          0.5 - y
        );
      }
    }
    return id;
  }
  ring(tube) {
    const id = this.add(3 /* Ring */);
    for (let j = 0; j <= TUBE; j++)
      for (let i = 0; i <= TORUS; i++) {
        const u = i / TORUS, v = j / TUBE;
        const c = Math.cos(u * 2 * Math.PI), s = Math.sin(u * 2 * Math.PI);
        const t = Math.cos(v * 2 * Math.PI), b = Math.sin(v * 2 * Math.PI);
        const r = 0.5 - tube + tube * t;
        this.vertices.push(c * r, b * 0.5, s * r, c * t, b, s * t, u, v);
      }
    return id;
  }
};

// src/runtime/scene.ts
var STRIDE = 16;
var Surface = /* @__PURE__ */ ((Surface2) => {
  Surface2[Surface2["Plain"] = 0] = "Plain";
  Surface2[Surface2["Stone"] = 1] = "Stone";
  Surface2[Surface2["Wood"] = 2] = "Wood";
  Surface2[Surface2["Tile"] = 3] = "Tile";
  Surface2[Surface2["Metal"] = 4] = "Metal";
  Surface2[Surface2["Textile"] = 5] = "Textile";
  Surface2[Surface2["Concrete"] = 6] = "Concrete";
  Surface2[Surface2["Light"] = 7] = "Light";
  Surface2[Surface2["Sign"] = 8] = "Sign";
  Surface2[Surface2["Glass"] = 9] = "Glass";
  Surface2[Surface2["Screen"] = 10] = "Screen";
  Surface2[Surface2["Leaf"] = 11] = "Leaf";
  Surface2[Surface2["Water"] = 12] = "Water";
  Surface2[Surface2["Mirror"] = 13] = "Mirror";
  Surface2[Surface2["Mark"] = 14] = "Mark";
  Surface2[Surface2["Emergency"] = 15] = "Emergency";
  return Surface2;
})(Surface || {});
var linear = (c) => [(c >> 16) / 255, (c >> 8 & 255) / 255, (c & 255) / 255].map(
  (x) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
);
function orientation(yaw = 0, pitch = 0, roll = 0) {
  const s = Math.sin(yaw / 2), c = Math.cos(yaw / 2);
  const p = Math.sin(pitch / 2), q = Math.cos(pitch / 2);
  const u = Math.sin(roll / 2), v = Math.cos(roll / 2);
  return [p * c * v + q * s * u, q * s * v - p * c * u, q * c * u - p * s * v, q * c * v + p * s * u];
}
var SceneWriter = class {
  bank = new GeometryBank();
  materials = [];
  lights = [];
  skylight;
  projectors = [];
  occluders = [];
  grounding = [];
  mobile = [];
  data;
  count = 0;
  triangles = 0;
  constructor(capacity = 16384) {
    this.data = new Float32Array(STRIDE * capacity);
  }
  material(m) {
    return this.materials.push(m) - 1;
  }
  add(mesh, mat, x, y, z, w, h, d, rot = 0, tile = 0, ao = 1, range = 0) {
    const id = this.count++;
    const n = id * STRIDE;
    if (n === this.data.length) {
      const grown = new Float32Array(Math.max(STRIDE, n * 2));
      grown.set(this.data);
      this.data = grown;
    }
    const a = this.data;
    a[n] = x;
    a[n + 1] = y;
    a[n + 2] = z;
    a[n + 3] = Math.sqrt(w * w + h * h + d * d) * 0.5;
    a[n + 4] = w;
    a[n + 5] = h;
    a[n + 6] = d;
    a[n + 7] = mesh;
    if (typeof rot === "number") {
      a[n + 9] = Math.sin(rot / 2);
      a[n + 11] = Math.cos(rot / 2);
    } else a.set(rot, n + 8);
    a[n + 12] = mat;
    a[n + 13] = tile;
    a[n + 14] = ao;
    a[n + 15] = range;
    this.triangles += this.bank.meshes[mesh].triangles;
    return id;
  }
  /** Measured before culling. Count referenced definitions, including the actual indexed triangle lists. */
  inventory() {
    const meshes = /* @__PURE__ */ new Set(), materials = /* @__PURE__ */ new Set(), tiles = /* @__PURE__ */ new Set();
    const shapes = Array(6 /* Count */).fill(0);
    let triangles = 0;
    for (let i = 0; i < this.count * STRIDE; i += STRIDE) {
      const mesh = this.data[i + 7], mat = this.data[i + 12], tile = this.data[i + 13];
      if (!this.materials[mat] || !this.bank.meshes[mesh] || !Number.isFinite(this.data[i] + this.data[i + 1] + this.data[i + 2] + this.data[i + 3]) || !(this.data[i + 4] > 0 && this.data[i + 5] > 0 && this.data[i + 6] > 0)) {
        throw new Error(`Invalid instance ${i / STRIDE}`);
      }
      meshes.add(mesh);
      materials.add(mat);
      if (tile) tiles.add(tile);
      shapes[this.bank.meshes[mesh].shape]++;
      triangles += this.bank.meshes[mesh].triangles;
    }
    return {
      instances: this.count,
      meshes: meshes.size,
      materials: materials.size,
      textureRegions: tiles.size,
      triangles,
      lights: this.lights.length,
      shapes
    };
  }
  materialTable() {
    return new Float32Array(
      this.materials.flatMap((m) => [
        ...linear(m.color),
        m.roughness,
        m.metal ?? 0,
        m.emission ?? 0,
        m.surface ?? 0,
        m.alpha ?? 1
      ])
    );
  }
  meshTable() {
    return new Uint32Array(this.bank.meshes.flatMap((m) => [m.shape, m.first]));
  }
};

// src/runtime/stream.ts
var PAGE = 256;
var BYTES = STRIDE * Float32Array.BYTES_PER_ELEMENT;
function gather(data, ids, out) {
  for (let i = 0; i < ids.length; i++) {
    const p = ids[i] * STRIDE;
    for (let j = 0; j < STRIDE; j++) out[i * STRIDE + j] = data[p + j];
  }
}
var Residency = class {
  constructor(scene, pageLimit) {
    this.scene = scene;
    const data = scene.data;
    const live = new Set(scene.mobile);
    this.moving = Uint32Array.from(live);
    this.movingData = new Float32Array(this.moving.length * STRIDE);
    const pinned = [...live], regions = /* @__PURE__ */ new Map();
    for (let i = 0; i < scene.count; i++) {
      if (live.has(i)) continue;
      const offset = i * STRIDE, range = data[offset + 15];
      if (range <= 0) {
        pinned.push(i);
        continue;
      }
      const x = Math.floor(data[offset] / 10), z = Math.floor(data[offset + 2] / 10), y = Math.floor(data[offset + 1] / 6);
      const key = (y * 1024 + x) * 1024 + z;
      let region = regions.get(key);
      if (!region) regions.set(key, region = []);
      region.push(i);
    }
    for (const ids of regions.values())
      for (let i = 0; i < ids.length; i += PAGE) {
        const slice = Uint32Array.from(ids.slice(i, i + PAGE));
        let loX = Infinity, loY = Infinity, loZ = Infinity, hiX = -Infinity, hiY = -Infinity, hiZ = -Infinity, range = 0;
        for (const id of slice) {
          const p = id * STRIDE;
          range = Math.max(range, data[p + 15]);
          loX = Math.min(loX, data[p]);
          hiX = Math.max(hiX, data[p]);
          loY = Math.min(loY, data[p + 1]);
          hiY = Math.max(hiY, data[p + 1]);
          loZ = Math.min(loZ, data[p + 2]);
          hiZ = Math.max(hiZ, data[p + 2]);
        }
        this.pages.push({
          ids: slice,
          center: [(loX + hiX) / 2, (loY + hiY) / 2, (loZ + hiZ) / 2],
          bound: Math.hypot(hiX - loX, hiY - loY, hiZ - loZ) * 0.5,
          range,
          slot: -1,
          last: -1,
          pending: false
        });
      }
    this.rank = new Float32Array(this.pages.length);
    this.pinned = Uint32Array.from(pinned);
    this.positions = new Int32Array(scene.count).fill(-1);
    this.pinned.forEach((id, i) => {
      this.positions[id] = i;
    });
    this.initial = new Float32Array(this.pinned.length * STRIDE);
    gather(data, this.pinned, this.initial);
    this.origin = Math.ceil(this.pinned.length / PAGE) * PAGE;
    const limit = Math.min(pageLimit, this.pages.length);
    this.slots = Array(limit);
    for (let i = limit - 1; i >= 0; i--) this.available.push(i);
    this.capacity = this.origin + limit * PAGE;
    this.groups = new Uint32Array(Math.ceil(this.capacity / 64) * 2);
  }
  scene;
  pages = [];
  pinned;
  moving;
  positions;
  capacity;
  groups;
  initial;
  slots;
  available = [];
  decoded = /* @__PURE__ */ new Map();
  staging = new Float32Array(PAGE * STRIDE);
  fresh = /* @__PURE__ */ new Set();
  frame = 0;
  jobs = 0;
  workerMs = 0;
  candidates = [];
  active = [];
  rank;
  source;
  origin;
  movingData;
  /** Prefetch only immutable pages. Moving instances never enter a worker snapshot. */
  attach(source) {
    this.source = source;
  }
  accept = (page) => {
    this.jobs--;
    this.workerMs += page.ms;
    const item = this.pages[page.index];
    item.pending = false;
    if (item.slot < 0 && this.frame - item.last < 30) this.decoded.set(page.index, page);
  };
  update(eye, upload, forecast) {
    const start = performance.now(), tick = ++this.frame;
    let uploadMs = 0, bytes = 0, decodeMs = 0, sent = 0, evicted = 0, missed = 0, candidates = 0, blocks = 0;
    const send = (start2, data, n) => {
      const t = performance.now();
      upload(start2 * BYTES, data, n * STRIDE);
      uploadMs += performance.now() - t;
      bytes += n * BYTES;
    };
    const enqueue = (first, n) => {
      candidates += n;
      for (let i = 0; i < n; i += 64) {
        this.groups[blocks * 2] = first + i;
        this.groups[blocks * 2 + 1] = Math.min(64, n - i);
        blocks++;
      }
    };
    if (this.moving.length) {
      gather(this.scene.data, this.moving, this.movingData);
      send(0, this.movingData, this.moving.length);
    }
    enqueue(0, this.pinned.length);
    const active = this.active, ahead = this.candidates;
    active.length = ahead.length = 0;
    for (let index = 0; index < this.pages.length; index++) {
      const page = this.pages[index], c = page.center;
      const dx = c[0] - eye[0], dy = c[1] - eye[1], dz = c[2] - eye[2];
      const d2 = dx * dx + dy * dy + dz * dz, max = page.bound + page.range;
      this.rank[index] = d2 / (max * max);
      if (d2 <= max * max) {
        active.push(index);
        page.last = tick;
      } else if (page.slot < 0 && this.source && (d2 < (max + 10) ** 2 || forecast && (c[0] - forecast[0]) ** 2 + (c[1] - forecast[1]) ** 2 + (c[2] - forecast[2]) ** 2 < max * max)) {
        page.last = tick;
        ahead.push(index);
      }
    }
    const byDistance = (a, b) => this.rank[a] - this.rank[b];
    if (active.length > this.slots.length) {
      active.sort(byDistance);
      for (let i = this.slots.length; i < active.length; i++) {
        const page = this.pages[active[i]];
        page.last = -1;
        missed += page.ids.length;
      }
      active.length = this.slots.length;
    }
    for (const index of active) {
      const page = this.pages[index];
      if (page.slot < 0) {
        let slot = this.available.pop();
        if (slot === void 0) {
          let oldest = tick;
          for (let s = 0; s < this.slots.length; s++) {
            const before = this.slots[s];
            if (before.last < oldest) {
              oldest = before.last;
              slot = s;
            }
          }
          if (slot === void 0) throw new Error("Page reservation failed");
          const gone = this.slots[slot];
          gone.slot = -1;
          for (const id of gone.ids) this.positions[id] = -1;
          evicted++;
        }
        page.slot = this.origin + slot * PAGE;
        this.slots[slot] = page;
        const decoded = this.decoded.get(index);
        if (decoded) {
          this.decoded.delete(index);
          send(page.slot, decoded.values, page.ids.length);
        } else {
          const t = performance.now();
          gather(this.scene.data, page.ids, this.staging);
          decodeMs += performance.now() - t;
          send(page.slot, this.staging, page.ids.length);
        }
        for (let j = 0; j < page.ids.length; j++) this.positions[page.ids[j]] = page.slot + j;
        sent++;
      }
      enqueue(page.slot, page.ids.length);
    }
    if (this.source) {
      for (const [id] of this.decoded) if (tick - this.pages[id].last > 30) this.decoded.delete(id);
      for (const index of ahead) {
        if (this.jobs >= 24 || this.decoded.size >= 256) break;
        const page = this.pages[index];
        if (page.pending || this.decoded.has(index)) continue;
        page.pending = true;
        this.jobs++;
        this.source.decode(index, page.ids, this.accept);
      }
    }
    for (const id of this.fresh) {
      const position = this.positions[id];
      if (position < 0) continue;
      send(position, this.scene.data.subarray(id * STRIDE, (id + 1) * STRIDE), 1);
    }
    const workerDecodeMs = this.workerMs;
    this.workerMs = 0;
    return {
      blocks,
      candidates,
      bytes,
      sent,
      evicted,
      missed,
      pending: this.jobs,
      decodeMs,
      workerDecodeMs,
      uploadMs,
      visibilityMs: performance.now() - start - uploadMs - decodeMs,
      resident: this.slots.length - this.available.length
    };
  }
  track(id) {
    this.fresh.add(id);
  }
  dispose() {
    this.source?.dispose();
  }
};

// src/runtime/occlusion.ts
function bakeGrounding(items, min, max, stride, texels = 4) {
  const width = Math.ceil((max[0] - min[0]) * texels);
  const height = Math.ceil((max[2] - min[2]) * texels);
  const layers = Math.ceil((max[1] - min[1]) / stride);
  const pixels = new Uint8Array(width * height * layers).fill(255);
  for (const item of items) {
    const { halfWidth: w, halfDepth: d, x, y, z, yaw, height: h } = item;
    if (y < min[1] - 0.3 || y >= max[1] || Math.min(w, d) < 0.01) continue;
    const floor = Math.floor((y - min[1] + 0.3) / stride);
    const bottom = y - min[1] - floor * stride;
    if (bottom > 0.62 || floor < 0 || floor >= layers) continue;
    const weight = Math.min(0.79, 0.46 + 0.09 * h) * Math.max(0.17, 1 - Math.max(0, bottom) * 1.35);
    const radius = Math.min(1.9, 0.37 + h * 0.39);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const rx = Math.abs(cos) * w + Math.abs(sin) * d + radius, rz = Math.abs(sin) * w + Math.abs(cos) * d + radius;
    const x0 = Math.max(0, Math.floor((x - rx - min[0]) * texels)), x1 = Math.min(width, Math.ceil((x + rx - min[0]) * texels));
    const z0 = Math.max(0, Math.floor((z - rz - min[2]) * texels)), z1 = Math.min(height, Math.ceil((z + rz - min[2]) * texels));
    for (let iz = z0; iz < z1; iz++)
      for (let ix = x0; ix < x1; ix++) {
        const dx = (ix + 0.5) / texels + min[0] - x, dz = (iz + 0.5) / texels + min[2] - z;
        const a = Math.max(0, Math.abs(cos * dx - sin * dz) - w);
        const b = Math.max(0, Math.abs(sin * dx + cos * dz) - d);
        const occlusion = weight * (1 - Math.min(1, Math.sqrt(a * a + b * b) / radius)) ** 2;
        const j = (floor * height + iz) * width + ix;
        pixels[j] = Math.min(pixels[j], Math.round(255 * (1 - occlusion)));
      }
  }
  return { width, height, layers, pixels };
}

// src/runtime/lighting.ts
var LightGrid = class {
  constructor(lamps, min, max, size, maxLights) {
    this.lamps = lamps;
    this.maxLights = maxLights;
    const [x0, y0, z0] = min, [sx, sy, sz] = size;
    const w = Math.ceil((max[0] - x0) / sx), h = Math.ceil((max[1] - y0) / sy), d = Math.ceil((max[2] - z0) / sz);
    this.bounds = new Float32Array([...min, 0, ...size, 0, w, h, d, maxLights]);
    this.lookup = Array.from({ length: w * h * d }, () => []);
    this.values = new Float32Array(Math.max(1, lamps.length) * 12);
    lamps.forEach((l, i) => {
      this.values.set(
        [...l.position, l.radius, ...linear(l.color), l.intensity, l.cone ?? 0, l.circuit ?? 0, 0, 0],
        i * 12
      );
      const [x, y, z] = l.position, r = l.radius;
      const row = Math.floor((y - y0) / sy);
      const a = Math.max(0, Math.floor((x - r - x0) / sx)), b = Math.min(w - 1, Math.floor((x + r - x0) / sx));
      const c = Math.max(0, Math.floor((z - r - z0) / sz)), e = Math.min(d - 1, Math.floor((z + r - z0) / sz));
      for (let k = c; k <= e; k++)
        for (let j = a; j <= b; j++) {
          if (row >= 0 && row < h) this.lookup[(k * h + row) * w + j].push(i);
        }
    });
    const packed = Array(this.lookup.length * 2);
    this.lookup.forEach((list, i) => {
      const x = x0 + (i % w + 0.5) * sx, z = z0 + (Math.floor(i / (w * h)) + 0.5) * sz;
      const rank = (j) => {
        const l = lamps[j];
        return ((l.position[0] - x) ** 2 + (l.position[2] - z) ** 2 + 2) / l.intensity;
      };
      list.sort((a, b) => rank(a) - rank(b));
      packed[i * 2] = packed.length;
      packed[i * 2 + 1] = Math.min(list.length, maxLights);
      packed.push(...list.slice(0, maxLights));
    });
    this.entries = Uint32Array.from(packed);
  }
  lamps;
  maxLights;
  bounds;
  entries;
  values;
  lookup;
  strongest([x, y, z]) {
    let nearest = -1, best = -Infinity;
    const [x0, y0, z0, , sx, sy, sz, , w, h, d] = this.bounds;
    const row = Math.floor((y - y0) / sy), col = Math.floor((x - x0) / sx), slab = Math.floor((z - z0) / sz);
    if (row < 0 || col < 0 || slab < 0 || row >= h || col >= w || slab >= d) return -1;
    const index = (slab * h + row) * w + col;
    for (let i = 0; i < this.entries[index * 2 + 1]; i++) {
      const j = this.entries[this.entries[index * 2] + i], l = this.lamps[j];
      const dist = (l.position[0] - x) ** 2 + (l.position[2] - z) ** 2;
      const score = l.intensity / (dist + 2);
      if (score > best && l.position[1] > y + 0.3) {
        best = score;
        nearest = j;
      }
    }
    return nearest;
  }
};

// src/runtime/shaders/common.wgsl
var common_default = "struct View {\n  eyeTime: vec4f,\n  forwardNear: vec4f, // xyz forward, w selected lamp range\n  rightTan: vec4f,\n  upTan: vec4f,\n  screenLodCapacity: vec4f,\n  // Global indirect scale, fixture scale, emergency circuit, flashlight.\n  power: vec4f,\n  localLamp: vec4f,\n  gridOrigin: vec4f,\n  gridCell: vec4f,\n  gridExtent: vec4f,\n  depthPyramid: vec4f,\n  fog: vec4f,\n  roof: vec4f, // xyz skylight centre, w minimum floor\n  roofGrid: vec4f, // xy half extents, zw mullion pitch\n  sunSlope: vec4f,\n  lens: vec4f, // xyz projector lens, w throw\n  axis: vec4f,\n  screen: vec4f,\n}\nstruct ObjectData {\n  sphere: vec4f,\n  sizeMesh: vec4f,\n  rotation: vec4f,\n  finish: vec4f,\n}\nstruct Vertex {\n  x: vec4f,\n  y: vec4f,\n}\n@group(0) @binding(0) var<uniform> view: View;\nconst NEAR = 0.06;\nconst FAR = 255.;\nconst ZSCALE = FAR / (FAR - NEAR);\nconst LIGHT_NEAR = 0.14;\nconst LIGHT_FAR = 38.;\nconst LIGHT_TAN = 1.78;\n\nfn rotate(q: vec4f, v: vec3f) -> vec3f {\n  return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v);\n}\nfn cameraSpace(pos: vec3f) -> vec3f {\n  let to = pos - view.eyeTime.xyz;\n  return vec3f(dot(to, view.rightTan.xyz), dot(to, view.upTan.xyz), dot(to, view.forwardNear.xyz));\n}\nfn project(c: vec3f) -> vec4f {\n  return vec4f(c.x/view.rightTan.w, c.y/view.upTan.w, (c.z - NEAR)*ZSCALE, c.z);\n}\nfn projectUV(c: vec3f) -> vec2f {\n  return vec2f(c.x/view.rightTan.w, -c.y/view.upTan.w) * (0.5/max(0.001,c.z)) + 0.5;\n}\nfn linearZ(z: f32) -> f32 {\n  return NEAR * ZSCALE / max(0.00001,ZSCALE-z);\n}\nfn lightSpace(pos: vec3f, torch: bool) -> vec3f {\n  if (torch) {\n    let v = cameraSpace(pos);\n    return vec3f(v.xy/0.69, v.z);\n  }\n  let to = pos - view.localLamp.xyz;\n  return vec3f(to.x/LIGHT_TAN,-to.z/LIGHT_TAN,-to.y);\n}\nfn lightClip(p: vec3f, torch: bool) -> vec4f {\n  let c = lightSpace(p,torch);\n  return vec4f(c.xy, (c.z-LIGHT_NEAR)*(LIGHT_FAR/(LIGHT_FAR-LIGHT_NEAR)), c.z);\n}\nstruct ScreenVertex {\n  @builtin(position) pos: vec4f,\n  @location(0) uv: vec2f,\n}\n@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> ScreenVertex {\n  let uv=vec2f(f32((i<<1u) & 2u), f32(i & 2u));\n  return ScreenVertex(vec4f(2.*uv.x-1.,1.-2.*uv.y,0.,1.),uv);\n}\n";

// src/runtime/shaders/geometry.wgsl
var geometry_default = "struct Material {\n  albedo: vec4f,\n  params: vec4f,\n}\nstruct Light {\n  position: vec4f,\n  color: vec4f,\n  circuit: vec4f,\n}\n@group(0) @binding(1) var<storage,read> objects: array<ObjectData>;\n@group(0) @binding(2) var<storage,read> meshes: array<vec2u>;\n@group(0) @binding(3) var<storage,read> vertices: array<Vertex>;\n@group(0) @binding(4) var<storage,read> selection: array<u32>;\n@group(0) @binding(5) var<storage,read> materials: array<Material>;\n@group(0) @binding(6) var<storage,read> lamps: array<Light>;\n@group(0) @binding(7) var<storage,read> clusters: array<u32>;\n@group(0) @binding(8) var stock: texture_2d<f32>;\n@group(0) @binding(9) var signs: texture_2d<f32>;\n@group(0) @binding(10) var paper: sampler;\n@group(0) @binding(11) var shadows: texture_depth_2d;\n@group(0) @binding(12) var shadowFilter: sampler_comparison;\n@group(0) @binding(13) var probes: texture_3d<f32>;\n@group(0) @binding(14) var probeFilter: sampler;\n@group(0) @binding(15) var grounding: texture_2d_array<f32>;\n\n// Early depth and surface shading must generate the same clip coordinates.\noverride ALPHA_TEST: bool = true;\nstruct Raster {\n  @invariant @builtin(position) position: vec4f,\n  @location(0) world: vec3f,\n  @location(1) normal: vec3f,\n  @location(2) uv: vec2f,\n  @location(3) @interpolate(flat) paint: vec4f,\n}\nfn transform(obj: ObjectData, v: Vertex) -> vec3f {\n  return rotate(obj.rotation,v.x.xyz*obj.sizeMesh.xyz)+obj.sphere.xyz;\n}\n// baseVertex encodes the list number. Fixed topology offsets keep the indirect\n// buffer portable to WebGPU adapters without non-zero indirect firstInstance.\nfn choose(vi: u32, ii: u32) -> ObjectData {\n  let slot=vi/512u;\n  let packed=selection[slot*u32(view.screenLodCapacity.w)+ii];\n  var object=objects[packed & 0xffffffu];\n  // The radius has served its purpose after visibility. Reuse this local field for LOD blending.\n  object.sphere.w=f32(packed>>24u)/255.;\n  return object;\n}\nfn point(obj: ObjectData, vi: u32) -> Vertex {\n  let first=meshes[u32(obj.sizeMesh.w)].y;\n  let index=vi%512u;\n  let fine=vertices[first+index];\n  if (obj.sphere.w==0.) {return fine;}\n  let row=index/17u;\n  let column=(index%17u)&0xfffffffeu;\n  let coarseRow=select(select(0u,2u,row>0u),select(6u,8u,row==8u),row>=5u);\n  let coarse=vertices[first+coarseRow*17u+column];\n  return Vertex(mix(fine.x,coarse.x,obj.sphere.w),mix(fine.y,coarse.y,obj.sphere.w));\n}\n@vertex fn occluder(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> @builtin(position) vec4f {\n  return project(cameraSpace(transform(objects[selection[ii]],vertices[vi])));\n}\n@vertex fn shadow(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> @builtin(position) vec4f {\n  let obj=choose(vi,ii);\n  return lightClip(transform(obj,point(obj,vi)),vi/512u<12u);\n}\n@vertex fn surface(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Raster {\n  let obj=choose(vi,ii);\n  let v=point(obj,vi);\n  let p=transform(obj,v);\n  let n=normalize(rotate(obj.rotation,vec3f(v.x.w,v.y.xy)/obj.sizeMesh.xyz));\n  return Raster(project(cameraSpace(p)),p,n,v.y.zw,obj.finish);\n}\n\nfn noise(p: vec2f) -> f32 {\n  var p3=fract(vec3f(p.xyx)*vec3f(0.1031,0.1030,0.0973));\n  p3+=dot(p3,p3.yzx+33.33);\n  return fract((p3.x+p3.y)*p3.z);\n}\nfn grain(p: vec2f) -> f32 {\n  let v=floor(p);\n  let s=smoothstep(vec2f(0.),vec2f(1.),fract(p));\n  return mix(mix(noise(v),noise(v+vec2f(1,0)),s.x),mix(noise(v+vec2f(0,1)),noise(v+1.),s.x),s.y);\n}\nfn environment(p: vec3f, r: vec3f, roughness: f32) -> vec3f {\n  let zenith=smoothstep(-0.4,0.65,r.y);\n  let sky=mix(vec3f(0.1,0.071,0.052),vec3f(0.69,0.79,0.87),zenith);\n  let pos=(p-view.gridOrigin.xyz)/(view.gridCell.xyz*view.gridExtent.xyz);\n  let bounced=textureSampleLevel(probes,probeFilter,pos,0.).rgb;\n  let beams=pow(max(0.,cos((p.x+r.x*9.+p.z+r.z*9.)*0.89)),22.);\n  return (sky*0.45+bounced*0.7+vec3f(0.99,0.7,0.42)*beams*zenith*(1.-roughness))*view.power.x;\n}\n\nfn indirect(p: vec3f, n: vec3f) -> vec3f {\n  let pos=(p-view.gridOrigin.xyz)/(view.gridCell.xyz*view.gridExtent.xyz);\n  let probe=textureSampleLevel(probes, probeFilter,pos,0.).rgb;\n  let hemi=mix(vec3f(0.044,0.036,0.031),vec3f(0.16,0.19,0.23),n.y*0.5+0.5);\n  var sun=vec3f(0.);\n  if (view.roofGrid.x>0. && p.y>=view.roof.w-1.) {\n  let local=p.xz-view.roof.xz;\n  let room=view.roofGrid.xy-abs(local);\n  let skylight=smoothstep(0.,6.,min(room.x,room.y)+2.)*smoothstep(-1.,0.,p.y-view.roof.w);\n  // Project the roof grid through the shaft. The penumbra widens toward the ground.\n  let h=max(0.,view.roof.y-p.y);\n  let hit=local+view.sunSlope.xy*h;\n  let edge=view.roofGrid.xy-abs(hit);\n  let aperture=smoothstep(0.,3.,min(edge.y-0.2,edge.x-0.1));\n  let beam=abs(fract(hit/view.roofGrid.zw+0.5)-0.5);\n  let blur=0.021+h*0.0019;\n  let stripe=smoothstep(0.,blur,beam.x-0.021)*smoothstep(0.,blur,beam.y-0.028);\n  let l=normalize(vec3f(view.sunSlope.x,1.,view.sunSlope.y));\n  sun=vec3f(0.65,0.67,0.66)*skylight*aperture*(0.4+0.6*stripe)*max(dot(n,l),0.);\n  }\n  return (hemi+probe*1.16+sun)*view.power.x+vec3f(0.081,0.009,0.006)*view.power.z;\n}\nfn sampleShadow(world: vec3f, n: vec3f, torch: bool) -> f32 {\n  let c=lightClip(world+n*0.018,torch);\n  let proj=c.xyz/max(0.001,c.w);\n  if (max(abs(proj.x),abs(proj.y))>=0.994 || proj.z<0. || proj.z>=1.) { return 1.; }\n  let uv=proj.xy*vec2f(0.25,-0.5)+vec2f(select(0.75,0.25,torch),0.5);\n  return textureSampleCompareLevel(shadows,shadowFilter,uv,proj.z-0.00028);\n}\nfn fresnel(f0: vec3f, cosTheta: f32) -> vec3f {\n  return f0+(1.-f0)*pow(saturate(1.-cosTheta),5.);\n}\n// Cook-Torrance, GGX distribution, Schlick masking and energy-conserving diffuse.\nfn brdf(n: vec3f, v: vec3f, l: vec3f, roughness: f32, f0: vec3f, diffuse: vec3f) -> vec3f {\n  let h=normalize(l+v);\n  let nl=saturate(dot(n,l));\n  let nv=max(dot(n,v),0.002);\n  let nh=saturate(dot(n,h));\n  let a=roughness*roughness;\n  let a2=a*a;\n  let k=(roughness+1.)*(roughness+1.)*0.125;\n  let t=nh*nh*(a2-1.)+1.;\n  let D=a2/(3.14159265*t*t+0.000001);\n  let G=0.25/((nv*(1.-k)+k)*(nl*(1.-k)+k));\n  let F=fresnel(f0,dot(h,v));\n  return ((1.-F)*diffuse*0.31831+min(12.,D*G)*F)*nl;\n}\n\n@fragment fn shade(in: Raster, @builtin(front_facing) front: bool) -> @location(0) vec4f {\n  let p=in.world;\n  let mat=materials[u32(in.paint.x)];\n  let tile=u32(in.paint.y);\n  let kind=u32(mat.params.z);\n  let n=normalize(select(-in.normal,in.normal,front));\n  let v=normalize(view.eyeTime.xyz-p);\n  let uv=in.uv;\n  let dx=dpdx(uv);\n  let dy=dpdy(uv);\n  let mapped=select(p.xz,vec2f(select(p.x,p.z,abs(n.x)>0.7),p.y),abs(n.y)<0.6);\n  let footprint=fwidth(mapped);\n  var base=mat.albedo.rgb;\n  var rough=max(0.075,mat.albedo.w);\n  var emission=mat.params.y;\n  let metal=mat.params.x;\n  if (tile>=128u) {\n    let i=tile-128u;\n    let scale=vec2f(58./2048.,58./3072.);\n    let coord=(vec2f(f32(i%32u),f32(i/32u))*64.+3.)/vec2f(2048,3072)+uv*scale;\n    base*=textureSampleGrad(stock,paper,coord,dx*scale,dy*scale).rgb;\n  } else if (tile>0u) {\n    let j=tile-1u;\n    var offset=vec2f(f32(j%8u)*512.,f32(j/8u)*128.);\n    var size=vec2f(512,128);\n    if (tile>=65u) { offset=vec2f(f32(tile-65u)*256.,1024.); size=vec2f(256,512); }\n    let scale=(size-4.)/vec2f(4096,2048);\n    let coord=(offset+2.)/vec2f(4096,2048)+uv*scale;\n    let ink=textureSampleGrad(signs,paper,coord,dx*scale,dy*scale);\n    if (ALPHA_TEST && ((kind==11u && ink.a<0.44) || (kind==14u && ink.a<0.4))) { discard; }\n    base*=ink.rgb;\n  }\n  if (kind==1u || kind==3u) {\n    let marble=grain(mapped*0.91)+0.43*grain(mapped*5.);\n    let vein=smoothstep(0.73,1.,cos(6.1*marble+mapped.x*2.5+mapped.y*1.7));\n    base*=0.89+0.13*marble-0.11*vein;\n    if (kind==3u) {\n      let st=mapped/1.6;\n      let edge=(0.5-abs(fract(st)-0.5))*1.6;\n      let joint=smoothstep(vec2f(0.),footprint+0.003,vec2f(0.009)+footprint*0.34-edge);\n      let fade=saturate(1.-max(footprint.x,footprint.y)*3.);\n      base*=1.-0.61*max(joint.x,joint.y)*fade-0.038*noise(floor(st));\n      rough+=0.055*vein;\n    }\n  }\n  if (kind==2u) {\n    let band=grain(vec2f(mapped.x*2.8,mapped.y*57.+2.7*sin(mapped.x*2.8)));\n    base*=0.71+0.44*band;\n  }\n  if (kind==6u || kind==4u || kind==5u) {\n    base*=0.84+0.12*grain(mapped*18.)+0.15*grain(mapped*75.);\n    if (kind==5u) { base*=0.87+0.13*abs(sin(mapped.x*77.)*cos(mapped.y*58.)); }\n  }\n  if (kind==10u) {\n    emission*=0.84+0.16*sin(view.eyeTime.w*4.+p.x*0.5)+0.38*smoothstep(0.91,1.,fract(uv.y+view.eyeTime.w*0.18));\n    base*=0.86+0.14*sin(uv.y*420.);\n  }\n  let diffuse=base*(1.-metal);\n  let f0=mix(vec3f(0.041),base,metal);\n  var ao=in.paint.z;\n  let floorBand=(p.y-view.gridOrigin.y+0.075)/view.gridCell.y;\n  let localY=fract(floorBand)*view.gridCell.y-0.075;\n  if (localY<0.9) {\n    let groundUV=(p.xz-view.gridOrigin.xz)/(view.gridCell.xz*view.gridExtent.xz);\n    let baked=textureSampleLevel(grounding,probeFilter,groundUV,i32(floor(floorBand)),0.).r;\n    ao*=mix(baked,1.,smoothstep(0.,0.9,localY));\n  }\n  let refl=reflect(-v,n);\n  var color=diffuse*indirect(p,n)*ao;\n  let spec=fresnel(f0,max(0.,dot(n,v)));\n  color+=environment(p,refl,rough)*spec*(1.-0.68*rough)*ao;\n  let cell=vec3u(clamp(floor((p+n*0.1-view.gridOrigin.xyz)/view.gridCell.xyz),vec3f(0.),view.gridExtent.xyz-1.));\n  let offset=((cell.z*u32(view.gridExtent.y)+cell.y)*u32(view.gridExtent.x)+cell.x)*2u;\n  let start=clusters[offset];\n  let end=start+clusters[offset+1u];\n  for (var i=start;i<end;i++) {\n    let id=clusters[i];\n    let lamp=lamps[id];\n    let toLight=lamp.position.xyz-p;\n    let d2=dot(toLight,toLight);\n    let atten=1.-d2/(lamp.position.w*lamp.position.w);\n    if (atten<=0. || dot(toLight,n)<=0.) {continue;}\n    let l=toLight*inverseSqrt(max(0.00001,d2));\n    var intensity=lamp.color.w*atten*atten/(1.+d2);\n    if (lamp.circuit.x>0.) {\n      intensity*=smoothstep(lamp.circuit.x-0.26,lamp.circuit.x+0.1,l.y);\n    }\n    if (id==u32(view.localLamp.w)) { intensity*=sampleShadow(p,n,false); }\n    var light=lamp.color.rgb*view.power.y;\n    if (lamp.circuit.y==1.) { light*=0.45+0.55*sin(view.eyeTime.w*3.+lamp.position.z)*sin(view.eyeTime.w*3.+lamp.position.z); }\n    if (lamp.circuit.y==2.) { light=lamp.color.rgb; }\n    if ((id%3u)==0u) {\n      light+=vec3f(2.5,0.09,0.03)*view.power.z*(0.72+0.28*sin(view.eyeTime.w*4.5+f32(id%7u)));\n    }\n    color+=brdf(n,v,l,rough,f0,diffuse)*light*intensity;\n  }\n  if (view.power.w>0.) {\n    let radius=distance(view.eyeTime.xyz,p);\n    let alignment=dot(-v,view.forwardNear.xyz);\n    let cone=smoothstep(0.842,0.976,alignment)*(0.73+0.27*smoothstep(0.973,0.998,alignment));\n    let intensity=130.*cone/(1.+radius*radius)*sampleShadow(p,n,true);\n    color+=brdf(n,v,v,rough,f0,diffuse)*vec3f(0.94,0.98,1.)*intensity*view.power.w;\n  }\n  color*=0.43+0.57*ao;\n  var emitPower=select(view.power.y,1.,kind==15u);\n  if (kind==8u || kind==10u) {\n    let retained=smoothstep(0.005,0.064,view.power.y);\n    emitPower+=max(0.,0.32-view.power.y)*retained*step(0.43,fract(f32(tile)*0.618));\n  }\n  color+=base*emission*emitPower;\n  let strength=select(0.,clamp((1.-rough)*0.39+metal*0.24,0.,0.85),kind==3u || kind==12u || kind==13u || metal>0.58);\n  return vec4f(max(color,vec3f(0.)),strength);\n}\n\n// Accumulate radiance and optical depth. Order-independent transmission retains overlapping glass layers.\n@fragment fn glass(in: Raster) -> @location(0) vec4f {\n  let mat=materials[u32(in.paint.x)];\n  let v=normalize(view.eyeTime.xyz-in.world);\n  let n=normalize(in.normal);\n  let edge=pow(1.-abs(dot(n,v)),4.);\n  let env=environment(in.world,reflect(-v,n),0.08);\n  let opacity=min(0.82,mat.params.w+0.54*edge);\n  let optical=-log(1.-opacity);\n  let tint=mat.albedo.rgb*(0.34*view.power.x+0.06)+env*(0.45+edge);\n  return vec4f(tint*optical,optical);\n}\n";

// src/runtime/shaders/pyramid.wgsl
var pyramid_default = "@group(0) @binding(0) var inputDepth: texture_depth_2d;\n@group(0) @binding(1) var previous: texture_2d<f32>;\n@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {\n  return vec4f(f32((i<<1u) & 2u)*2.-1.,1.-f32(i & 2u)*2.,0.,1.);\n}\n@fragment fn initial(@builtin(position) pixel: vec4f) -> @location(0) f32 {\n  let p=vec2i(pixel.xy)*2;\n  return max(max(textureLoad(inputDepth,p,0),textureLoad(inputDepth,p+vec2i(1,0),0)),\n    max(textureLoad(inputDepth,p+vec2i(0,1),0),textureLoad(inputDepth,p+vec2i(1,1),0)));\n}\n@fragment fn reduce(@builtin(position) pixel: vec4f) -> @location(0) f32 {\n  let p=vec2i(pixel.xy)*2;\n  return max(max(textureLoad(previous,p,0).r,textureLoad(previous,p+vec2i(1,0),0).r),\n    max(textureLoad(previous,p+vec2i(0,1),0).r,textureLoad(previous,p+vec2i(1,1),0).r));\n}\n";

// src/runtime/shaders/visibility.wgsl
var visibility_default = "struct Indirect {\n  indices: u32,\n  count: atomic<u32>,\n  firstIndex: u32,\n  baseVertex: i32,\n  firstInstance: u32,\n}\n@group(0) @binding(1) var<storage,read> objects: array<ObjectData>;\n@group(0) @binding(2) var<storage,read> meshes: array<vec2u>;\n@group(0) @binding(3) var<storage,read> pages: array<vec2u>;\n@group(0) @binding(4) var<storage,read_write> draws: array<Indirect>;\n@group(0) @binding(5) var<storage,read_write> visible: array<u32>;\n@group(0) @binding(6) var pyramid: texture_2d<f32>;\n\n// Max depth makes a block with even one uncovered pixel non-occluding.\n// Project a view-space bounding cube, using both the near and far edges.\nfn hidden(c: vec3f, radius: f32) -> bool {\n  if (c.z - radius < 1. || view.depthPyramid.z < 1.) { return false; }\n  let center = vec2f(c.x, -c.y);\n  let inv = 0.5 / vec2f(view.rightTan.w, view.upTan.w);\n  let d = c.z-radius;\n  let lo = (min((center-radius)/d,(center-radius)/(c.z+radius))*inv+0.5)*view.depthPyramid.xy;\n  let hi = (max((center+radius)/d,(center+radius)/(c.z+radius))*inv+0.5)*view.depthPyramid.xy;\n  let extent = max(hi.x-lo.x,hi.y-lo.y)+2.;\n  let mip = i32(ceil(log2(max(1.,extent))));\n  if (mip>=i32(view.depthPyramid.z)) { return false; }\n  let scale = exp2(-f32(mip));\n  let maxCoord = vec2i(textureDimensions(pyramid, mip))-1;\n  let a=clamp(vec2i((lo-1.)*scale),vec2i(0),maxCoord);\n  let b=clamp(vec2i((hi+1.)*scale),vec2i(0),maxCoord);\n  let farthest=max(max(textureLoad(pyramid,a,mip).r, textureLoad(pyramid,b,mip).r),\n    max(textureLoad(pyramid,vec2i(a.x,b.y),mip).r, textureLoad(pyramid,vec2i(b.x,a.y),mip).r));\n  return (1.-NEAR/(d-0.36))*ZSCALE > farthest+0.000012;\n}\nfn emit(slot: u32, id: u32) {\n  let i=atomicAdd(&draws[slot].count,1u);\n  visible[slot*u32(view.screenLodCapacity.w)+i] = id;\n}\nfn caster(pos: vec3f, r: f32, torch: bool) -> bool {\n  let c=lightSpace(pos,torch);\n  if (!torch && (c.z-r>6. || distance(pos,view.localLamp.xyz)>view.forwardNear.w+r)) { return false; }\n  return c.z+r>LIGHT_NEAR && c.z-r<LIGHT_FAR && max(abs(c.x),abs(c.y))<c.z+r*2.1;\n}\n@compute @workgroup_size(64)\nfn compact(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {\n  let page=pages[group.x];\n  if (lane>=page.y) { return; }\n  let id=page.x+lane;\n  let obj=objects[id];\n  let p=obj.sphere.xyz;\n  let r=obj.sphere.w;\n  let dist2=dot(p-view.eyeTime.xyz,p-view.eyeTime.xyz);\n  if (obj.finish.w>0. && dist2>obj.finish.w*obj.finish.w) { return; }\n  let c=cameraSpace(p);\n  let mesh=meshes[u32(obj.sizeMesh.w)].x;\n  let diameter=r*view.screenLodCapacity.y/max(0.01,c.z*view.upTan.w);\n  var shape = mesh;\n  var handle=id;\n  if (mesh==2u && diameter<view.screenLodCapacity.z) { shape=5u; }\n  // Pack an 8-bit blend in the draw list only during the transition. At the\n  // switch every fine vertex has reached an existing coarse vertex.\n  if (shape==2u && diameter<view.screenLodCapacity.z*1.45) {\n    let weight=1.-smoothstep(view.screenLodCapacity.z,view.screenLodCapacity.z*1.45,diameter);\n    handle=id | (u32(255.*weight+0.5)<<24u);\n  }\n  if (mesh!=1u && mesh!=4u) {\n    if (view.depthPyramid.w>0. && caster(p,r,false)) {\n      let shadowLod=select(mesh,5u,mesh==2u && distance(p,view.localLamp.xyz)>r*24.);\n      emit(shadowLod+12u,id);\n    }\n  }\n  if (c.z+r<=NEAR || c.z-r>=FAR || diameter<0.75) { return; }\n  let slope = vec2f(view.rightTan.w,view.upTan.w);\n  if (any(abs(c.xy)>c.z*slope+r*sqrt(1.+slope*slope))) { return; }\n  if (!hidden(c,r)) {\n    emit(shape,handle);\n    // The flashlight and view share an origin. A fully occluded caster cannot be the nearest hit.\n    if (view.power.w>0. && mesh!=1u && mesh!=4u && caster(p,r,true)) { emit(shape+6u,handle); }\n  }\n}\n";

// src/runtime/shaders/post.wgsl
var post_default = "@group(0) @binding(1) var hdr: texture_2d<f32>;\n@group(0) @binding(2) var optical: texture_2d<f32>;\n@group(0) @binding(3) var zBuffer: texture_depth_2d;\n@group(0) @binding(4) var linearFilter: sampler;\n@group(0) @binding(5) var bloom: texture_2d<f32>;\noverride REFLECTION_STEPS: u32 = 0u;\nconst MIN_REFLECTION = 0.02;\n\nfn texel(uv:vec2f)->vec3f {return textureSampleLevel(hdr,linearFilter,uv,0.).rgb;}\nfn luminance(v:vec3f)->f32 {return dot(v,vec3f(0.299,0.587,0.114));}\nfn mapped(v:vec3f)->vec3f {\n  let a=max(vec3f(0.),v);\n  let color=saturate((a*(a*2.51+0.03))/(a*(a*2.43+0.59)+0.14));\n  return pow(color,vec3f(1./2.2));\n}\nfn depthAt(coord:vec2i)->f32 {\n  return linearZ(textureLoad(zBuffer,clamp(coord,vec2i(0),vec2i(view.screenLodCapacity.xy)-1),0));\n}\n@fragment fn extract(in: ScreenVertex) -> @location(0) vec4f {\n  let dx=1./view.screenLodCapacity.xy;\n  let c=0.25*(texel(in.uv+dx)+texel(in.uv-dx)+texel(in.uv+dx*vec2f(-1,1))+texel(in.uv+dx*vec2f(1,-1)));\n  return vec4f(max(c-0.86,vec3f(0.)),1.);\n}\nfn filtered(uv:vec2f,dx:vec2f,center:vec3f)->vec3f {\n  let n=texel(uv-vec2f(0.,dx.y));\n  let e=texel(uv+vec2f(dx.x,0.));\n  let s=texel(uv+vec2f(0.,dx.y));\n  let w=texel(uv-vec2f(dx.x,0.));\n  let l=vec4f(luminance(n),luminance(e),luminance(s),luminance(w));\n  let low=min(min(l.x,l.y),min(l.z,l.w));\n  let high=max(max(l.x,l.y),max(l.z,l.w));\n  let contrast=high-low;\n  if (contrast<max(0.021,0.105*high)) {return center;}\n  let dir=vec2f(l.x-l.z,l.y-l.w);\n  let offset=dir*(0.6/max(0.01,max(abs(dir.x),abs(dir.y))))*dx;\n  let alt=(texel(uv+offset)+texel(uv-offset))*0.5;\n  return mix(center,alt,0.66);\n}\nfn ssr(pixel:vec2i,eyeDir:vec3f,d:f32,inv:vec2f,initial:vec3f,strength:f32)->vec3f {\n  // Reconstruct the quad normal from the same three pixels on every backend.\n  // Implicit derivatives can lose neighbors when only part of a quad runs SSR.\n  let base=pixel & vec2i(-2);\n  let pitch=2.*vec2f(view.rightTan.w,-view.upTan.w)*inv;\n  let v=vec3f(eyeDir.xy-pitch*vec2f(pixel-base),1.);\n  let corner=v*depthAt(base);\n  let dx=(v+vec3f(pitch.x,0.,0.))*depthAt(base+vec2i(1,0))-corner;\n  let dy=(v+vec3f(0.,pitch.y,0.))*depthAt(base+vec2i(0,1))-corner;\n  let normal=normalize(cross(dx,dy)+vec3f(0.,0.,-1e-10));\n  let origin=eyeDir*d;\n  let ray=reflect(normalize(origin),normal);\n  if (ray.z<0.04) {return initial;}\n  // Blend the probe and screen-space reflections by reflective material coverage.\n  let weights=textureGather(3,hdr,linearFilter,(vec2f(base)+1.)*inv);\n  let coverage=dot(select(vec4f(0.),vec4f(1.),weights>vec4f(MIN_REFLECTION)),vec4f(0.25));\n  var previous=0.;\n  for (var i=1u;i<=REFLECTION_STEPS;i++) {\n    let f=f32(i)/f32(REFLECTION_STEPS);\n    let dist=0.09+f*f*31.;\n    let samplePos=origin+ray*dist+normal*0.09;\n    let uv=projectUV(samplePos);\n    if (any(uv>=vec2f(0.997)) || any(uv<vec2f(0.003))) {break;}\n    let hit=samplePos.z-depthAt(vec2i(uv*view.screenLodCapacity.xy));\n    if (hit>0. && hit<0.19+dist-previous) {\n      let p=abs(uv*2.-1.);\n      let confidence=(1.-smoothstep(0.75,1.,max(p.x,p.y)))*(1.-f*0.57);\n      return mix(initial,texel(uv),confidence*strength*coverage);\n    }\n    previous=dist;\n  }\n  return initial;\n}\nfn occlusion(d:f32,p:vec2i)->f32 {\n  let r=i32(clamp(view.screenLodCapacity.y*0.123/max(d,0.05),1.,14.));\n  let a=vec2i(r,0);\n  let b=vec2i(0,r);\n  let dz=vec4f(d)-vec4f(depthAt(p+a),depthAt(p-a),depthAt(p+b),depthAt(p-b));\n  let weight=smoothstep(vec4f(0.016),vec4f(0.16),dz)*(1.-smoothstep(vec4f(0.16),vec4f(1.4),dz));\n  return 1.-dot(weight,vec4f(0.107));\n}\nfn shafts(world:vec3f,ray:vec3f)->vec3f {\n  let eye=view.eyeTime.xyz;\n  let len=length(world-eye);\n  var scattering=vec3f(0.);\n  // Integrate the active projector frustum along the camera ray to the opaque surface.\n  if (view.lens.w>0.) {\n    for(var i=0;i<12;i++) {\n      let s=eye-view.lens.xyz+ray*(f32(i)+0.5)*min(len,view.lens.w*1.45)/12.;\n      let t=dot(s.xz,view.axis.xz);\n      let axis=vec2f(dot(s.xz,vec2f(-view.axis.z,view.axis.x)),s.y-view.axis.y*t);\n      let extent=max(0.02,t)*view.screen.xy/view.lens.w;\n      if (t>0. && t<view.lens.w) {\n        let density=1.-smoothstep(0.75,1.,max(abs(axis.x/extent.x),abs(axis.y/extent.y)));\n        scattering+=vec3f(0.27,0.32,0.45)*density/(0.6+0.17*t);\n      }\n    }\n  }\n  if (view.roofGrid.x>0. && eye.y>=view.roof.w && all(abs(eye.xz-view.roof.xz)<view.roofGrid.xy+vec2f(8.,15.))) {\n    let t=clamp((mix(view.roof.w,view.roof.y,0.625)-eye.y)/select(0.001,ray.y,abs(ray.y)>0.001),0.,len);\n    let p=eye+ray*t-vec3f(view.roof.x,view.roof.w,view.roof.z);\n    let light=pow(0.5+0.5*sin(0.785*(p.x+0.26*p.y)),6.);\n    scattering+=vec3f(0.088,0.092,0.09)*light*smoothstep(0.,21.,len)*saturate(view.roofGrid.y-2.-abs(p.z))*saturate(ray.y+0.33);\n  }\n  return scattering*view.power.y;\n}\n@fragment fn grade(in:ScreenVertex)->@location(0) vec4f {\n  let p=vec2i(in.pos.xy);\n  let raw=textureLoad(hdr,p,0);\n  let inv=1./view.screenLodCapacity.xy;\n  let d=depthAt(p);\n  let xy=(in.uv*2.-1.)*vec2f(view.rightTan.w,-view.upTan.w);\n  let eyeDir=vec3f(xy,1.);\n  let world=view.eyeTime.xyz+(view.forwardNear.xyz+xy.x*view.rightTan.xyz+xy.y*view.upTan.xyz)*d;\n  var color=filtered(in.uv,inv,raw.rgb);\n  if (REFLECTION_STEPS>0u && raw.a>MIN_REFLECTION && d<58.) { color=ssr(p,eyeDir,d,inv,color,raw.a); }\n  color*=occlusion(d,p);\n  let glass=textureLoad(optical,p,0);\n  color=mix(color,glass.rgb/max(0.0001,glass.a),1.-exp(-glass.a));\n  let away=normalize(world-view.eyeTime.xyz);\n  let density=view.fog.w*(1.+0.45*saturate(-world.y*0.25));\n  let fog=1.-exp(-density*d);\n  color=mix(color,view.fog.rgb,fog)+shafts(world,away);\n  let offset=inv*6.5;\n  let halo=textureSampleLevel(bloom,linearFilter,in.uv,0.).rgb*2.+\n    textureSampleLevel(bloom,linearFilter,in.uv+offset,0.).rgb+textureSampleLevel(bloom,linearFilter,in.uv-offset,0.).rgb+\n    textureSampleLevel(bloom,linearFilter,in.uv+offset*vec2f(-1,1),0.).rgb+textureSampleLevel(bloom,linearFilter,in.uv+offset*vec2f(1,-1),0.).rgb;\n  color+=halo*0.023;\n  let edge=in.uv-0.5;\n  let vignette=1.-0.49*dot(edge,edge);\n  return vec4f(mapped(color*vignette*1.07),1.);\n}\n";

// src/runtime/shaders/hud.wgsl
var hud_default = "struct Quad {\n  rect: vec4f,\n  region: vec4f,\n  tint: vec4f,\n}\nstruct Output {\n  @builtin(position) position: vec4f,\n  @location(0) uv: vec2f,\n  @location(1) color: vec4f,\n  @location(2) flatColor: f32,\n}\n@group(0) @binding(0) var<storage,read> quads: array<Quad>;\n@group(0) @binding(1) var glyphs: texture_2d<f32>;\n@group(0) @binding(2) var linearFilter: sampler;\n@vertex fn glyph(@builtin(vertex_index) vi:u32,@builtin(instance_index) ii:u32)->Output {\n  let corner=array<vec2f,6>(vec2f(0,0),vec2f(1,0),vec2f(1,1),vec2f(0,0),vec2f(1,1),vec2f(0,1));\n  let q=quads[ii];\n  let xy=corner[vi];\n  let screen=(q.rect.xy+q.rect.zw*xy)/vec2f(1280.,720.);\n  return Output(vec4f(screen*vec2f(2.,-2.)+vec2f(-1.,1.),0,1),\n    (q.region.xy+q.region.zw*xy)/vec2f(4096.,2048.),q.tint,select(0.,1.,q.region.z==0.));\n}\n@fragment fn print(in:Output)->@location(0) vec4f {\n  let ink=textureSampleLevel(glyphs,linearFilter,in.uv,0.).a;\n  return in.color*vec4f(1.,1.,1.,max(in.flatColor,ink));\n}\n";

// src/runtime/device.ts
async function openDevice(gpu, timestamp = true) {
  const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("No high-performance or integrated GPU adapter was available");
  const timestamps = timestamp && adapter.features.has("timestamp-query");
  const features = timestamps ? ["timestamp-query"] : [];
  const info = adapter.info;
  const caps = {
    vendor: info?.vendor,
    architecture: info?.architecture,
    device: info?.device,
    description: info?.description,
    features: Array.from(adapter.features).sort(),
    timestamps,
    fallback: info?.isFallbackAdapter ?? null,
    storageLimit: adapter.limits.maxStorageBufferBindingSize
  };
  const device = await adapter.requestDevice({ requiredFeatures: features });
  return { device, caps };
}
var Resources = class {
  constructor(device) {
    this.device = device;
  }
  device;
  buffers = [];
  textures = [];
  bufferBytes = 0;
  textureBytes = 0;
  buffer(label, usage, input) {
    const size = Math.max(4, Math.ceil((typeof input === "number" ? input : input.byteLength) / 4) * 4);
    const b = this.device.createBuffer({ label, size, usage, mappedAtCreation: typeof input !== "number" });
    if (typeof input !== "number") {
      new Uint8Array(b.getMappedRange()).set(new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
      b.unmap();
    }
    this.bufferBytes += size;
    this.buffers.push(b);
    return b;
  }
  texture(label, format, width, height, mips = 1, depth = 1, use = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING) {
    const texture = this.device.createTexture({
      label,
      format,
      size: [width, height, depth],
      dimension: depth > 1 ? "3d" : "2d",
      usage: use,
      mipLevelCount: mips
    });
    const bpp = format === "rgba16float" ? 8 : 4;
    for (let level = 0; level < mips; level++)
      this.textureBytes += Math.max(1, width >> level) * Math.max(1, height >> level) * depth * bpp;
    this.textures.push(texture);
    return texture;
  }
  atlas(label, width, height, rgba, encoder, mipmap, sampler) {
    const t = this.texture(
      label,
      "rgba8unorm-srgb",
      width,
      height,
      5,
      1,
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    );
    if (rgba.length !== width * height * 4) throw new RangeError(`Wrong pixel count for ${label}`);
    this.device.queue.writeTexture({ texture: t }, rgba, { bytesPerRow: width * 4 }, [width, height]);
    let prev = t.createView({ baseMipLevel: 0, mipLevelCount: 1 });
    for (let mip = 1; mip < t.mipLevelCount; mip++) {
      const dst = t.createView({ baseMipLevel: mip, mipLevelCount: 1 });
      const group = this.device.createBindGroup({
        layout: mipmap.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: prev },
          { binding: 1, resource: sampler }
        ]
      });
      const pass = encoder.beginRenderPass({ colorAttachments: [clear(dst)] });
      pass.setPipeline(mipmap);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      prev = dst;
    }
    return t.createView();
  }
  /** Bake diffuse irradiance samples once from the actual point/spot array, not the active light budget. */
  bake(grid2) {
    const [x0, y0, z0, , sx, sy, sz, , w, h, d] = grid2.bounds;
    const rgb = grid2.lamps.map((l) => linear(l.color));
    const values = new Uint8Array(w * h * d * 4);
    grid2.lookup.forEach((list, i) => {
      let r = 0, g = 0, b = 0;
      const x = x0 + (i % w + 0.5) * sx, y = y0 + (Math.floor(i / w) % h + 0.5) * sy, z = z0 + (Math.floor(i / (w * h)) + 0.5) * sz;
      for (const j of list) {
        const l = grid2.lamps[j];
        const d2 = (l.position[0] - x) ** 2 + (l.position[1] - y) ** 2 + (l.position[2] - z) ** 2;
        const bounce = 0.27 * l.intensity * Math.max(0, 1 - d2 / (l.radius * l.radius)) / (5 + d2);
        r += rgb[j][0] * bounce;
        g += rgb[j][1] * bounce;
        b += rgb[j][2] * bounce;
      }
      values.set([Math.min(255, 255 * r), Math.min(255, 255 * g), Math.min(255, 255 * b), 255], 4 * i);
    });
    const texture = this.texture(
      "Irradiance",
      "rgba8unorm",
      w,
      h,
      1,
      d,
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    );
    this.device.queue.writeTexture({ texture }, values, { bytesPerRow: w * 4, rowsPerImage: h }, [w, h, d]);
    return texture.createView();
  }
  grounding({ width, height, layers, pixels }) {
    const t = this.device.createTexture({
      label: "Floor AO",
      size: [width, height, layers],
      format: "r8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });
    this.device.queue.writeTexture({ texture: t }, pixels, { bytesPerRow: width, rowsPerImage: height }, [
      width,
      height,
      layers
    ]);
    this.textures.push(t);
    this.textureBytes += pixels.length;
    return t.createView({ dimension: "2d-array" });
  }
  dispose() {
    for (const b of this.buffers) b.destroy();
    for (const t of this.textures) t.destroy();
    this.buffers.length = this.textures.length = 0;
  }
};
function clear(view, value = [0, 0, 0, 0]) {
  return { view, clearValue: value, loadOp: "clear", storeOp: "store" };
}
function clearZ(view) {
  return { view, depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "store" };
}
async function moduleFor(device, label, code) {
  const module = device.createShaderModule({ label, code });
  const info = await module.getCompilationInfo();
  const errors = info.messages.filter((m) => m.type === "error");
  if (errors.length)
    throw new Error(label + "\n" + errors.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join("\n"));
  return module;
}
var mipShader = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var bilinear: sampler;
struct Output {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn vs(@builtin(vertex_index) i:u32)->Output {
  let uv=vec2f(f32((i<<1u) & 2u),f32(i & 2u));
  return Output(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),uv);
}
@fragment fn fs(i:Output)->@location(0) vec4f {
  return textureSample(src,bilinear,i.uv);
}`;

// src/runtime/counters.ts
var DRAW_SLOTS = 6 /* Count */ * 3;
var COUNTERS = DRAW_SLOTS * 5;
var TIME_OFFSET = 512;
var QUERY_CAPACITY = 40;
var SIZE = TIME_OFFSET + QUERY_CAPACITY * 8;
function solidDepthMask(scene) {
  let opaque = (1 << 6 /* Count */) - 1 & ~(1 << 1 /* Glass */) & ~(1 << 4 /* Card */);
  for (let i = 0; i < scene.count * STRIDE; i += STRIDE) {
    const surface = scene.materials[scene.data[i + 12]].surface;
    if (surface !== 11 /* Leaf */ && surface !== 14 /* Mark */) continue;
    const shape = scene.bank.meshes[scene.data[i + 7]].shape;
    opaque &= ~(1 << shape);
    if (shape === 2 /* Profile */) opaque &= ~(1 << 5 /* Low */);
  }
  return opaque;
}
function drawTotals(counts, depthMask, directTriangles, directDraws) {
  let visible = 0, triangles = directTriangles, nonEmptyDraws = directDraws, lod = 0, earlyDepthTriangles = 0, shadowTriangles = 0;
  for (let i = 0; i < DRAW_SLOTS; i++) {
    const n = counts[5 * i + 1], tris = counts[5 * i] * n / 3;
    if (i < 6 /* Count */) {
      visible += n;
      if (depthMask & 1 << i) {
        earlyDepthTriangles += tris;
        if (n) nonEmptyDraws++;
      }
    } else shadowTriangles += tris;
    if (i === 5 /* Low */) lod = n;
    triangles += tris;
    if (n) nonEmptyDraws++;
  }
  return {
    visible,
    triangles: triangles + earlyDepthTriangles,
    earlyDepthTriangles,
    shadowTriangles,
    nonEmptyDraws,
    lod
  };
}
var Counters = class {
  constructor(resources, timestamps) {
    this.resources = resources;
    this.timestamps = timestamps;
    const usage = GPUBufferUsage;
    if (timestamps) {
      this.queries = resources.device.createQuerySet({ type: "timestamp", count: QUERY_CAPACITY });
      this.timings = resources.buffer("Timestamps", usage.QUERY_RESOLVE | usage.COPY_SRC, QUERY_CAPACITY * 8);
    }
    for (let i = 0; i < 5; i++)
      this.pool.push(resources.buffer("Frame readback", usage.COPY_DST | usage.MAP_READ, SIZE));
  }
  resources;
  timestamps;
  queries;
  timings;
  pool = [];
  labels = [];
  begin() {
    this.labels = [];
  }
  time(label) {
    const index = this.labels.push(label) - 1;
    if (!this.queries) return void 0;
    if (index * 2 >= QUERY_CAPACITY) throw new RangeError("GPU pass capacity exceeded");
    return { querySet: this.queries, beginningOfPassWriteIndex: index * 2, endOfPassWriteIndex: index * 2 + 1 };
  }
  submit(encoder, indirect, directTriangles, directDraws, depthMask) {
    const target = this.pool.pop();
    if (!target) throw new Error("Too many frames in flight. Await an earlier submission before rendering again.");
    const labels = this.labels;
    encoder.copyBufferToBuffer(indirect, 0, target, 0, COUNTERS * 4);
    if (this.queries && this.timings) {
      encoder.resolveQuerySet(this.queries, 0, labels.length * 2, this.timings, 0);
      encoder.copyBufferToBuffer(this.timings, 0, target, TIME_OFFSET, labels.length * 16);
    }
    this.resources.device.queue.submit([encoder.finish()]);
    return target.mapAsync(GPUMapMode.READ).then(() => {
      const result = target.getMappedRange();
      const counts = new Uint32Array(result, 0, COUNTERS);
      const submissions = drawTotals(counts, depthMask, directTriangles, directDraws);
      let gpuMs = null;
      let passes = null;
      if (this.queries) {
        const ticks = new BigUint64Array(result, TIME_OFFSET, labels.length * 2);
        passes = {};
        for (let i = 0; i < labels.length; i++) {
          const duration = Number(ticks[i * 2 + 1] - ticks[i * 2]) / 1e6;
          passes[labels[i]] = (passes[labels[i]] ?? 0) + duration;
        }
        gpuMs = Number(ticks[ticks.length - 1] - ticks[0]) / 1e6;
        if (gpuMs <= 0 || Object.values(passes).some((t) => t < 0)) {
          gpuMs = null;
          passes = null;
        }
      }
      return { gpuMs, passes, ...submissions };
    }).finally(() => {
      target.unmap();
      this.pool.push(target);
    });
  }
  dispose() {
    this.queries?.destroy();
  }
};

// src/runtime/renderer.ts
var MIPS = 5;
var DEPTH_W = 512;
var DEPTH_H = 256;
var depthFormat = "depth32float";
var hdrFormat = "rgba16float";
var baseDepth = { format: depthFormat, depthWriteEnabled: true, depthCompare: "less" };
var colorAdd = { srcFactor: "one", dstFactor: "one", operation: "add" };
function instructions() {
  const initial = new Uint32Array(COUNTERS);
  for (let pass = 0; pass < 3; pass++) {
    let begin = 0;
    for (let i = 0; i < 6 /* Count */; i++) {
      const slot = pass * 6 /* Count */ + i;
      initial.set([topologies[i], 0, begin, slot * 512, 0], slot * 5);
      begin += topologies[i];
    }
  }
  return initial;
}
function binding(buffer) {
  return { buffer };
}
var SceneRenderer = class _SceneRenderer {
  constructor(device, scene, options) {
    this.device = device;
    this.scene = scene;
    this.options = options;
    const { width, height, shadowSize, grid: grid2 } = options;
    const r = this.resources = new Resources(device);
    this.grid = new LightGrid(scene.lights, grid2.min, grid2.max, grid2.step, options.lightsPerCluster);
    this.residency = new Residency(scene, options.pageLimit);
    this.depthMask = solidDepthMask(scene);
    if (this.residency.capacity > 16777216) throw new RangeError("Resident instance IDs require 24 bits");
    const roof = scene.skylight;
    if (roof) this.uniform.set([...roof.center, roof.floor, ...roof.halfSize, ...roof.spacing, ...roof.slope], 48);
    this.counts = new Counters(r, device.features.has("timestamp-query"));
    const u = GPUBufferUsage;
    this.view = r.buffer("View", u.UNIFORM | u.COPY_DST, this.uniform.byteLength);
    this.instances = r.buffer("Resident objects", u.STORAGE | u.COPY_DST, this.residency.capacity * STRIDE * 4);
    device.queue.writeBuffer(this.instances, 0, this.residency.initial);
    this.pages = r.buffer("Page schedule", u.STORAGE | u.COPY_DST, this.residency.groups.byteLength);
    this.indices = r.buffer("Shared indices", u.INDEX, Uint16Array.from(scene.bank.indices));
    this.indirect = r.buffer("Indirect commands", u.INDIRECT | u.STORAGE | u.COPY_DST | u.COPY_SRC, this.initial);
    this.glyphs = r.buffer("HUD", u.STORAGE | u.COPY_DST, 2048 * 12 * 4);
    this.depth = r.texture("Depth", depthFormat, width, height).createView();
    this.opaque = r.texture("Linear HDR", hdrFormat, width, height).createView();
    this.optical = r.texture("Glass optical depth", hdrFormat, width, height).createView();
    this.bright = r.texture("Bloom", hdrFormat, Math.max(1, width >> 2), Math.max(1, height >> 2)).createView();
    this.shadowMap = r.texture("Local + torch atlas", depthFormat, shadowSize * 2, shadowSize).createView();
    this.coarseDepth = r.texture("Occluders", depthFormat, DEPTH_W, DEPTH_H).createView();
    const hzb = r.texture("Hierarchical Z", "r32float", DEPTH_W / 2, DEPTH_H / 2, MIPS);
    this.hierarchy = hzb.createView();
    for (let mip = 0; mip < MIPS; mip++) this.levels.push(hzb.createView({ baseMipLevel: mip, mipLevelCount: 1 }));
  }
  device;
  scene;
  options;
  resources;
  residency;
  grid;
  counts;
  uniform = new Float32Array(72);
  initial = instructions();
  view;
  instances;
  pages;
  indices;
  indirect;
  glyphs;
  depth;
  opaque;
  optical;
  bright;
  shadowMap;
  coarseDepth;
  levels = [];
  hierarchy;
  pyramidPasses = [];
  occlusion;
  depthMask;
  earlyDepth;
  color;
  masked;
  transparency;
  cast;
  extract;
  grade;
  overlay;
  culler;
  cullGroup;
  lastShadow = -1;
  shadowAt = -Infinity;
  static async create(device, scene, options, art) {
    device.pushErrorScope("validation");
    let renderer;
    try {
      renderer = new _SceneRenderer(device, scene, options);
      await renderer.setup(art);
    } catch (error) {
      renderer?.dispose();
      throw error;
    } finally {
      const error = await device.popErrorScope();
      if (error) {
        renderer?.dispose();
        throw new Error(error.message);
      }
    }
    return renderer;
  }
  async setup(art) {
    const { resources: r, device: d, scene: s, options: o } = this, u = GPUBufferUsage;
    const [geo, depth, cull, fx, ui, mip] = await Promise.all([
      moduleFor(d, "Surface", common_default + geometry_default),
      moduleFor(d, "Depth reduction", pyramid_default),
      moduleFor(d, "Culling", common_default + visibility_default),
      moduleFor(d, "Post", common_default + post_default),
      moduleFor(d, "HUD", hud_default),
      moduleFor(d, "Mipmaps", mipShader)
    ]);
    const linear2 = d.createSampler({ minFilter: "linear", magFilter: "linear", mipmapFilter: "linear" });
    const anisotropic = d.createSampler({
      minFilter: "linear",
      magFilter: "linear",
      mipmapFilter: "linear",
      maxAnisotropy: 4
    });
    const sampler = d.createSampler({ compare: "less-equal", minFilter: "linear", magFilter: "linear" });
    const mipmap = d.createRenderPipeline({
      layout: "auto",
      vertex: { module: mip, entryPoint: "vs" },
      fragment: { module: mip, entryPoint: "fs", targets: [{ format: "rgba8unorm-srgb" }] }
    });
    const encoder = d.createCommandEncoder({ label: "Offline atlas upload" });
    const signs = r.atlas("Signage", 4096, 2048, art.signs, encoder, mipmap, linear2);
    const goods = r.atlas("Merchandise", 2048, 3072, art.products, encoder, mipmap, linear2);
    d.queue.submit([encoder.finish()]);
    const probes = r.bake(this.grid);
    const grounding = r.grounding(bakeGrounding(s.grounding, o.grid.min, o.grid.max, o.grid.step[1]));
    const meshes = r.buffer("Mesh directory", u.STORAGE, s.meshTable());
    const vertex = r.buffer("Packed mesh bank", u.STORAGE, Float32Array.from(s.bank.vertices));
    const finish = r.buffer("PBR materials", u.STORAGE, s.materialTable());
    const grid2 = r.buffer("Cluster lookup", u.STORAGE, this.grid.entries);
    const lamps = r.buffer("Lights", u.STORAGE, this.grid.values);
    const occluders = r.buffer(
      "Occluder IDs",
      u.STORAGE,
      Uint32Array.from(s.occluders, (id) => {
        const slot = this.residency.positions[id];
        if (!(slot >= 0) || s.data[id * STRIDE + 7] !== s.bank.box)
          throw new Error("Structural occluders must be resident opaque boxes");
        return slot;
      })
    );
    const selection = r.buffer("Draw lists", u.STORAGE, this.residency.capacity * 6 /* Count */ * 3 * 4);
    const uniform = binding(this.view), objects = binding(this.instances);
    const bindings = [
      uniform,
      objects,
      binding(meshes),
      binding(vertex),
      binding(selection),
      binding(finish),
      binding(lamps),
      binding(grid2),
      goods,
      signs,
      anisotropic,
      this.shadowMap,
      sampler,
      probes,
      linear2,
      grounding
    ];
    const group = (pipeline, resources, indices) => d.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: (indices ?? resources.map((_, i) => i)).map((i) => ({ binding: i, resource: resources[i] }))
    });
    const pass = (desc, resources, indices) => {
      const pipeline = d.createRenderPipeline({ ...desc, layout: "auto" });
      return { pipeline, group: group(pipeline, resources, indices) };
    };
    this.occlusion = pass(
      {
        label: "Structure depth",
        vertex: { module: geo, entryPoint: "occluder" },
        primitive: { cullMode: "back" },
        depthStencil: baseDepth
      },
      [uniform, objects, binding(meshes), binding(vertex), binding(occluders)],
      [0, 1, 3, 4]
    );
    this.cast = pass(
      {
        label: "Shadow atlas",
        vertex: { module: geo, entryPoint: "shadow" },
        primitive: { cullMode: "back" },
        depthStencil: { ...baseDepth, depthBias: 2, depthBiasSlopeScale: 1.1 }
      },
      bindings,
      [0, 1, 2, 3, 4]
    );
    for (let i = 0; i < MIPS; i++) {
      const pipe = i >= 2 ? this.pyramidPasses[1].pipeline : d.createRenderPipeline({
        label: "Max Z",
        layout: "auto",
        vertex: { module: depth, entryPoint: "fullscreen" },
        fragment: { module: depth, entryPoint: i ? "reduce" : "initial", targets: [{ format: "r32float" }] }
      });
      this.pyramidPasses.push({
        pipeline: pipe,
        group: group(pipe, [this.coarseDepth, this.levels[i - 1]], [i ? 1 : 0])
      });
    }
    this.culler = d.createComputePipeline({
      label: "Classify & compact",
      layout: "auto",
      compute: { module: cull, entryPoint: "compact" }
    });
    this.cullGroup = group(this.culler, [
      uniform,
      objects,
      binding(meshes),
      binding(this.pages),
      binding(this.indirect),
      binding(selection),
      this.hierarchy
    ]);
    this.earlyDepth = pass(
      {
        label: "Opaque depth",
        vertex: { module: geo, entryPoint: "surface" },
        depthStencil: { ...baseDepth, depthBias: 2 },
        primitive: { cullMode: "back" }
      },
      bindings,
      [0, 1, 2, 3, 4]
    );
    const surface = (mask) => pass(
      {
        label: mask ? "Masked PBR" : "Opaque PBR",
        vertex: { module: geo, entryPoint: "surface" },
        depthStencil: baseDepth,
        primitive: { cullMode: "back" },
        fragment: {
          module: geo,
          entryPoint: "shade",
          constants: { ALPHA_TEST: Number(mask) },
          targets: [{ format: hdrFormat }]
        }
      },
      bindings
    );
    this.color = surface(false);
    this.masked = surface(true);
    this.transparency = pass(
      {
        label: "Glass",
        vertex: { module: geo, entryPoint: "surface" },
        primitive: { cullMode: "back" },
        depthStencil: { ...baseDepth, depthWriteEnabled: false },
        fragment: {
          module: geo,
          entryPoint: "glass",
          targets: [{ format: hdrFormat, blend: { color: colorAdd, alpha: colorAdd } }]
        }
      },
      bindings,
      [0, 1, 2, 3, 4, 5, 13, 14]
    );
    const postInputs = [uniform, this.opaque, this.optical, this.depth, linear2, this.bright];
    this.extract = pass(
      {
        label: "Bloom",
        vertex: { module: fx, entryPoint: "fullscreen" },
        fragment: { module: fx, entryPoint: "extract", targets: [{ format: hdrFormat }] }
      },
      postInputs,
      [0, 1, 4]
    );
    this.grade = pass(
      {
        label: "Optical finish",
        vertex: { module: fx, entryPoint: "fullscreen" },
        fragment: {
          module: fx,
          entryPoint: "grade",
          targets: [{ format: o.output }],
          constants: { REFLECTION_STEPS: o.reflectionSteps }
        }
      },
      postInputs
    );
    this.overlay = pass(
      {
        label: "Instrumentation",
        vertex: { module: ui, entryPoint: "glyph" },
        fragment: {
          module: ui,
          entryPoint: "print",
          targets: [
            {
              format: o.output,
              blend: {
                alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
                color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" }
              }
            }
          ]
        }
      },
      [binding(this.glyphs), signs, linear2]
    );
  }
  camera(input) {
    const { eye, look, power, seconds, fov } = input, o = this.options, a = this.uniform;
    const dx = look[0] - eye[0], dy = look[1] - eye[1], dz = look[2] - eye[2];
    const len = Math.hypot(dx, dy, dz), h = Math.hypot(dx, dz);
    if (!(len > 0 && h > 1e-6)) throw new RangeError("Camera needs a non-vertical view direction");
    const tan = Math.tan(fov * Math.PI / 360);
    a.set([
      ...eye,
      seconds,
      dx / len,
      dy / len,
      dz / len,
      0.06,
      -dz / h,
      0,
      dx / h,
      tan * o.width / o.height,
      -dx * dy / (h * len),
      h / len,
      -dz * dy / (h * len),
      tan,
      o.width,
      o.height,
      o.lodPixels,
      this.residency.capacity,
      ...power
    ]);
    const local = this.grid.strongest(eye);
    a[7] = local < 0 ? 0 : this.scene.lights[local].radius;
    const torch = power[3] > 0;
    const refresh = local >= 0 && (torch || local !== this.lastShadow || seconds < this.shadowAt || seconds - this.shadowAt >= 0.125);
    if (refresh) {
      this.lastShadow = local;
      this.shadowAt = seconds;
    }
    if (local < 0) this.lastShadow = -1;
    a.set([...local < 0 ? [0, 0, 0] : this.scene.lights[local].position, local < 0 ? 16777215 : local], 24);
    a.set(this.grid.bounds, 28);
    a.set([DEPTH_W / 2, DEPTH_H / 2, o.occlusion === false ? 0 : MIPS, +refresh, ...input.fog], 40);
    let best = Infinity;
    a[63] = 0;
    for (const beam of this.scene.projectors) {
      const [x, y, z] = beam.lens, [ex, ey, ez] = beam.screen;
      const length = Math.hypot(ex - x, ez - z);
      const d = Math.hypot(eye[0] - (x + ex) * 0.5, eye[2] - (z + ez) * 0.5);
      if (length < 1e-5 || d > length + 3 || d >= best || Math.abs(eye[1] - ey) > 4.5) continue;
      a.set([x, y, z, length, (ex - x) / length, (ey - y) / length, (ez - z) / length, 0, ...beam.halfSize], 60);
      best = d;
    }
    return { torch, refresh };
  }
  render(input, output, overlay) {
    const { device: d, options: o, counts, initial } = this;
    const stream = this.residency.update(
      input.eye,
      (offset, data, count) => d.queue.writeBuffer(this.instances, offset, data, 0, count),
      input.forecast
    );
    const start = performance.now();
    const { torch, refresh } = this.camera(input);
    d.queue.writeBuffer(this.view, 0, this.uniform);
    d.queue.writeBuffer(this.pages, 0, this.residency.groups, 0, stream.blocks * 2);
    d.queue.writeBuffer(this.indirect, 0, initial);
    if (overlay?.length) d.queue.writeBuffer(this.glyphs, 0, overlay);
    const encoder = d.createCommandEncoder();
    counts.begin();
    let draws = 0, switches = 0, passes = 0, direct = 0, triangles = 0;
    const set = (p, s) => {
      p.setPipeline(s.pipeline);
      p.setBindGroup(0, s.group);
      switches++;
    };
    const begin = (label, s, color, depth) => {
      const p = encoder.beginRenderPass({
        label,
        colorAttachments: color,
        depthStencilAttachment: depth,
        timestampWrites: counts.time(label)
      });
      passes++;
      set(p, s);
      return p;
    };
    const screen = (label, s, out) => {
      const p = begin(label, s, [clear(out)]);
      p.draw(3);
      draws++;
      direct++;
      triangles++;
      return p;
    };
    const list = (p, base, glass2 = false) => {
      p.setIndexBuffer(this.indices, "uint16");
      let current = this.color;
      for (let i = 0; i < 6 /* Count */; i++) {
        if (i === 1 /* Glass */ !== glass2 || base > 0 && i === 4 /* Card */) continue;
        if (base === 0 && !glass2) {
          const material = this.depthMask & 1 << i ? this.color : this.masked;
          if (material !== current) {
            set(p, material);
            current = material;
          }
        }
        p.drawIndexedIndirect(this.indirect, (base + i) * 20);
        draws++;
      }
    };
    if (o.occlusion !== false) {
      const p = begin("structure", this.occlusion, [], clearZ(this.coarseDepth));
      p.setIndexBuffer(this.indices, "uint16");
      p.drawIndexed(36, this.scene.occluders.length);
      p.end();
      draws++;
      direct++;
      triangles += this.scene.occluders.length * 12;
      for (let level = 0; level < MIPS; level++) screen("hiz", this.pyramidPasses[level], this.levels[level]).end();
    }
    const cp = encoder.beginComputePass({ timestampWrites: counts.time("visibility") });
    cp.setPipeline(this.culler);
    cp.setBindGroup(0, this.cullGroup);
    cp.dispatchWorkgroups(stream.blocks);
    cp.end();
    switches++;
    if (torch || refresh) {
      const size = o.shadowSize;
      const shadow = begin("shadows", this.cast, [], clearZ(this.shadowMap));
      if (torch) {
        shadow.setViewport(0, 0, size, size, 0, 1);
        list(shadow, 6 /* Count */);
      }
      if (refresh) {
        shadow.setViewport(size, 0, size, size, 0, 1);
        list(shadow, 2 * 6 /* Count */);
      }
      shadow.end();
    }
    if (this.depthMask) {
      const depth = begin("earlyDepth", this.earlyDepth, [], clearZ(this.depth));
      depth.setIndexBuffer(this.indices, "uint16");
      for (let i = 0; i < 6 /* Count */; i++) {
        if (!(this.depthMask & 1 << i)) continue;
        depth.drawIndexedIndirect(this.indirect, i * 20);
        draws++;
      }
      depth.end();
    }
    const main = begin(
      "opaque",
      this.color,
      [clear(this.opaque, [0.08, 0.1, 0.12, 0])],
      this.depthMask ? { view: this.depth, depthLoadOp: "load", depthStoreOp: "store" } : clearZ(this.depth)
    );
    list(main, 0);
    main.end();
    const glass = begin("glass", this.transparency, [clear(this.optical)], { view: this.depth, depthReadOnly: true });
    list(glass, 0, true);
    glass.end();
    screen("bloom", this.extract, this.bright).end();
    const grade = screen("post", this.grade, output);
    if (overlay?.length) {
      set(grade, this.overlay);
      const n = overlay.length / 12;
      grade.draw(6, n);
      draws++;
      direct++;
      triangles += n * 2;
    }
    grade.end();
    const ready = counts.submit(encoder, this.indirect, triangles, direct, this.depthMask);
    return { ready, draws, switches, passes, computePasses: 1, prepMs: performance.now() - start, stream };
  }
  dispose() {
    this.residency.dispose();
    this.counts.dispose();
    this.resources.dispose();
  }
};

// src/runtime/profile.ts
var columns = [
  "frameMs",
  "mainMs",
  "simulationMs",
  "visibilityMs",
  "preparationMs",
  "gpuMs",
  "draws",
  "nonEmptyDraws",
  "switches",
  "passes",
  "computePasses",
  "candidates",
  "visible",
  "culled",
  "triangles",
  "earlyDepthTriangles",
  "shadowTriangles",
  "lod",
  "activeBodies",
  "contacts",
  "physicsMs",
  "pending",
  "decodeMs",
  "workerDecodeMs",
  "uploadMs",
  "uploadBytes",
  "pagesIn",
  "evictions",
  "residentPages",
  "missingInstances",
  "processBytes",
  "heapBytes",
  "audioVoices",
  "audioMs",
  "readbackWaitMs"
];
var round = (n) => Math.round(n * 1e4) / 1e4;
function distribution(data) {
  const n = data.length;
  if (!n) return null;
  data.sort();
  const p = (percent) => round(data[Math.ceil(n * percent) - 1]);
  return {
    samples: n,
    mean: round(data.reduce((a, b) => a + b, 0) / n),
    p50: p(0.5),
    p95: p(0.95),
    p99: p(0.99),
    p999: p(0.999),
    max: p(1)
  };
}
var Column = class {
  chunks = [];
  set(i, n) {
    const block = i >> 11;
    if (!this.chunks[block]) this.chunks[block] = new Float64Array(2048).fill(NaN);
    this.chunks[block][i & 2047] = n ?? NaN;
  }
  get(i) {
    return this.chunks[i >> 11]?.[i & 2047] ?? NaN;
  }
  values(start, end) {
    const out = new Float64Array(end - start);
    let n = 0;
    for (let i = start; i < end; i++) {
      const v = this.get(i);
      if (Number.isFinite(v)) out[n++] = v;
    }
    return out.subarray(0, n);
  }
};
var FrameTrace = class {
  data = Object.fromEntries(columns.map((k) => [k, new Column()]));
  gpuPasses = /* @__PURE__ */ new Map();
  count = 0;
  record(host, submission, gpu) {
    if (!Number.isFinite(host.frameMs) || host.frameMs <= 0) throw new RangeError("Invalid measured frame interval");
    const index = this.count++;
    const s = submission.stream;
    const values = {
      ...host,
      readbackWaitMs: host.readbackWaitMs ?? null,
      visibilityMs: s.visibilityMs,
      preparationMs: submission.prepMs,
      gpuMs: gpu.gpuMs,
      draws: submission.draws,
      nonEmptyDraws: gpu.nonEmptyDraws,
      switches: submission.switches,
      passes: submission.passes,
      computePasses: submission.computePasses,
      candidates: s.candidates,
      visible: gpu.visible,
      culled: s.candidates - gpu.visible,
      triangles: gpu.triangles,
      earlyDepthTriangles: gpu.earlyDepthTriangles,
      shadowTriangles: gpu.shadowTriangles,
      lod: gpu.lod,
      pending: s.pending,
      decodeMs: s.decodeMs,
      workerDecodeMs: s.workerDecodeMs,
      uploadMs: s.uploadMs,
      uploadBytes: s.bytes,
      pagesIn: s.sent,
      evictions: s.evicted,
      residentPages: s.resident,
      missingInstances: s.missed
    };
    for (const k of columns) this.data[k].set(index, values[k]);
    if (gpu.passes)
      for (const [label, n] of Object.entries(gpu.passes)) {
        let column = this.gpuPasses.get(label);
        if (!column) this.gpuPasses.set(label, column = new Column());
        column.set(index, n);
      }
  }
  summarize(start = 0, end = this.count) {
    if (start < 0 || end > this.count || start >= end) throw new RangeError("Empty capture interval");
    const metrics = {};
    let elapsed = 0, over = 0;
    for (const key of columns) {
      const values = this.data[key].values(start, end);
      if (key === "frameMs")
        for (const ms of values) {
          elapsed += ms;
          if (ms > 50) over++;
        }
      metrics[key] = distribution(values);
    }
    const passes = {};
    for (const [label, values] of this.gpuPasses) {
      const stats = distribution(values.values(start, end));
      if (stats) passes[label] = stats;
    }
    return {
      frames: end - start,
      elapsedMs: round(elapsed),
      fps: round((end - start) * 1e3 / elapsed),
      over50ms: over,
      metrics,
      gpuPassMs: Object.keys(passes).length ? passes : null
    };
  }
  export() {
    const all = [...columns.map((k) => this.data[k]), ...this.gpuPasses.values()];
    return {
      columns: [...columns, ...Array.from(this.gpuPasses.keys(), (id) => "gpu." + id + "Ms")],
      frames: Array.from(
        { length: this.count },
        (_, i) => all.map((c) => {
          const v = c.get(i);
          return Number.isFinite(v) ? round(v) : null;
        })
      )
    };
  }
};
export {
  FrameTrace,
  GeometryBank,
  LightGrid,
  PAGE,
  Residency,
  SEGMENTS,
  STRIDE,
  SceneRenderer,
  SceneWriter,
  Shape,
  Surface,
  bakeGrounding,
  distribution,
  gather,
  linear,
  openDevice,
  orientation,
  topologies
};
