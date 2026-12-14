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

// src/scene/NonEuclidean.ts
import * as THREE from "three/webgpu";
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
var Escalator = class {
  id;
  group;
  steps;
  start;
  end;
  width;
  speed;
  running = true;
  dir = new THREE.Vector3();
  right = new THREE.Vector3();
  horizDir = new THREE.Vector3();
  length;
  horizLen;
  stepCount;
  phase = 0;
  dummy = new THREE.Object3D();
  constructor(spec) {
    this.id = spec.id;
    this.start = new THREE.Vector3(...spec.start);
    this.end = new THREE.Vector3(...spec.end);
    this.width = spec.width ?? 1.35;
    this.speed = spec.speed ?? 0.72;
    this.stepCount = Math.max(8, spec.stepCount ?? 26);
    this.dir.subVectors(this.end, this.start);
    this.length = Math.max(0.01, this.dir.length());
    this.dir.divideScalar(this.length);
    this.horizDir.set(this.end.x - this.start.x, 0, this.end.z - this.start.z);
    this.horizLen = Math.max(0.01, this.horizDir.length());
    this.horizDir.divideScalar(this.horizLen);
    this.right.set(-this.horizDir.z, 0, this.horizDir.x);
    this.group = new THREE.Group();
    this.group.name = `escalator:${spec.id}`;
    const stepMat = spec.stepMaterial ?? new THREE.MeshStandardNodeMaterial({ color: 6054246, roughness: 0.42, metalness: 0.72 });
    const frameMat = spec.frameMaterial ?? new THREE.MeshStandardNodeMaterial({ color: 3751234, roughness: 0.35, metalness: 0.78 });
    const glassMat = spec.glassMaterial ?? new THREE.MeshStandardNodeMaterial({
      color: 11195100,
      roughness: 0.1,
      metalness: 0.08,
      transparent: true,
      opacity: 0.32
    });
    const treadDepth = Math.max(0.32, this.horizLen / this.stepCount * 1.05);
    const treadHeight = Math.max(0.16, Math.abs(this.end.y - this.start.y) / this.stepCount);
    const stepGeo = new THREE.BoxGeometry(this.width - 0.14, treadHeight, treadDepth);
    this.steps = new THREE.InstancedMesh(stepGeo, stepMat, this.stepCount);
    this.steps.castShadow = false;
    this.steps.receiveShadow = true;
    this.group.add(this.steps);
    const mid = new THREE.Vector3().addVectors(this.start, this.end).multiplyScalar(0.5);
    const yaw = Math.atan2(this.horizDir.x, this.horizDir.z);
    const slope = Math.atan2(this.end.y - this.start.y, this.horizLen);
    const sideContainer = new THREE.Group();
    sideContainer.position.copy(mid);
    sideContainer.rotation.order = "YXZ";
    sideContainer.rotation.y = yaw;
    sideContainer.rotation.x = -slope;
    this.group.add(sideContainer);
    const railMat = new THREE.MeshStandardNodeMaterial({ color: 1579549, roughness: 0.32, metalness: 0.05 });
    const halfW = this.width * 0.5;
    for (const sign of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.58, this.length + 0.6), frameMat);
      skirt.position.set(sign * (halfW + 0.02), -0.05, 0);
      sideContainer.add(skirt);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.88, this.length + 0.4), glassMat);
      glass.position.set(sign * (halfW + 0.02), 0.62, 0);
      sideContainer.add(glass);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.06, this.length + 0.5), railMat);
      rail.position.set(sign * (halfW + 0.02), 1.08, 0);
      sideContainer.add(rail);
    }
    const belly = new THREE.Mesh(new THREE.BoxGeometry(this.width + 0.18, 0.24, this.length + 0.4), frameMat);
    belly.position.set(0, -0.34, 0);
    sideContainer.add(belly);
    this.syncSteps();
  }
  /** Advance animated steps and transport `playerPos` if standing on the escalator. Returns true if riding. */
  update(dt, playerPos) {
    const stepDt = Math.max(0, dt);
    if (this.running) {
      this.phase = ((this.phase + this.speed / this.length * stepDt) % 1 + 1) % 1;
      this.syncSteps();
    }
    if (!playerPos) return false;
    const t = this.projectParam(playerPos.x, playerPos.z, playerPos.y);
    if (t === null) return false;
    const floorY = THREE.MathUtils.lerp(this.start.y, this.end.y, t);
    if (this.running) {
      const ds = this.speed * stepDt;
      playerPos.x += this.dir.x * ds;
      playerPos.z += this.dir.z * ds;
      const t2 = THREE.MathUtils.clamp(t + ds / this.length, 0, 1);
      playerPos.y = THREE.MathUtils.lerp(this.start.y, this.end.y, t2);
    } else {
      playerPos.y = floorY;
    }
    return true;
  }
  /** Height query compatible with `FirstPersonController` (`heightAt(x, z, curY)`). */
  heightAt(x, z, currentY) {
    const t = this.projectParam(x, z, currentY);
    if (t === null) return null;
    return THREE.MathUtils.lerp(this.start.y, this.end.y, t);
  }
  projectParam(x, z, y) {
    const dx = x - this.start.x;
    const dz = z - this.start.z;
    const along = dx * this.horizDir.x + dz * this.horizDir.z;
    if (along < -0.15 || along > this.horizLen + 0.15) return null;
    const lateral = Math.abs(dx * this.right.x + dz * this.right.z);
    if (lateral > this.width * 0.52) return null;
    const t = THREE.MathUtils.clamp(along / this.horizLen, 0, 1);
    const surfY = THREE.MathUtils.lerp(this.start.y, this.end.y, t);
    if (Math.abs(y - surfY) > 1.35) return null;
    return t;
  }
  syncSteps() {
    const yaw = Math.atan2(this.horizDir.x, this.horizDir.z);
    for (let i = 0; i < this.stepCount; i++) {
      const t = (i / this.stepCount + this.phase) % 1;
      this.dummy.position.lerpVectors(this.start, this.end, t);
      this.dummy.position.y -= 0.08;
      this.dummy.rotation.set(0, yaw, 0);
      this.dummy.updateMatrix();
      this.steps.setMatrixAt(i, this.dummy.matrix);
    }
    this.steps.instanceMatrix.needsUpdate = true;
  }
};
var ObservationWatcher = class {
  entries = /* @__PURE__ */ new Map();
  fwd = new THREE.Vector3();
  to = new THREE.Vector3();
  register(spec) {
    const state = {
      id: spec.id,
      watched: false,
      everWatched: false,
      unwatchedSeconds: 0,
      shiftCount: 0
    };
    this.entries.set(spec.id, { spec, state, armed: false });
    return state;
  }
  unregister(id) {
    this.entries.delete(id);
  }
  getState(id) {
    return this.entries.get(id)?.state;
  }
  update(dt, camera, world) {
    const step = Math.max(0, dt);
    camera.getWorldDirection(this.fwd);
    const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
    const horizHalf = Math.atan(Math.tan(halfFovRad) * camera.aspect);
    const cosLimit = Math.cos(Math.max(halfFovRad, horizHalf) + 0.14);
    for (const entry of this.entries.values()) {
      const { spec, state } = entry;
      const eyeY = spec.eyeOffset ?? 1.35;
      this.to.set(
        spec.position.x - camera.position.x,
        spec.position.y + eyeY - camera.position.y,
        spec.position.z - camera.position.z
      );
      const dist = this.to.length();
      const maxD = spec.maxDistance ?? 32;
      const minD = spec.minDistance ?? 2.4;
      let visible = false;
      if (dist > 0.01 && dist <= maxD) {
        const inv = 1 / dist;
        const dotFwd = (this.to.x * this.fwd.x + this.to.y * this.fwd.y + this.to.z * this.fwd.z) * inv;
        const angPad = Math.min(0.35, (spec.radius ?? 0.55) * inv);
        if (dotFwd >= cosLimit - angPad) {
          visible = world ? world.lineOfSight(
            camera.position,
            { x: spec.position.x, y: spec.position.y + eyeY, z: spec.position.z }
          ) : true;
        }
      }
      state.watched = visible;
      if (visible) {
        state.everWatched = true;
        state.unwatchedSeconds = 0;
        entry.armed = true;
      } else {
        state.unwatchedSeconds += step;
        if (entry.armed && dist >= minD && dist <= maxD && state.unwatchedSeconds >= (spec.unwatchedDelay ?? 0.45)) {
          entry.armed = false;
          state.shiftCount++;
          spec.onUnwatched?.(spec.id, state);
        }
      }
    }
  }
};

export {
  EntityBus,
  SeamlessLoopSystem,
  Escalator,
  ObservationWatcher
};
