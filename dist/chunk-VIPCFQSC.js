import {
  MASK_ALL,
  MASK_PHYSICS,
  MASK_SIGHT,
  MASK_SOLID
} from "./chunk-C56VBN6T.js";

// src/scene/EntityBus.ts
var EMPTY = [];
var EntityBus = class {
  entities = /* @__PURE__ */ new Map();
  /** Deterministic bus clock (seconds), advanced by `update(dt)`. */
  time = 0;
  onMissing;
  trace;
  bySource = /* @__PURE__ */ new Map();
  connections = [];
  listeners = /* @__PURE__ */ new Map();
  pending = [];
  maxDepth;
  depth = 0;
  seq = 0;
  connSeq = 0;
  constructor(o = {}) {
    this.maxDepth = o.maxDepth ?? 64;
    this.onMissing = o.onMissing;
    this.trace = o.trace;
  }
  // ---------------------------------------------------------------------------------------------- entities
  register(def) {
    let e = this.entities.get(def.id);
    if (!e) {
      e = { id: def.id, tags: /* @__PURE__ */ new Set(), actions: /* @__PURE__ */ new Map(), enabled: true };
      this.entities.set(def.id, e);
    }
    if (def.tags) for (const t of def.tags) e.tags.add(t);
    if (def.actions) for (const k of Object.keys(def.actions)) e.actions.set(k, def.actions[k]);
    return e;
  }
  unregister(id) {
    this.entities.delete(id);
  }
  has(id) {
    return this.entities.has(id);
  }
  get(id) {
    return this.entities.get(id);
  }
  addAction(id, name, fn) {
    this.register({ id }).actions.set(name, fn);
  }
  addTag(id, tag) {
    this.register({ id }).tags.add(tag);
  }
  /** Disabled entities ignore inputs (except `Enable`). */
  setEnabled(id, on) {
    const e = this.entities.get(id);
    if (e) e.enabled = on;
  }
  /** Resolve a target selector to entity ids (allocates; not for per-frame use). */
  resolve(target, self = "", caller) {
    const out = [];
    this.forEachTarget(target, self, caller, (e) => out.push(e.id));
    return out;
  }
  // ---------------------------------------------------------------------------------------------- wiring
  connect(source, output, target, action, o = {}) {
    const c = {
      id: ++this.connSeq,
      source,
      output,
      target,
      action,
      delay: Math.max(0, o.delay ?? 0),
      once: !!o.once,
      arg: o.arg,
      spent: false,
      fireCount: 0
    };
    let list = this.bySource.get(source);
    if (!list) {
      list = [];
      this.bySource.set(source, list);
    }
    list.push(c);
    this.connections.push(c);
    return c;
  }
  disconnect(c) {
    const id = typeof c === "number" ? c : c.id;
    const i = this.connections.findIndex((x) => x.id === id);
    if (i < 0) return;
    const conn = this.connections[i];
    this.connections.splice(i, 1);
    const list = this.bySource.get(conn.source);
    if (list) {
      const j = list.indexOf(conn);
      if (j >= 0) list.splice(j, 1);
    }
  }
  /** Remove every connection (optionally only those from one source). */
  disconnectAll(source) {
    if (source === void 0) {
      this.connections.length = 0;
      this.bySource.clear();
      return;
    }
    const list = this.bySource.get(source);
    if (!list) return;
    for (const c of list) {
      const i = this.connections.indexOf(c);
      if (i >= 0) this.connections.splice(i, 1);
    }
    this.bySource.delete(source);
  }
  getConnections(source) {
    return source === void 0 ? this.connections : this.bySource.get(source) ?? EMPTY;
  }
  /** Code-side listener on an entity output. `source` may be `*` for every source. Returns an unsubscribe. */
  on(source, output, fn) {
    const k = `${source}\0${output}`;
    let set = this.listeners.get(k);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.listeners.set(k, set);
    }
    set.add(fn);
    return () => set.delete(fn);
  }
  // ---------------------------------------------------------------------------------------------- firing
  /**
   * Fire an output. Immediate connections run synchronously; delayed ones are queued on the bus clock.
   * `caller` is the activator (e.g. `'player'`), addressable as `!caller`.
   */
  fire(source, output, arg, caller) {
    const src = this.entities.get(source);
    if (src && !src.enabled) return 0;
    this.emitListeners(source, output, arg);
    const list = this.bySource.get(source);
    if (!list || list.length === 0) return 0;
    let n = 0;
    const len = list.length;
    for (let i = 0; i < len && i < list.length; i++) {
      const c = list[i];
      if (c.output !== output || c.spent) continue;
      if (c.once) c.spent = true;
      c.fireCount++;
      n++;
      const a = c.arg !== void 0 ? c.arg : arg;
      if (c.delay > 0) this.schedule(c.delay, c.target, c.action, a, source, caller);
      else this.deliver(c.target, c.action, a, source, caller);
    }
    return n;
  }
  /** Direct input (`ent_fire target action arg`), optionally delayed. */
  input(target, action, arg, sender = "", delay = 0) {
    if (delay > 0) this.schedule(delay, target, action, arg, sender, void 0);
    else this.deliver(target, action, arg, sender, void 0);
  }
  /** Cancel queued inputs addressed to a target selector (Hammer `CancelPending`). */
  cancelPending(target) {
    let n = 0;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (target === void 0 || this.pending[i].target === target) {
        this.pending.splice(i, 1);
        n++;
      }
    }
    return n;
  }
  get pendingCount() {
    return this.pending.length;
  }
  /** Advance the bus clock and deliver due delayed inputs in (time, insertion) order. */
  update(dt) {
    if (dt > 0) this.time += dt;
    const q = this.pending;
    let guard = 4096;
    while (q.length > 0 && q[0].time <= this.time + 1e-9 && guard-- > 0) {
      const p = q.shift();
      this.deliver(p.target, p.action, p.arg, p.sender, p.caller);
    }
  }
  /** Clear the queue and re-arm spent `once` connections. Entities and wiring are kept. */
  reset() {
    this.pending.length = 0;
    this.time = 0;
    for (const c of this.connections) {
      c.spent = false;
      c.fireCount = 0;
    }
    for (const e of this.entities.values()) e.enabled = true;
  }
  serialize() {
    const disabled = [];
    for (const e of this.entities.values()) if (!e.enabled) disabled.push(e.id);
    return {
      v: 1,
      time: this.time,
      spent: this.connections.filter((c) => c.spent).map((c) => c.id),
      pending: this.pending.map((p) => ({ ...p })),
      disabled
    };
  }
  /** Restore runtime state. Wiring must be re-created in the same order first (ids are sequential). */
  deserialize(s) {
    if (!s || s.v !== 1) return;
    this.time = s.time;
    const spent = new Set(s.spent);
    for (const c of this.connections) c.spent = spent.has(c.id);
    this.pending.length = 0;
    for (const p of s.pending) this.pending.push({ ...p });
    this.pending.sort(byTimeSeq);
    this.seq = this.pending.reduce((m, p) => Math.max(m, p.seq), this.seq);
    const disabled = new Set(s.disabled);
    for (const e of this.entities.values()) e.enabled = !disabled.has(e.id);
  }
  // ---------------------------------------------------------------------------------------------- internals
  schedule(delay, target, action, arg, sender, caller) {
    const p = { time: this.time + delay, seq: ++this.seq, target, action, arg, sender, caller };
    const q = this.pending;
    let lo = 0;
    let hi = q.length;
    while (lo < hi) {
      const mid = lo + hi >>> 1;
      if (byTimeSeq(q[mid], p) <= 0) lo = mid + 1;
      else hi = mid;
    }
    q.splice(lo, 0, p);
  }
  deliver(target, action, arg, sender, caller) {
    if (this.depth >= this.maxDepth) return;
    this.depth++;
    try {
      let hits = 0;
      this.forEachTarget(target, sender, caller, (e) => {
        if (this.invoke(e, action, arg, sender)) hits++;
      });
      if (hits === 0) this.onMissing?.(target, action, sender);
    } finally {
      this.depth--;
    }
  }
  invoke(e, action, arg, sender) {
    if (!e.enabled && action !== "Enable") return true;
    this.trace?.(sender, e.id, action, arg);
    const fn = e.actions.get(action);
    if (fn) {
      fn(arg, sender);
      return true;
    }
    switch (action) {
      case "Enable":
        e.enabled = true;
        return true;
      case "Disable":
        e.enabled = false;
        return true;
      case "FireUser1":
      case "FireUser2":
      case "FireUser3":
      case "FireUser4":
        this.fire(e.id, `OnUser${action.charAt(8)}`, arg, sender);
        return true;
      case "Trigger":
        this.fire(e.id, "OnTrigger", arg, sender);
        return true;
      default:
        return false;
    }
  }
  forEachTarget(target, self, caller, fn) {
    if (target === "!self") {
      const e2 = this.entities.get(self);
      if (e2) fn(e2);
      return;
    }
    if (target === "!caller") {
      const e2 = caller !== void 0 ? this.entities.get(caller) : void 0;
      if (e2) fn(e2);
      return;
    }
    const c0 = target.charCodeAt(0);
    if (c0 === 64) {
      const tag = target.slice(1);
      for (const e2 of this.entities.values()) if (e2.tags.has(tag)) fn(e2);
      return;
    }
    if (target === "*") {
      for (const e2 of this.entities.values()) fn(e2);
      return;
    }
    if (target.length > 1 && target.charCodeAt(target.length - 1) === 42) {
      const prefix = target.slice(0, -1);
      for (const e2 of this.entities.values()) if (e2.id.startsWith(prefix)) fn(e2);
      return;
    }
    const e = this.entities.get(target);
    if (e) fn(e);
  }
  emitListeners(source, output, arg) {
    if (this.listeners.size === 0) return;
    const a = this.listeners.get(`${source}\0${output}`);
    if (a) for (const fn of a) fn(arg, source);
    const b = this.listeners.get(`*\0${output}`);
    if (b) for (const fn of b) fn(arg, source);
  }
};
function byTimeSeq(a, b) {
  return a.time - b.time || a.seq - b.seq;
}

// src/scene/SceneBuilder.ts
import * as THREE from "three/webgpu";
var BRUSH_MASK = MASK_SOLID | MASK_SIGHT | MASK_PHYSICS;
var _down = { x: 0, y: -1, z: 0 };
var _hit = { t: 0, colliderId: -1, x: 0, y: 0, z: 0 };
var _v = new THREE.Vector3();
function applyWorldUVs(geo, scale = 1, offset = { x: 0, y: 0, z: 0 }, yaw = 0) {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  if (!nor) geo.computeVertexNormals();
  const n = geo.getAttribute("normal");
  const count = pos.count;
  const uv = new Float32Array(count * 2);
  const inv = 1 / scale;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (let i = 0; i < count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const lz = pos.getZ(i);
    const wx = lx * c + lz * s + offset.x;
    const wy = ly + offset.y;
    const wz = -lx * s + lz * c + offset.z;
    const nx = Math.abs(n.getX(i));
    const ny = Math.abs(n.getY(i));
    const nz = Math.abs(n.getZ(i));
    let u;
    let v;
    if (ny >= nx && ny >= nz) {
      u = wx;
      v = -wz;
    } else if (nx >= nz) {
      u = yaw === 0 ? wz : lz + offset.x * s + offset.z * c;
      v = wy;
    } else {
      u = yaw === 0 ? wx : lx + offset.x * c - offset.z * s;
      v = wy;
    }
    uv[i * 2] = u * inv;
    uv[i * 2 + 1] = v * inv;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geo;
}
function createBrushGeometry(w, h, d, scale = 1, offset, yaw = 0) {
  return applyWorldUVs(new THREE.BoxGeometry(w, h, d), scale, offset, yaw);
}
var SceneBuilder = class {
  root;
  world;
  bus;
  brushes = [];
  rooms = /* @__PURE__ */ new Map();
  zones = /* @__PURE__ */ new Map();
  triggers = /* @__PURE__ */ new Map();
  lookTriggers = /* @__PURE__ */ new Map();
  blend;
  currentZone = null;
  onZoneChange;
  materials;
  uvScale;
  defaultSurface;
  defaultMaterial;
  playerHeight;
  blendRate;
  shadows;
  fallback;
  surfaceByCollider = /* @__PURE__ */ new Map();
  ownedGeometries = [];
  zoneList = [];
  triggerList = [];
  lookList = [];
  autoId = 0;
  constructor(o) {
    this.root = o.scene;
    this.world = o.world ?? null;
    this.bus = o.bus ?? null;
    this.materials = o.materials ?? null;
    this.uvScale = o.uvScale ?? 1;
    this.defaultSurface = o.defaultSurface ?? "concrete";
    this.defaultMaterial = o.defaultMaterial ?? new THREE.MeshStandardNodeMaterial({ color: 8421504, roughness: 0.9 });
    this.playerHeight = o.playerHeight ?? 1.6;
    this.blendRate = o.blendRate ?? 2.5;
    this.shadows = o.shadows ?? false;
    this.onZoneChange = o.onZoneChange;
    const zd = o.zoneDefaults ?? {};
    this.fallback = {
      ambientColor: new THREE.Color(zd.ambientColor ?? 4212304),
      ambientIntensity: zd.ambientIntensity ?? 0.35,
      fogColor: new THREE.Color(zd.fogColor ?? 724240),
      fogDensity: zd.fogDensity ?? 0.02,
      reverbSend: zd.reverbSend ?? 0.2
    };
    this.blend = {
      ambientColor: this.fallback.ambientColor.clone(),
      ambientIntensity: this.fallback.ambientIntensity,
      fogColor: this.fallback.fogColor.clone(),
      fogDensity: this.fallback.fogDensity,
      reverbSend: this.fallback.reverbSend
    };
  }
  // ---------------------------------------------------------------------------------------------- brushes
  resolveMaterial(m) {
    if (!m) return this.defaultMaterial;
    if (typeof m !== "string") return m;
    if (!this.materials) throw new Error(`wfe: SceneBuilder has no material source for '${m}'`);
    return this.materials.get(m);
  }
  addBox(spec) {
    const id = spec.id ?? `brush_${++this.autoId}`;
    const yaw = spec.yaw ?? 0;
    const mat = this.resolveMaterial(spec.material);
    const surface = spec.surface ?? mat.userData?.surface ?? this.defaultSurface;
    const geo = createBrushGeometry(spec.w, spec.h, spec.d, spec.uvScale ?? this.uvScale, spec, yaw);
    this.ownedGeometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = id;
    mesh.position.set(spec.x, spec.y, spec.z);
    mesh.rotation.y = yaw;
    mesh.castShadow = spec.castShadow ?? this.shadows;
    mesh.receiveShadow = spec.receiveShadow ?? this.shadows;
    mesh.userData.surface = surface;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    const parent = spec.parent ?? (spec.zone ? this.zoneGroup(spec.zone) : this.root);
    parent.add(mesh);
    let colliderId = -1;
    if (this.world && spec.collide !== false) {
      colliderId = this.world.addBox({
        x: spec.x,
        y: spec.y,
        z: spec.z,
        w: spec.w,
        h: spec.h,
        d: spec.d,
        yaw,
        mask: spec.mask ?? BRUSH_MASK,
        tag: surface
      });
      this.surfaceByCollider.set(colliderId, surface);
    }
    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    const ex = (c * spec.w + s * spec.d) * 0.5;
    const ez = (s * spec.w + c * spec.d) * 0.5;
    const b = {
      id,
      mesh,
      colliderId,
      surface,
      zone: spec.zone ?? null,
      min: new THREE.Vector3(spec.x - ex, spec.y - spec.h * 0.5, spec.z - ez),
      max: new THREE.Vector3(spec.x + ex, spec.y + spec.h * 0.5, spec.z + ez)
    };
    this.brushes.push(b);
    return b;
  }
  /** Build floor, ceiling and four walls (with doorway cut-outs) around an interior volume. */
  addRoom(spec) {
    const t = spec.wall ?? 0.2;
    const y0 = spec.y ?? 0;
    const { x, z, w, d, h } = spec;
    let zoneId;
    if (spec.zone === true || typeof spec.zone === "object" && spec.zone) {
      const extra = spec.zone === true ? {} : spec.zone;
      this.addZone({
        ...extra,
        id: spec.id,
        min: [x - w / 2, y0, z - d / 2],
        max: [x + w / 2, y0 + h, z + d / 2]
      });
      zoneId = spec.id;
    } else if (typeof spec.zone === "string") {
      zoneId = spec.zone;
    }
    const group = new THREE.Group();
    group.name = `room:${spec.id}`;
    (zoneId ? this.zoneGroup(zoneId) : this.root).add(group);
    const uvScale = spec.uvScale ?? this.uvScale;
    const brushes = [];
    const add = (sub, bx, by, bz, bw, bh, bd, mat, surface) => {
      if (bw <= 1e-4 || bh <= 1e-4 || bd <= 1e-4) return;
      brushes.push(
        this.addBox({
          id: `${spec.id}:${sub}`,
          x: bx,
          y: by,
          z: bz,
          w: bw,
          h: bh,
          d: bd,
          material: mat,
          surface,
          zone: zoneId,
          parent: group,
          uvScale
        })
      );
    };
    if (spec.floor !== false) add("floor", x, y0 - t / 2, z, w + 2 * t, t, d + 2 * t, spec.floorMaterial ?? spec.wallMaterial, spec.floorSurface);
    if (spec.ceiling !== false)
      add("ceiling", x, y0 + h + t / 2, z, w + 2 * t, t, d + 2 * t, spec.ceilingMaterial ?? spec.wallMaterial, spec.ceilingSurface);
    const openings = [];
    const sides = ["north", "south", "east", "west"];
    for (const side of sides) {
      if (spec.walls && spec.walls[side] === false) continue;
      const alongX = side === "north" || side === "south";
      const len = alongX ? w + 2 * t : d;
      const cx = alongX ? x : side === "east" ? x + w / 2 + t / 2 : x - w / 2 - t / 2;
      const cz = alongX ? side === "north" ? z - d / 2 - t / 2 : z + d / 2 + t / 2 : z;
      const doors = (spec.doors ?? []).filter((o) => o.wall === side).map((o) => ({
        c: o.offset ?? 0,
        hw: (o.width ?? 1.2) / 2,
        top: Math.min(h, (o.sill ?? 0) + (o.height ?? 2.2)),
        sill: o.sill ?? 0
      }));
      doors.sort((a, b) => a.c - b.c);
      let cursor = -len / 2;
      let seg = 0;
      const piece = (a, b, ya, yb) => {
        const mid = (a + b) / 2;
        const px = alongX ? cx + mid : cx;
        const pz = alongX ? cz : cz + mid;
        add(
          `${side}_${seg++}`,
          px,
          y0 + (ya + yb) / 2,
          pz,
          alongX ? b - a : t,
          yb - ya,
          alongX ? t : b - a,
          spec.wallMaterial,
          spec.wallSurface
        );
      };
      for (const o of doors) {
        const a = Math.max(-len / 2, o.c - o.hw);
        const b = Math.min(len / 2, o.c + o.hw);
        if (a > cursor) piece(cursor, a, 0, h);
        if (o.top < h) piece(a, b, o.top, h);
        if (o.sill > 0) piece(a, b, 0, o.sill);
        openings.push({
          wall: side,
          x: alongX ? cx + o.c : cx,
          y: y0 + o.sill,
          z: alongX ? cz : cz + o.c,
          width: b - a,
          height: o.top - o.sill
        });
        cursor = Math.max(cursor, b);
      }
      if (cursor < len / 2) piece(cursor, len / 2, 0, h);
    }
    const room = {
      id: spec.id,
      group,
      brushes,
      min: new THREE.Vector3(x - w / 2, y0, z - d / 2),
      max: new THREE.Vector3(x + w / 2, y0 + h, z + d / 2),
      openings
    };
    this.rooms.set(spec.id, room);
    return room;
  }
  // ---------------------------------------------------------------------------------------------- zones
  addZone(spec) {
    const existing = this.zones.get(spec.id);
    const group = existing?.group ?? new THREE.Group();
    group.name = `zone:${spec.id}`;
    if (!group.parent) this.root.add(group);
    const f = this.fallback;
    const min = new THREE.Vector3(Math.min(spec.min[0], spec.max[0]), Math.min(spec.min[1], spec.max[1]), Math.min(spec.min[2], spec.max[2]));
    const max = new THREE.Vector3(Math.max(spec.min[0], spec.max[0]), Math.max(spec.min[1], spec.max[1]), Math.max(spec.min[2], spec.max[2]));
    const zone = {
      id: spec.id,
      min,
      max,
      group,
      ambientColor: new THREE.Color(spec.ambientColor ?? f.ambientColor),
      ambientIntensity: spec.ambientIntensity ?? f.ambientIntensity,
      fogColor: new THREE.Color(spec.fogColor ?? f.fogColor),
      fogDensity: spec.fogDensity ?? f.fogDensity,
      reverbSend: spec.reverbSend ?? f.reverbSend,
      visibleZones: spec.visibleZones ? new Set(spec.visibleZones) : null,
      priority: spec.priority ?? 0,
      volume: (max.x - min.x) * (max.y - min.y) * (max.z - min.z)
    };
    this.zones.set(spec.id, zone);
    const i = this.zoneList.findIndex((z) => z.id === spec.id);
    if (i >= 0) this.zoneList[i] = zone;
    else this.zoneList.push(zone);
    if (this.bus) {
      this.bus.register({
        id: spec.id,
        tags: ["zone"],
        actions: {
          Show: () => zone.group.visible = true,
          Hide: () => zone.group.visible = false
        }
      });
    }
    return zone;
  }
  /** Get (creating lazily) the group that holds a zone's geometry. */
  zoneGroup(id) {
    const z = this.zones.get(id);
    if (z) return z.group;
    const g = new THREE.Group();
    g.name = `zone:${id}`;
    this.root.add(g);
    const placeholder = {
      id,
      min: new THREE.Vector3(1, 1, 1),
      max: new THREE.Vector3(-1, -1, -1),
      group: g,
      ambientColor: this.fallback.ambientColor.clone(),
      ambientIntensity: this.fallback.ambientIntensity,
      fogColor: this.fallback.fogColor.clone(),
      fogDensity: this.fallback.fogDensity,
      reverbSend: this.fallback.reverbSend,
      visibleZones: null,
      priority: -1e9,
      volume: 0
    };
    this.zones.set(id, placeholder);
    return g;
  }
  /** Zone containing a point (highest priority, then smallest volume). */
  zoneAt(x, y, z) {
    let best = null;
    for (let i = 0; i < this.zoneList.length; i++) {
      const zn = this.zoneList[i];
      if (x < zn.min.x || x > zn.max.x || y < zn.min.y || y > zn.max.y || z < zn.min.z || z > zn.max.z) continue;
      if (!best || zn.priority > best.priority || zn.priority === best.priority && zn.volume < best.volume) best = zn;
    }
    return best;
  }
  /** Apply PVS-lite visibility for a zone (null = show everything). */
  applyVisibility(zone) {
    for (const zn of this.zones.values()) {
      zn.group.visible = !zone || !zone.visibleZones || zn.id === zone.id || zone.visibleZones.has(zn.id);
    }
  }
  // ---------------------------------------------------------------------------------------------- triggers
  addTrigger(spec) {
    const tr = {
      id: spec.id,
      min: new THREE.Vector3(Math.min(spec.min[0], spec.max[0]), Math.min(spec.min[1], spec.max[1]), Math.min(spec.min[2], spec.max[2])),
      max: new THREE.Vector3(Math.max(spec.min[0], spec.max[0]), Math.max(spec.min[1], spec.max[1]), Math.max(spec.min[2], spec.max[2])),
      mode: spec.mode ?? "once",
      wait: spec.wait ?? 0,
      enabled: spec.enabled ?? true,
      inside: false,
      cooldown: 0,
      fired: 0,
      onEnter: spec.onEnter,
      onExit: spec.onExit
    };
    this.triggers.set(tr.id, tr);
    this.triggerList.push(tr);
    this.bus?.register({
      id: tr.id,
      tags: spec.tags ?? ["trigger"],
      actions: {
        Enable: () => tr.enabled = true,
        Disable: () => {
          tr.enabled = false;
          tr.inside = false;
        },
        Toggle: () => tr.enabled = !tr.enabled
      }
    });
    return tr;
  }
  addLookTrigger(spec) {
    const t = spec.target;
    const target = Array.isArray(t) ? new THREE.Vector3(t[0], t[1], t[2]) : new THREE.Vector3(t.x, t.y, t.z);
    const lt = {
      id: spec.id,
      target,
      range: spec.range ?? 12,
      cosAngle: Math.cos((spec.angle ?? 10) * Math.PI / 180),
      dwell: spec.dwell ?? 0.5,
      once: spec.once ?? true,
      requireLOS: spec.requireLOS ?? true,
      enabled: spec.enabled ?? true,
      timer: 0,
      looking: false,
      fired: 0,
      onTrigger: spec.onTrigger
    };
    this.lookTriggers.set(lt.id, lt);
    this.lookList.push(lt);
    this.bus?.register({
      id: lt.id,
      tags: ["trigger_look"],
      actions: {
        Enable: () => lt.enabled = true,
        Disable: () => {
          lt.enabled = false;
          lt.timer = 0;
        }
      }
    });
    return lt;
  }
  // ---------------------------------------------------------------------------------------------- per-frame
  /**
   * Track the player: zone membership + visibility + atmosphere blending, volume triggers, look triggers.
   * `eye` is the camera position; `forward` (unit) enables `trigger_look`. Zero allocations.
   */
  update(dt, eye, forward) {
    const zn = this.zoneAt(eye.x, eye.y - 0.05, eye.z) ?? this.zoneAt(eye.x, eye.y - this.playerHeight + 0.05, eye.z);
    if (zn && zn !== this.currentZone) {
      const from = this.currentZone;
      this.currentZone = zn;
      this.applyVisibility(zn);
      if (this.bus) {
        if (from) this.bus.fire(from.id, "OnPlayerExit", void 0, "player");
        this.bus.fire(zn.id, "OnPlayerEnter", void 0, "player");
      }
      this.onZoneChange?.(zn, from);
    }
    const src = this.currentZone ?? this.fallback;
    const k = 1 - Math.exp(-this.blendRate * Math.max(0, dt));
    const b = this.blend;
    b.ambientColor.lerp(src.ambientColor, k);
    b.fogColor.lerp(src.fogColor, k);
    b.ambientIntensity += (src.ambientIntensity - b.ambientIntensity) * k;
    b.fogDensity += (src.fogDensity - b.fogDensity) * k;
    b.reverbSend += (src.reverbSend - b.reverbSend) * k;
    const feet = eye.y - this.playerHeight;
    for (let i = 0; i < this.triggerList.length; i++) {
      const t = this.triggerList[i];
      if (t.cooldown > 0) t.cooldown -= dt;
      if (!t.enabled) continue;
      const inside = eye.x >= t.min.x && eye.x <= t.max.x && eye.z >= t.min.z && eye.z <= t.max.z && eye.y >= t.min.y && feet <= t.max.y;
      if (inside && !t.inside) {
        if (t.cooldown > 0) continue;
        t.inside = true;
        t.fired++;
        t.onEnter?.();
        if (this.bus) {
          this.bus.fire(t.id, "OnEnter", void 0, "player");
          this.bus.fire(t.id, "OnTrigger", void 0, "player");
        }
        if (t.mode === "once") {
          t.enabled = false;
          t.inside = false;
        } else t.cooldown = t.wait;
      } else if (!inside && t.inside) {
        t.inside = false;
        t.onExit?.();
        this.bus?.fire(t.id, "OnExit", void 0, "player");
      }
    }
    if (forward) this.updateLook(dt, eye, forward);
  }
  updateLook(dt, eye, f) {
    for (let i = 0; i < this.lookList.length; i++) {
      const lt = this.lookList[i];
      if (!lt.enabled) continue;
      const dx = lt.target.x - eye.x;
      const dy = lt.target.y - eye.y;
      const dz = lt.target.z - eye.z;
      const dist = Math.hypot(dx, dy, dz);
      let looking = dist <= lt.range && dist > 1e-4 && (dx * f.x + dy * f.y + dz * f.z) / dist >= lt.cosAngle;
      if (looking && lt.requireLOS && this.world) looking = this.world.lineOfSight(eye, lt.target, MASK_SIGHT, 0.1);
      if (looking) {
        if (!lt.looking) this.bus?.fire(lt.id, "OnStartLook", void 0, "player");
        lt.timer += dt;
        if (lt.timer >= lt.dwell) {
          lt.fired++;
          lt.timer = 0;
          lt.onTrigger?.();
          this.bus?.fire(lt.id, "OnTrigger", void 0, "player");
          if (lt.once) lt.enabled = false;
        }
      } else {
        if (lt.looking) this.bus?.fire(lt.id, "OnEndLook", void 0, "player");
        lt.timer = 0;
      }
      lt.looking = looking && lt.enabled;
    }
  }
  // ---------------------------------------------------------------------------------------------- queries
  /** Acoustic surface tag under a point (first brush within 2.5 m below), e.g. for footsteps & impacts. */
  querySurface(x, y, z, maxDrop = 2.5) {
    _v.set(x, y + 0.05, z);
    if (this.world && this.world.raycast(_v, _down, maxDrop, MASK_ALL, _hit)) {
      const s = this.surfaceByCollider.get(_hit.colliderId) ?? this.world.colliders[_hit.colliderId]?.tag;
      if (s) return s;
    }
    let best = -Infinity;
    let surface = this.defaultSurface;
    for (let i = 0; i < this.brushes.length; i++) {
      const b = this.brushes[i];
      if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z) continue;
      if (b.min.y > y + 0.05 || b.max.y < y - maxDrop) continue;
      const top = Math.min(b.max.y, y + 0.05);
      if (top > best) {
        best = top;
        surface = b.surface;
      }
    }
    return surface;
  }
  dispose() {
    for (const g of this.ownedGeometries) g.dispose();
    this.ownedGeometries.length = 0;
    for (const b of this.brushes) b.mesh.removeFromParent();
    for (const z of this.zones.values()) z.group.removeFromParent();
    this.brushes.length = 0;
  }
};

// src/scene/NonEuclidean.ts
var SeamlessLoopSystem = class {
  zones = [];
  add(spec) {
    this.zones.push({ spec, count: 0, cooldownLeft: 0, enabled: true });
    return this;
  }
  setEnabled(id, enabled) {
    const z = this.zones.find((item) => item.spec.id === id);
    if (z) z.enabled = enabled;
  }
  getCount(id) {
    return this.zones.find((item) => item.spec.id === id)?.count ?? 0;
  }
  reset(id) {
    for (const z of this.zones) {
      if (!id || z.spec.id === id) {
        z.count = 0;
        z.cooldownLeft = 0;
      }
    }
  }
  /**
   * Evaluate seams against `playerPos` (mutated in-place on shift) and optional movement `velocity`.
   * Returns the triggered zone id, or `null` if no shift occurred.
   */
  update(dt, playerPos, velocity) {
    const step = Math.max(0, dt);
    for (const z of this.zones) {
      if (z.cooldownLeft > 0) z.cooldownLeft = Math.max(0, z.cooldownLeft - step);
      if (!z.enabled || z.cooldownLeft > 0) continue;
      const s = z.spec;
      if (s.maxLoops && z.count >= s.maxLoops) continue;
      if (playerPos.x >= s.min[0] && playerPos.x <= s.max[0] && playerPos.y >= s.min[1] && playerPos.y <= s.max[1] && playerPos.z >= s.min[2] && playerPos.z <= s.max[2]) {
        if (s.direction && velocity) {
          const d = velocity.x * s.direction[0] + velocity.y * s.direction[1] + velocity.z * s.direction[2];
          if (d <= 0.01) continue;
        }
        playerPos.x += s.offset[0];
        playerPos.y += s.offset[1];
        playerPos.z += s.offset[2];
        z.count++;
        z.cooldownLeft = s.cooldown ?? 0.35;
        s.onLoop?.(z.count, playerPos);
        return s.id;
      }
    }
    return null;
  }
};

export {
  EntityBus,
  applyWorldUVs,
  createBrushGeometry,
  SceneBuilder,
  SeamlessLoopSystem
};
