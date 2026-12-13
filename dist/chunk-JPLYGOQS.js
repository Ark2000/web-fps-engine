import {
  MASK_ALL,
  MASK_PHYSICS,
  MASK_SIGHT,
  MASK_SOLID
} from "./chunk-MMOCR2NI.js";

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

export {
  applyWorldUVs,
  createBrushGeometry,
  SceneBuilder
};
