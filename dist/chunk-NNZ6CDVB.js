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

export {
  EntityBus
};
