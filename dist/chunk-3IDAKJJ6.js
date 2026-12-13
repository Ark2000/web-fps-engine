import {
  MASK_SIGHT,
  MASK_SOLID
} from "./chunk-VHBLUOCY.js";

// src/items/Inventory.ts
var Inventory = class {
  defs = /* @__PURE__ */ new Map();
  capacity;
  counts = /* @__PURE__ */ new Map();
  docs = /* @__PURE__ */ new Map();
  listeners = /* @__PURE__ */ new Set();
  active = null;
  constructor(o = {}) {
    this.capacity = o.capacity ?? Infinity;
    if (o.items) this.define(o.items);
  }
  define(defs) {
    const list = Array.isArray(defs) ? defs : [defs];
    for (const d of list) this.defs.set(d.id, d);
    return this;
  }
  getDef(id) {
    return this.defs.get(id);
  }
  /** Effective max count for one item id. */
  maxOf(id) {
    const d = this.defs.get(id);
    if (!d) return 0;
    const stack = d.stackable ?? d.category === "consumable";
    return stack ? Math.max(1, d.maxStack ?? 99) : 1;
  }
  /** Add up to `count`; returns how many were actually added (stack limits / capacity). */
  add(id, count = 1) {
    if (!this.defs.has(id)) throw new Error(`wfe: unknown item '${id}' (define() it first)`);
    if (count <= 0) return 0;
    const cur = this.counts.get(id) ?? 0;
    if (cur === 0 && this.counts.size >= this.capacity) return 0;
    const added = Math.min(count, this.maxOf(id) - cur);
    if (added <= 0) return 0;
    this.counts.set(id, cur + added);
    this.emit({ type: "add", id, count: added, total: cur + added });
    return added;
  }
  /** Remove up to `count`; returns how many were removed. Unequips when the stack empties. */
  remove(id, count = 1) {
    const cur = this.counts.get(id) ?? 0;
    const n = Math.min(cur, Math.max(0, count));
    if (n === 0) return 0;
    const total = cur - n;
    if (total === 0) this.counts.delete(id);
    else this.counts.set(id, total);
    this.emit({ type: "remove", id, count: n, total });
    if (total === 0 && this.active === id) this.equip(null);
    return n;
  }
  has(id, count = 1) {
    return (this.counts.get(id) ?? 0) >= count;
  }
  count(id) {
    return this.counts.get(id) ?? 0;
  }
  /** Stacks in acquisition order (optionally one category). */
  list(category) {
    const out = [];
    for (const [id, count] of this.counts) {
      const def = this.defs.get(id);
      if (def && (!category || def.category === category)) out.push({ def, count });
    }
    return out;
  }
  get size() {
    return this.counts.size;
  }
  isEquippable(id) {
    const d = this.defs.get(id);
    return !!d && (d.equippable ?? d.category === "tool");
  }
  /** Equip an owned equippable item (or `null` to holster). */
  equip(id) {
    if (id !== null && (!this.has(id) || !this.isEquippable(id))) return false;
    if (id === this.active) return true;
    const previous = this.active;
    this.active = id;
    this.emit({ type: "equip", id, previous });
    return true;
  }
  get activeId() {
    return this.active;
  }
  get activeItem() {
    return this.active ? this.defs.get(this.active) ?? null : null;
  }
  /** Cycle through owned equippable items (weapon-wheel style); returns the new active id. */
  cycle(dir = 1) {
    const ids = [];
    for (const id of this.counts.keys()) if (this.isEquippable(id)) ids.push(id);
    if (ids.length === 0) return null;
    const i = this.active ? ids.indexOf(this.active) : -1;
    const next = ids[(i + dir + ids.length) % ids.length];
    this.equip(next);
    return next;
  }
  // ---------------------------------------------------------------------------------------------- documents
  addDocument(doc) {
    if (this.docs.has(doc.id)) return false;
    this.docs.set(doc.id, { read: false, ...doc });
    this.emit({ type: "document", id: doc.id });
    return true;
  }
  hasDocument(id) {
    return this.docs.has(id);
  }
  getDocument(id) {
    return this.docs.get(id);
  }
  getDocuments() {
    return [...this.docs.values()];
  }
  markRead(id) {
    const d = this.docs.get(id);
    if (d) d.read = true;
  }
  get unreadCount() {
    let n = 0;
    for (const d of this.docs.values()) if (!d.read) n++;
    return n;
  }
  // ---------------------------------------------------------------------------------------------- events & IO
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  clear() {
    this.counts.clear();
    this.docs.clear();
    this.active = null;
    this.emit({ type: "clear" });
  }
  serialize() {
    return {
      v: 1,
      items: [...this.counts.entries()],
      active: this.active,
      docs: [...this.docs.values()].map((d) => ({ ...d }))
    };
  }
  /** Restore from `serialize()` output; unknown item ids are skipped, counts are clamped to stack limits. */
  deserialize(s) {
    if (!s || s.v !== 1) return;
    this.counts.clear();
    this.docs.clear();
    for (const [id, n] of s.items) {
      if (!this.defs.has(id) || !(n > 0)) continue;
      if (this.counts.size >= this.capacity) break;
      this.counts.set(id, Math.min(n, this.maxOf(id)));
    }
    for (const d of s.docs ?? []) this.docs.set(d.id, { ...d });
    this.active = s.active && this.counts.has(s.active) && this.isEquippable(s.active) ? s.active : null;
    this.emit({ type: "load" });
  }
  emit(c) {
    for (const fn of this.listeners) fn(c, this);
  }
};

// src/items/CarryController.ts
import * as THREE from "three/webgpu";
var _target = new THREE.Vector3();
var _dir = new THREE.Vector3();
var _tmp = new THREE.Vector3();
var _q = new THREE.Quaternion();
var _axis = new THREE.Vector3();
var _hit = { t: 0, colliderId: -1, x: 0, y: 0, z: 0 };
var _sphere = new THREE.Sphere();
var _box = new THREE.Box3();
var _down = { x: 0, y: -1, z: 0 };
var carrySeq = 0;
var CarryController = class {
  world;
  physics;
  items = [];
  /** Pass to `physics.step(dt, actors, carry.holdTarget)` while holding a body. */
  holdTarget = { target: new THREE.Vector3(), strain: 0 };
  reach;
  holdDistance;
  minDistance;
  breakDistance;
  breakTime;
  stiffness;
  throwSpeed;
  gravity;
  mask;
  onPickup;
  onDrop;
  onImpact;
  held = null;
  /** Current (wall-limited) hold distance. */
  distance = 0;
  /** Held object's rotation relative to the view yaw (kept while carrying, like Source). */
  relQuat = new THREE.Quaternion();
  viewYawQuat = new THREE.Quaternion();
  stretch = 0;
  lastEye = new THREE.Vector3();
  lastDir = new THREE.Vector3(0, 0, -1);
  constructor(o = {}) {
    this.world = o.world ?? o.physics?.spatial ?? null;
    this.physics = o.physics ?? null;
    this.reach = o.reach ?? 2.2;
    this.holdDistance = o.holdDistance ?? 1.25;
    this.minDistance = o.minDistance ?? 0.45;
    this.breakDistance = o.breakDistance ?? 0.85;
    this.breakTime = o.breakTime ?? 0.18;
    this.stiffness = o.stiffness ?? 16;
    this.throwSpeed = o.throwSpeed ?? 8;
    this.gravity = o.gravity ?? 9.8;
    this.mask = o.mask ?? MASK_SOLID;
    this.onPickup = o.onPickup;
    this.onDrop = o.onDrop;
    this.onImpact = o.onImpact;
  }
  get isHolding() {
    return this.held !== null;
  }
  /** Register a plain (non-physics) object as carryable. */
  register(object, o = {}) {
    let radius = o.radius;
    if (radius === void 0) {
      _box.setFromObject(object);
      radius = _box.isEmpty() ? 0.15 : _box.getBoundingSphere(_sphere).radius;
    }
    const c = {
      id: o.id ?? `carry_${++carrySeq}`,
      object,
      radius: Math.max(0.08, radius),
      mass: o.mass ?? 2,
      holdDistance: o.holdDistance,
      velocity: new THREE.Vector3(),
      loose: false,
      enabled: true
    };
    this.items.push(c);
    return c;
  }
  unregister(c) {
    if (this.held?.kind === "object" && this.held.item === c) this.held = null;
    const i = this.items.indexOf(c);
    if (i >= 0) this.items.splice(i, 1);
  }
  /** Ray-pick the nearest carryable (physics bodies first) within reach. */
  pick(eye, dir) {
    let wall = this.reach;
    if (this.world && this.world.raycast(eye, dir, this.reach, this.mask, _hit)) wall = _hit.t;
    let best = null;
    let bestT = wall + 0.25;
    if (this.physics) {
      const b = this.physics.pick(eye, dir, Math.min(this.reach, bestT));
      if (b && b.carry) {
        best = { kind: "body", body: b };
        bestT = _tmp.copy(b.pos).sub(eye).dot(dir);
      }
    }
    for (let i = 0; i < this.items.length; i++) {
      const c = this.items[i];
      if (!c.enabled) continue;
      _tmp.copy(c.object.position).sub(eye);
      const t = _tmp.dot(dir);
      if (t < 0.1 || t > bestT) continue;
      const miss = _tmp.addScaledVector(dir, -t).length();
      if (miss < Math.max(0.12, c.radius)) {
        bestT = t;
        best = { kind: "object", item: c };
      }
    }
    return best;
  }
  /** `+use` press: pick up what's under the crosshair, or drop what's held. Returns true if something changed. */
  use(eye, dir, viewYaw = 0) {
    if (this.held) {
      this.drop();
      return true;
    }
    const h = this.pick(eye, dir);
    if (!h) return false;
    this.pickup(h, eye, viewYaw);
    return true;
  }
  pickup(h, eye, viewYaw = 0) {
    if (this.held) this.drop();
    this.held = h;
    this.stretch = 0;
    this.viewYawQuat.setFromAxisAngle(_axis.set(0, 1, 0), viewYaw);
    const q = h.kind === "body" ? h.body.q : h.item.object.quaternion;
    this.relQuat.copy(this.viewYawQuat).invert().multiply(q);
    if (h.kind === "body") this.physics?.grab(h.body);
    else {
      h.item.loose = false;
      h.item.velocity.set(0, 0, 0);
    }
    const p = h.kind === "body" ? h.body.pos : h.item.object.position;
    this.distance = eye ? Math.max(this.minDistance, Math.min(this.holdDistance, p.distanceTo(eye))) : this.holdDistance;
    this.onPickup?.(h);
  }
  /** Soft drop (keeps a little of the carry velocity). */
  drop() {
    this.release(false);
  }
  /** Throw along the last view direction. */
  throw(strength = 1) {
    this.release(true, strength);
  }
  /** Rotate the held object (radians) around the view up / right axes. */
  rotate(yaw, pitch = 0) {
    if (!this.held) return;
    if (yaw) this.relQuat.premultiply(_q.setFromAxisAngle(_axis.set(0, 1, 0), yaw));
    if (pitch) this.relQuat.premultiply(_q.setFromAxisAngle(_axis.set(1, 0, 0), pitch));
  }
  /**
   * Per frame. `eye` = camera world position, `dir` = unit view direction, `viewYaw` = player yaw (radians).
   * Zero allocations.
   */
  update(dt, eye, dir, viewYaw = 0) {
    this.lastEye.copy(eye);
    this.lastDir.copy(dir);
    const h = this.held;
    if (h) {
      const radius = h.kind === "body" ? Math.min(0.45, h.body.radius) : h.item.radius;
      const want = h.kind === "object" && h.item.holdDistance !== void 0 ? h.item.holdDistance : this.holdDistance;
      let dist = want;
      if (this.world && this.world.raycast(eye, dir, want + radius, this.mask, _hit)) {
        dist = Math.max(this.minDistance, _hit.t - radius - 0.02);
      }
      this.distance = dist;
      _target.copy(eye).addScaledVector(dir, dist);
      this.viewYawQuat.setFromAxisAngle(_axis.set(0, 1, 0), viewYaw);
      const pos = h.kind === "body" ? h.body.pos : h.item.object.position;
      if (h.kind === "body") {
        this.holdTarget.target.copy(_target);
        const qd = h.body.q;
        qd.slerp(_q.copy(this.viewYawQuat).multiply(this.relQuat), 1 - Math.exp(-10 * dt));
      } else {
        const obj = h.item.object;
        const k = 1 - Math.exp(-(this.stiffness / Math.sqrt(Math.max(0.25, h.item.mass))) * dt);
        _tmp.copy(obj.position);
        obj.position.lerp(_target, k);
        h.item.velocity.copy(obj.position).sub(_tmp).divideScalar(Math.max(dt, 1e-4));
        obj.quaternion.slerp(_q.copy(this.viewYawQuat).multiply(this.relQuat), 1 - Math.exp(-12 * dt));
        if (this.world && !this.world.lineOfSight(eye, obj.position, this.mask, radius * 0.5)) {
          obj.position.copy(_target);
          h.item.velocity.set(0, 0, 0);
        }
      }
      const strain = pos.distanceTo(_target);
      this.stretch = strain > this.breakDistance ? this.stretch + dt : 0;
      if (this.stretch > this.breakTime) this.drop();
    }
    this.updateLoose(dt);
  }
  release(thrown, strength = 1) {
    const h = this.held;
    if (!h) return;
    this.held = null;
    if (h.kind === "body") {
      if (thrown) {
        const speed = this.throwSpeed * strength / Math.sqrt(Math.max(0.5, h.body.mass));
        this.physics?.release(_tmp.copy(this.lastDir).multiplyScalar(speed));
      } else this.physics?.release();
    } else {
      const c = h.item;
      if (thrown) {
        const speed = this.throwSpeed * strength / Math.sqrt(Math.max(0.5, c.mass));
        c.velocity.copy(this.lastDir).multiplyScalar(speed);
      } else if (c.velocity.length() > 2.5) c.velocity.setLength(2.5);
      c.loose = true;
    }
    this.onDrop?.(h, thrown);
  }
  /** Minimal ballistic settle for released plain objects. */
  updateLoose(dt) {
    const step = Math.min(dt, 1 / 30);
    for (let i = 0; i < this.items.length; i++) {
      const c = this.items[i];
      if (!c.loose) continue;
      const v = c.velocity;
      const p = c.object.position;
      v.y -= this.gravity * step;
      const speed = v.length();
      if (speed > 1e-4 && this.world) {
        _dir.copy(v).divideScalar(speed);
        const travel = speed * step;
        if (this.world.raycast(p, _dir, travel + c.radius, this.mask, _hit)) {
          const impact = speed;
          p.addScaledVector(_dir, Math.max(0, _hit.t - c.radius));
          if (_dir.y < -0.6) {
            v.y = -v.y * 0.25;
            v.x *= 0.6;
            v.z *= 0.6;
          } else {
            v.x *= -0.3;
            v.z *= -0.3;
          }
          if (impact > 1.5) this.onImpact?.(c, impact);
        } else p.addScaledVector(v, step);
      } else p.addScaledVector(v, step);
      if (this.world) {
        const onFloor = this.world.raycast(p, _down, c.radius + 0.03, this.mask, _hit);
        if (onFloor && Math.abs(v.y) < 0.6 && v.x * v.x + v.z * v.z < 0.04) {
          p.y = _hit.y + c.radius;
          v.set(0, 0, 0);
          c.loose = false;
        }
      } else if (p.y <= c.radius) {
        p.y = c.radius;
        v.set(0, 0, 0);
        c.loose = false;
      }
      if (p.y < -50) {
        c.loose = false;
        v.set(0, 0, 0);
      }
    }
  }
};

// src/items/InteractionSystem.ts
var InteractionSystem = class {
  world;
  bus;
  inventory;
  targets = /* @__PURE__ */ new Map();
  cooldown;
  losMask;
  onHover;
  onUse;
  onDenied;
  onProgress;
  /** Target under the crosshair. */
  hovered = null;
  /** Hold-to-use progress 0..1 (0 when idle). */
  progress = 0;
  holding = null;
  wasDown = false;
  cool = 0;
  filter = (u) => this.targets.has(u.id);
  constructor(o) {
    this.world = o.world;
    this.bus = o.bus ?? null;
    this.inventory = o.inventory ?? null;
    this.cooldown = o.cooldown ?? 0.25;
    this.losMask = o.losMask ?? MASK_SIGHT;
    this.onHover = o.onHover;
    this.onUse = o.onUse;
    this.onDenied = o.onDenied;
    this.onProgress = o.onProgress;
  }
  add(spec) {
    const existing = this.world.useById.get(spec.id);
    const use = existing ?? this.world.addUse({
      id: spec.id,
      x: spec.x,
      y: spec.y,
      z: spec.z,
      r: spec.r ?? 0.25,
      range: spec.range ?? 2,
      enabled: spec.enabled ?? true,
      penalty: spec.penalty,
      meta: spec.meta
    });
    if (existing) {
      existing.x = spec.x;
      existing.y = spec.y;
      existing.z = spec.z;
      existing.enabled = spec.enabled ?? true;
    }
    const t = {
      id: spec.id,
      spec,
      use,
      prompt: spec.prompt ?? "Use",
      lockedPrompt: spec.lockedPrompt ?? "Locked",
      holdTime: spec.holdTime ?? 0,
      locked: !!spec.locked,
      uses: 0
    };
    this.targets.set(t.id, t);
    if (this.bus && spec.entity !== false) {
      this.bus.register({
        id: t.id,
        tags: ["interactable"],
        actions: {
          Enable: () => this.setEnabled(t.id, true),
          Disable: () => this.setEnabled(t.id, false),
          Lock: () => t.locked = true,
          Unlock: () => t.locked = false,
          SetPrompt: (arg) => {
            if (typeof arg === "string") t.prompt = arg;
          }
        }
      });
    }
    return t;
  }
  get(id) {
    return this.targets.get(id);
  }
  remove(id) {
    const t = this.targets.get(id);
    if (!t) return;
    t.use.enabled = false;
    this.targets.delete(id);
    if (this.hovered === t) this.hovered = null;
    if (this.holding === t) this.cancelHold();
  }
  setEnabled(id, on) {
    const t = this.targets.get(id);
    if (!t) return;
    t.use.enabled = on;
    if (!on && this.holding === t) this.cancelHold();
  }
  setLocked(id, locked) {
    const t = this.targets.get(id);
    if (t) t.locked = locked;
  }
  /** Move an interactable (e.g. attached to a moving door). */
  setPosition(id, p) {
    const t = this.targets.get(id);
    if (!t) return;
    t.use.x = p.x;
    t.use.y = p.y;
    t.use.z = p.z;
  }
  /** Prompt for the hovered target (locked prompt when it would be denied), or '' when nothing is hovered. */
  get prompt() {
    const t = this.hovered;
    if (!t) return "";
    return this.check(t) ? t.lockedPrompt : t.prompt;
  }
  /**
   * Per frame. `useDown` is the current `+use` button state (edges are detected internally).
   * Zero allocations.
   */
  update(dt, eye, dir, useDown) {
    if (this.cool > 0) this.cool -= dt;
    const picked = this.world.pick(eye, dir, this.filter, this.losMask);
    const t = picked ? this.targets.get(picked.id) ?? null : null;
    if (t !== this.hovered) {
      const prev = this.hovered;
      this.hovered = t;
      if (prev) this.bus?.fire(prev.id, "OnHoverEnd", void 0, "player");
      if (t) this.bus?.fire(t.id, "OnHoverStart", void 0, "player");
      this.onHover?.(t, prev);
      if (this.holding && this.holding !== t) this.cancelHold();
    }
    const pressed = useDown && !this.wasDown;
    this.wasDown = useDown;
    if (pressed) this.press();
    if (this.holding) {
      if (!useDown) this.cancelHold();
      else {
        const h = this.holding;
        this.progress = Math.min(1, this.progress + dt / Math.max(1e-3, h.holdTime));
        this.onProgress?.(h, this.progress);
        if (this.progress >= 1) {
          this.holding = null;
          this.progress = 0;
          this.complete(h);
        }
      }
    }
  }
  /** Programmatic `+use` press on the hovered target (instant targets fire; hold targets start progress). */
  press() {
    const t = this.hovered;
    if (!t) return false;
    if (this.cool > 0) {
      this.onDenied?.(t, "cooldown");
      return false;
    }
    const deny = this.check(t);
    if (deny) {
      this.cool = this.cooldown;
      this.bus?.fire(t.id, "OnUseLocked", deny, "player");
      this.onDenied?.(t, deny);
      return false;
    }
    if (t.holdTime > 0) {
      this.holding = t;
      this.progress = 0;
      this.bus?.fire(t.id, "OnHoldStart", void 0, "player");
      this.onProgress?.(t, 0);
      return true;
    }
    this.complete(t);
    return true;
  }
  /** Why a target would be denied right now (null = usable). */
  check(t) {
    const need = t.spec.requiresItem;
    if (need) {
      if (this.inventory?.has(need)) return null;
      return "missing_item";
    }
    return t.locked ? "locked" : null;
  }
  complete(t) {
    const need = t.spec.requiresItem;
    if (need && this.inventory) {
      if (t.spec.consumeItem) this.inventory.remove(need, 1);
      if (t.spec.unlockWithItem !== false) {
        t.locked = false;
        t.spec.requiresItem = void 0;
      }
    }
    t.uses++;
    this.cool = this.cooldown;
    t.spec.onUse?.(t);
    this.onUse?.(t);
    this.bus?.fire(t.id, "OnUse", void 0, "player");
    if (t.spec.once) this.setEnabled(t.id, false);
  }
  cancelHold() {
    const h = this.holding;
    this.holding = null;
    this.progress = 0;
    if (h) {
      this.bus?.fire(h.id, "OnHoldCancel", void 0, "player");
      this.onProgress?.(h, 0);
    }
  }
};

export {
  Inventory,
  CarryController,
  InteractionSystem
};
