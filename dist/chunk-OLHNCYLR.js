import {
  MASK_SIGHT,
  MASK_SOLID
} from "./chunk-C56VBN6T.js";
import {
  clamp,
  damp,
  wrapAngle
} from "./chunk-SDDOPDKJ.js";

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

// src/items/PhysicalInteraction.ts
function positive(n, name) {
  if (!Number.isFinite(n) || n <= 0) throw new RangeError(name + " must be finite and positive");
  return n;
}
function unitAxis({ axisX, axisY }) {
  const n = positive(Math.hypot(axisX, axisY), "Track direction length");
  return { axisX: axisX / n, axisY: axisY / n };
}
function projectTrack(camera, contact, axis, fallback = { axisX: 0, axisY: 1 }) {
  const m = camera.matrixWorldInverse.elements;
  const { x, y, z } = axis;
  let dx = m[0] * x + m[4] * y + m[8] * z;
  let dy = m[1] * x + m[5] * y + m[9] * z;
  const dz = m[2] * x + m[6] * y + m[10] * z;
  const size = Math.hypot(dx, dy, dz);
  if (!camera.isOrthographicCamera) {
    const { x: px, y: py, z: pz } = contact;
    const depth = -(m[2] * px + m[6] * py + m[10] * pz + m[14]);
    if (!(depth > 1e-6)) return unitAxis(fallback);
    dx += dz * (m[0] * px + m[4] * py + m[8] * pz + m[12]) / depth;
    dy += dz * (m[1] * px + m[5] * py + m[9] * pz + m[13]) / depth;
  }
  const norm = Math.hypot(dx, dy);
  return norm > size * 0.08 ? { axisX: dx / norm, axisY: -dy / norm } : unitAxis(fallback);
}
function gripReach(target, shoulder, radius) {
  const { x, y, z } = shoulder;
  const dist2 = target.x ** 2 + target.y ** 2 + target.z ** 2;
  if (!(dist2 > 0 && radius > 0)) return 0;
  const dot = x * target.x + y * target.y + z * target.z;
  const det = dot * dot + dist2 * (radius ** 2 - x * x - y * y - z * z);
  if (det < 0) return 0;
  const root = Math.sqrt(det);
  return dot - root > dist2 ? 0 : clamp((dot + root) / dist2);
}
var GripMemory = class {
  constructor(id, pose, now, options = {}) {
    this.id = id;
    const { x, z, yaw, pitch } = pose;
    this.pose = { x, z, yaw, pitch };
    this.until = now + (options.duration ?? 0.72);
    this.distance = options.distance ?? 0.14;
    this.angle = options.angle ?? 0.105;
    this.margin = options.margin ?? 0.04;
  }
  id;
  pose;
  until;
  distance;
  angle;
  margin;
  resolve(interaction, pose, eye, now) {
    const p = this.pose;
    if (interaction.hovered || now > this.until || Math.abs(wrapAngle(pose.yaw - p.yaw)) > this.angle || Math.abs(pose.pitch - p.pitch) > this.angle || Math.hypot(pose.x - p.x, pose.z - p.z) > this.distance)
      return null;
    const target = interaction.get(this.id);
    if (!target || !target.use.enabled) return null;
    const t = target.use;
    if (Math.hypot(eye.x - t.x, eye.y - t.y, eye.z - t.z) > t.range) return null;
    if (interaction.losMask && !interaction.world.lineOfSight(eye, t, interaction.losMask, this.margin))
      return null;
    return target;
  }
};
var LinearTravel = class {
  metres;
  pixels;
  follow;
  assist;
  loudSpeed;
  coast;
  value;
  target;
  held = false;
  coasting = false;
  velocity = 0;
  speed = 0;
  level = 0;
  sound = null;
  blocked = false;
  distance = 0;
  blockCooldown = 0;
  peak = 0;
  cooldown = 0;
  lastLevel = 0;
  constructor(options, position = 0) {
    this.metres = positive(options.metres, "metres");
    this.pixels = positive(options.pixels, "pixels");
    this.follow = positive(options.follow ?? 11.1, "follow");
    this.assist = positive(options.assist ?? 3.73, "assist");
    this.loudSpeed = positive(options.loudSpeed ?? 2.6, "loudSpeed");
    this.coast = clamp(options.coast ?? 0.047);
    if (!Number.isFinite(position) || !Number.isFinite(this.coast))
      throw new RangeError("Invalid travel limits");
    this.value = this.target = clamp(position);
  }
  toggle() {
    const travelling = !this.coasting && Math.abs(this.target - this.value) > 2e-3;
    this.target = (travelling ? this.target : this.value) > 0.49 ? 0 : 1;
    this.coasting = false;
  }
  grab() {
    this.held = true;
    this.coasting = false;
    this.target = this.value;
    this.distance = 0;
  }
  move(pixels) {
    if (!this.held || !Number.isFinite(pixels)) return;
    this.distance += Math.abs(pixels);
    this.target = clamp(this.target + pixels / this.pixels);
  }
  /** Cancel freezes immediately. A manual drag can coast. Low-level callers
   * may omit both arguments for click assist or an exact displacement. */
  release(cancel = false, manual = false) {
    if (!this.held) return;
    this.held = false;
    if (cancel) this.target = this.value;
    else if (manual) {
      const tail = clamp((this.target - this.value) * 0.43, -this.coast, this.coast);
      this.target = clamp(this.target + tail);
      this.coasting = true;
    } else if (this.distance < 5) this.toggle();
  }
  step(dt, lo = 0, hi = 1) {
    this.sound = null;
    if (!(dt > 0 && Number.isFinite(dt))) return this.value;
    const from = this.value;
    const allowed = clamp(this.target, Math.min(lo, from), Math.max(hi, from));
    const blocked = allowed !== this.target;
    this.target = allowed;
    this.value = damp(from, allowed, this.held || this.coasting ? this.follow : this.assist, dt);
    if (Math.abs(this.value - allowed) < 18e-4) this.value = allowed;
    if (this.value === allowed) this.coasting = false;
    this.velocity = (this.value - from) * this.metres / dt;
    const speed = Math.abs(this.velocity);
    this.speed = damp(this.speed, speed, 19, dt);
    const level = this.level = clamp(this.speed / this.loudSpeed);
    this.peak = Math.max(level, this.peak * Math.exp(-dt * 3.2));
    this.cooldown -= dt;
    this.blockCooldown -= dt;
    const end = from < 0.963 && this.value >= 0.963 || from > 0.037 && this.value <= 0.037;
    if (end || blocked && !this.blocked && this.blockCooldown <= 0) {
      this.sound = { kind: blocked ? "blocked" : "stop", level: this.peak };
      this.cooldown = 0.246;
      if (blocked) this.blockCooldown = 0.427;
    } else if (speed > 0.012 && level > 0.034 && (this.cooldown <= 0 || level >= 0.94 && this.lastLevel < 0.94 || level > 0.52 && this.lastLevel < 0.28 && this.cooldown < 0.25)) {
      this.sound = { kind: "slide", level };
      this.lastLevel = level;
      this.cooldown = 0.34;
    }
    this.blocked = blocked || this.held && this.blocked && (allowed === lo && lo > 0 || allowed === hi && hi < 1);
    return this.value;
  }
};
var RailStroke = class {
  constructor(axis, direction, options = {}) {
    this.axis = axis;
    if (axis.held) throw new Error("Track is already held");
    this.source = options.source ?? "mouse";
    this.stamp = options.stamp;
    this.direction = unitAxis(direction);
    this.slop = options.slop ?? (this.source === "touch" ? 7 : this.source === "pad" ? 1.5 : 4);
    this.tapSeconds = options.tapSeconds ?? 0.34;
    this.tapAssist = options.tapAssist ?? this.source !== "pad";
    this.scale = axis.pixels / positive(options.pixels ?? axis.pixels, "pixels");
    axis.grab();
  }
  axis;
  direction;
  source;
  stamp;
  slop;
  tapSeconds;
  tapAssist;
  scale;
  age = 0;
  x = 0;
  y = 0;
  sum = 0;
  result;
  moved = false;
  move(x, y) {
    if (this.result || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const { axisX, axisY } = this.direction;
    this.x += x;
    this.y += y;
    this.queue((axisX * x + axisY * y) * this.scale);
    this.moved ||= Math.hypot(this.x, this.y) >= this.slop;
  }
  /** Add real player movement along the opening axis, in metres. */
  walk(metres) {
    if (this.result || !metres || !Number.isFinite(metres)) return;
    this.queue(metres / this.axis.metres * this.axis.pixels);
    if (Math.abs(this.sum) >= 2) this.moved = true;
  }
  // Resolve end stops per sample. Even an overshoot and reversal within
  // one display frame must respond immediately in the opposite direction.
  queue(pixels) {
    const start = this.axis.target * this.axis.pixels;
    this.sum = clamp(this.sum + pixels, -start, this.axis.pixels - start);
  }
  /** Pass false to buffer cursor motion during a lock or grip transfer. */
  advance(dt, transfer = true) {
    if (this.result) return;
    if (dt > 0 && Number.isFinite(dt)) this.age += dt;
    if (transfer && this.moved) {
      this.axis.move(this.sum);
      this.sum = 0;
    }
  }
  finish(cancel = false, stamp, suppressTap = false) {
    if (this.result) return this.result;
    if (!cancel) this.advance(0);
    const elapsed = this.stamp !== void 0 && stamp !== void 0 ? Math.max(this.age, (stamp - this.stamp) * 1e-3) : this.age;
    const tap = this.tapAssist && !suppressTap && elapsed < this.tapSeconds;
    this.result = cancel ? "cancel" : this.moved ? "drag" : tap ? "tap" : "hold";
    this.axis.release(cancel || this.result === "hold", this.result === "drag");
    return this.result;
  }
};
var LeverStroke = class {
  constructor(x, y, options) {
    this.x = x;
    this.y = y;
    this.travel = positive(options.travel, "travel");
    this.direction = unitAxis(options.direction ?? { axisX: 0, axisY: -1 });
    this.slop = options.slop ?? 4;
    this.threshold = clamp(options.threshold ?? 0.68);
    this.spring = positive(options.spring ?? 22, "spring");
  }
  x;
  y;
  direction;
  travel;
  slop;
  threshold;
  spring;
  ended = false;
  moved = false;
  value = 0;
  move(x, y) {
    if (this.ended || !Number.isFinite(x) || !Number.isFinite(y)) return this.value;
    const dx = x - this.x, dy = y - this.y;
    this.moved ||= Math.hypot(dx, dy) >= this.slop;
    if (this.moved) this.value = clamp((this.direction.axisX * dx + this.direction.axisY * dy) / this.travel);
    return this.value;
  }
  release(cancel = false) {
    if (this.ended) return false;
    this.ended = true;
    return !cancel && this.moved && this.value >= this.threshold;
  }
  /** Advance only when the host has released or rejected the latch. */
  step(dt) {
    if (this.ended && dt > 0) this.value *= Math.exp(-dt * this.spring);
    if (this.ended && this.value < 1e-3) this.value = 0;
    return this.value;
  }
};
var DetentedDial = class {
  constructor(x, y, options) {
    this.x = x;
    this.y = y;
    this.options = options;
    this.slop = options.slop ?? 4;
    this.direction = unitAxis("direction" in options && options.direction || { axisX: 0, axisY: 1 });
    if ("detentPixels" in options) {
      positive(options.detentPixels, "detentPixels");
      this.initial = options.initial;
      this.rim = false;
    } else {
      positive(options.radius, "radius");
      positive(options.max - options.min, "dial range");
      this.initial = clamp(options.initial, options.min, options.max);
      this.u = x - options.cx;
      this.v = y - options.cy;
      this.rim = Math.hypot(this.u, this.v) > options.radius * 0.32;
    }
    this.value = this.initial;
  }
  x;
  y;
  options;
  initial;
  rim;
  direction;
  slop;
  u = 0;
  v = 0;
  detent = 0;
  moved = false;
  value;
  move(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return this.value;
    const dx = x - this.x, dy = y - this.y;
    this.moved ||= Math.hypot(dx, dy) >= this.slop;
    if (!this.moved) return this.value;
    const o = this.options;
    if ("detentPixels" in o) {
      const d = (dx * this.direction.axisX + dy * this.direction.axisY) / o.detentPixels;
      if (Math.abs(d - this.detent) >= 0.5 + clamp(o.hysteresis ?? 0.09, 0, 0.49)) {
        this.detent = Math.round(d);
        this.value = this.initial + this.detent;
      }
      return this.value;
    }
    const u = x - o.cx, v = y - o.cy;
    const du = u - this.u, dv = v - this.v;
    if (!du && !dv) return this.value;
    let delta = (du - dv) * (o.finePerPixel ?? o.unitsPerRadian / o.radius);
    if (this.rim) {
      const t = clamp(-(this.u * du + this.v * dv) / (du * du + dv * dv));
      const near = Math.hypot(this.u + t * du, this.v + t * dv) < o.radius * 0.18;
      delta = near ? 0 : Math.atan2(this.u * v - this.v * u, this.u * u + this.v * v) * o.unitsPerRadian;
    }
    this.u = u;
    this.v = v;
    this.value = clamp(this.value + delta, o.min, o.max);
    return this.value;
  }
};

// src/items/GripInput.ts
var GripInput = class {
  constructor(input, handler, options = {}) {
    this.input = input;
    this.handler = handler;
    this.action = options.action ?? "use";
    this.trigger = options.trigger ?? "gripTrigger";
    this.padSpeed = options.padSpeed ?? 425;
    const target = input.target;
    const doc = target.ownerDocument;
    const win = doc.defaultView ?? window;
    const listen = (t, type, fn) => {
      t.addEventListener(type, fn, { capture: true });
      this.cleanup.push(() => t.removeEventListener(type, fn, { capture: true }));
    };
    listen(target, "pointerdown", (event) => {
      const e = event;
      if (!input.enabled || e.button !== (options.button ?? 0) || !this.start(e, false)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!input.locked) {
        try {
          target.setPointerCapture(e.pointerId);
        } catch {
        }
      }
    });
    for (const phase of ["move", "up", "cancel"]) {
      listen(win, "pointer" + phase, (event) => {
        const o = this.owner;
        if (o && o.source !== "pad" && !o.virtual) this.sample(o, phase, event);
      });
    }
    listen(target, "lostpointercapture", (event) => {
      const o = this.owner;
      if (o && o.source !== "pad" && !o.virtual && o.id === event.pointerId)
        this.cancelGrip();
    });
    listen(target, "mousedown", (e) => {
      if (this.owner?.source === "mouse" && e.button === (options.button ?? 0)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    });
    listen(win, "mousemove", (e) => {
      if (this.owner?.source === "mouse" && !this.owner.virtual) e.stopImmediatePropagation();
    });
    listen(win, "blur", () => this.releaseAll());
    listen(doc, "visibilitychange", () => {
      if (doc.visibilityState === "hidden") this.releaseAll();
    });
    listen(win, "gamepaddisconnected", () => {
      if (this.owner?.source === "pad") this.cancelGrip();
      if (input.down(this.trigger)) input.releaseAll();
    });
    let locked = input.locked;
    this.cleanup.push(
      input.onLock((next) => {
        if (locked && !next && this.owner?.source === "mouse") this.cancelGrip();
        locked = next;
      })
    );
  }
  input;
  handler;
  owner = null;
  cleanup = [];
  held = /* @__PURE__ */ new Map();
  edges = /* @__PURE__ */ new Set();
  action;
  trigger;
  padSpeed;
  waitForNeutral = false;
  waitForTrigger = false;
  disposed = false;
  get source() {
    return this.owner?.source ?? null;
  }
  start(e, virtual) {
    const source = virtual || e.pointerType === "touch" ? "touch" : "mouse";
    if (this.owner || !this.handler.start(source, e, virtual || this.input.locked)) return false;
    if (source === "touch" && this.input.touch) this.input.touch.used = true;
    this.owner = { id: e.pointerId, x: e.clientX, y: e.clientY, virtual, source };
    return true;
  }
  sample(o, phase, e) {
    if (e.pointerId !== o.id) return false;
    const relative = o.source === "mouse" && this.input.locked;
    if (phase !== "cancel" && (!relative || phase === "move")) {
      const dx = relative ? e.movementX : e.clientX - o.x;
      const dy = relative ? e.movementY : e.clientY - o.y;
      o.x = e.clientX;
      o.y = e.clientY;
      if (dx || dy) this.handler.move(dx, dy);
    }
    if (phase !== "move" && this.owner === o) {
      this.owner = null;
      this.handler.end(phase === "cancel", e.timeStamp);
    }
    return true;
  }
  /** Terminate on loss of reach, forced handoff or a blocked interaction. */
  cancelGrip() {
    const o = this.owner;
    if (!o) return;
    this.owner = null;
    if (o.source === "pad") {
      this.waitForNeutral = this.waitForTrigger = true;
    } else if (!o.virtual && this.input.target.hasPointerCapture?.(o.id)) {
      this.input.target.releasePointerCapture(o.id);
    }
    this.handler.end(true);
  }
  /** Route a Canvas control by its original name until pointerup or cancel.
   * A declined grip becomes a regular action, including taps between frames. */
  canvasButton(name, phase, e) {
    if (this.disposed || !this.input.enabled) return false;
    const id = e.pointerId;
    if (phase === "down") {
      if (!this.input.binding(name) || this.held.has(name)) return false;
      if (this.input.touch && e.pointerType === "touch") this.input.touch.used = true;
      if (name === this.action) {
        if (this.owner) return false;
        if (this.start(e, true)) return true;
      }
      this.held.set(name, id);
      this.edges.add(name);
    } else {
      const o = this.owner;
      if (o && o.source !== "pad" && o.virtual && o.id === id) return this.sample(o, phase, e);
      if (this.held.get(name) !== id) return false;
      if (phase === "up" || phase === "cancel") {
        this.held.delete(name);
        if (phase === "cancel") this.edges.delete(name);
      }
    }
    return true;
  }
  /** Canvas-only state. Combine with the corresponding Input methods. */
  down(name) {
    return this.held.has(name);
  }
  pressed(name) {
    return this.edges.has(name);
  }
  /**
   * Pass the separate continuous pan from Input.lookRadians and the stick
   * rate times user gain. This consumes the pan in place during a pad drag
   * and until neutral, so releasing the trigger never whips the camera.
   */
  padGrip(pan, radiansPerSecond) {
    if (this.disposed || !this.input.enabled) return false;
    const down = this.input.down(this.trigger);
    if (!down) this.waitForTrigger = false;
    if (!this.owner && down && !this.waitForTrigger && this.input.pressed(this.trigger) && this.handler.start("pad", null, true))
      this.owner = { source: "pad" };
    if (this.owner?.source === "pad") {
      if (down) {
        const k = radiansPerSecond > 0 ? this.padSpeed / radiansPerSecond : 0;
        this.handler.move(pan.dx * k, pan.dy * k * (this.input.invertY ? -1 : 1));
      } else {
        this.owner = null;
        this.waitForNeutral = true;
        this.handler.end(false);
      }
    } else if (!this.waitForNeutral) return false;
    if (!this.waitForTrigger && !pan.dx && !pan.dy) this.waitForNeutral = false;
    pan.dx = pan.dy = 0;
    return true;
  }
  endFrame() {
    if (!this.input.enabled) this.releaseAll();
    this.edges.clear();
  }
  releaseAll() {
    this.cancelGrip();
    this.held.clear();
    this.edges.clear();
  }
  dispose() {
    this.disposed = true;
    this.releaseAll();
    for (const off of this.cleanup) off();
    this.cleanup.length = 0;
  }
};

export {
  Inventory,
  CarryController,
  InteractionSystem,
  projectTrack,
  gripReach,
  GripMemory,
  LinearTravel,
  RailStroke,
  LeverStroke,
  DetentedDial,
  GripInput
};
