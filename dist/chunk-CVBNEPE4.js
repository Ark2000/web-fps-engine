// src/ui/OverlayManager.ts
var OverlayManager = class {
  onPause;
  onPointer;
  onChange;
  stack = [];
  lastPaused = false;
  lastPointer = true;
  lastTop = null;
  flushing = false;
  dirty = false;
  constructor(o = {}) {
    this.onPause = o.onPause ?? null;
    this.onPointer = o.onPointer ?? null;
    this.onChange = o.onChange ?? null;
  }
  /** Open an overlay on top. Re-pushing an open id moves it to the top (onOpen not re-fired). */
  push(id, o = {}) {
    const i = this.index(id);
    const entry = {
      id,
      pausesWorld: o.pausesWorld !== false,
      releasesPointer: o.releasesPointer !== false,
      opts: o
    };
    if (i >= 0) {
      this.stack.splice(i, 1);
      this.stack.push(entry);
    } else {
      this.stack.push(entry);
      o.onOpen?.();
    }
    this.flush();
  }
  /** Close the top overlay, or a specific one. Returns the closed id. */
  pop(id) {
    const i = id === void 0 ? this.stack.length - 1 : this.index(id);
    if (i < 0) return null;
    const [e] = this.stack.splice(i, 1);
    e.opts.onClose?.();
    this.flush();
    return e.id;
  }
  /** Top overlay id. */
  get top() {
    return this.stack.length ? this.stack[this.stack.length - 1].id : null;
  }
  get topEntry() {
    return this.stack.length ? this.stack[this.stack.length - 1] : null;
  }
  get size() {
    return this.stack.length;
  }
  get entries() {
    return this.stack;
  }
  has(id) {
    return this.index(id) >= 0;
  }
  /** Whether the world should be paused. */
  get paused() {
    for (const e of this.stack) if (e.pausesWorld) return true;
    return false;
  }
  /** Whether pointer lock is appropriate (no open overlay releases it). */
  get wantsPointer() {
    for (const e of this.stack) if (e.releasesPointer) return false;
    return true;
  }
  /** Back navigation (Esc, gamepad B, touch back). Returns true if an overlay consumed it. */
  back() {
    const e = this.topEntry;
    if (!e) return false;
    if (e.opts.onBack?.() === true) return true;
    this.pop(e.id);
    return true;
  }
  /** Close everything (top first). */
  clear() {
    while (this.stack.length) {
      const e = this.stack.pop();
      e.opts.onClose?.();
    }
    this.flush();
  }
  index(id) {
    for (let i = this.stack.length - 1; i >= 0; i--) if (this.stack[i].id === id) return i;
    return -1;
  }
  flush() {
    if (this.flushing) {
      this.dirty = true;
      return;
    }
    this.flushing = true;
    try {
      do {
        this.dirty = false;
        const paused = this.paused;
        const pointer = this.wantsPointer;
        const top = this.top;
        if (paused !== this.lastPaused) {
          this.lastPaused = paused;
          this.onPause?.(paused);
        }
        if (pointer !== this.lastPointer) {
          this.lastPointer = pointer;
          this.onPointer?.(pointer);
        }
        if (top !== this.lastTop) {
          this.lastTop = top;
          this.onChange?.(top, this.stack);
        }
      } while (this.dirty);
    } finally {
      this.flushing = false;
    }
  }
};

// src/ui/I18n.ts
var I18n = class _I18n {
  langs;
  fallback;
  dict;
  _lang;
  listeners = [];
  misses = /* @__PURE__ */ new Set();
  seen = /* @__PURE__ */ new Set();
  extra = [];
  track;
  constructor(o) {
    if (!o.langs.length) throw new Error("wfe: I18n needs at least one language");
    this.langs = o.langs.slice();
    this.fallback = o.fallback && o.langs.includes(o.fallback) ? o.fallback : o.langs[0];
    this.dict = o.dict ?? {};
    this.track = o.trackCorpus !== false;
    let lang = o.lang && this.langs.includes(o.lang) ? o.lang : null;
    if (!lang && o.detect !== false) lang = _I18n.detect(this.langs, o.aliases);
    this._lang = lang ?? this.fallback;
  }
  /** Best supported language for the environment (`navigator.languages`), or null. */
  static detect(langs, aliases = {}, prefs) {
    const nav = globalThis.navigator;
    const list = prefs ?? (nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : []);
    const lower = langs.map((l) => l.toLowerCase());
    for (const raw of list) {
      const tag = raw.toLowerCase();
      const alias = aliases[raw] ?? aliases[tag];
      if (alias && langs.includes(alias)) return alias;
      let i = lower.indexOf(tag);
      if (i >= 0) return langs[i];
      const primary = tag.split("-")[0];
      i = lower.indexOf(primary);
      if (i >= 0) return langs[i];
      i = lower.findIndex((l) => l.split("-")[0] === primary);
      if (i >= 0) return langs[i];
    }
    return null;
  }
  get lang() {
    return this._lang;
  }
  set lang(v) {
    if (!this.langs.includes(v) || v === this._lang) return;
    this._lang = v;
    for (const cb of this.listeners.slice()) cb(v);
  }
  /** Index of the current language in `langs` (handy for tables). */
  get index() {
    return this.langs.indexOf(this._lang);
  }
  /** Cycle to the next language. */
  next() {
    this.lang = this.langs[(this.index + 1) % this.langs.length];
    return this._lang;
  }
  /** Subscribe to language changes. Returns an unsubscribe function. */
  on(cb) {
    this.listeners.push(cb);
    return () => {
      const i = this.listeners.indexOf(cb);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }
  /** Merge more dictionary entries (per-chapter loading). */
  extend(dict) {
    for (const lang of Object.keys(dict)) this.dict[lang] = { ...this.dict[lang] ?? {}, ...dict[lang] };
  }
  has(key, lang = this._lang) {
    return this.dict[lang]?.[key] !== void 0;
  }
  /** Dictionary lookup with `{name}` interpolation. Falls back to `fallback`, then to the key itself. */
  t(key, vars) {
    let s = this.dict[this._lang]?.[key];
    if (s === void 0) {
      this.misses.add(`${this._lang}:${key}`);
      s = this.dict[this.fallback]?.[key];
      if (s === void 0) return key;
    }
    return vars ? interpolate(s, vars) : s;
  }
  /** Inline multi-language text, positional in `langs` order. Missing positions fall back to the first. */
  pick(...byLang) {
    if (this.track) {
      for (const s2 of byLang) if (s2 && !this.seen.has(s2)) this.seen.add(s2);
    }
    const i = this.langs.indexOf(this._lang);
    const s = byLang[i];
    return s !== void 0 && s !== "" ? s : byLang[this.langs.indexOf(this.fallback)] ?? byLang[0] ?? "";
  }
  /** Keys defined in some language but missing in another (`lang:key`), plus runtime misses. Sorted. */
  missing() {
    const out = new Set(this.misses);
    const all = /* @__PURE__ */ new Set();
    for (const l of this.langs) for (const k of Object.keys(this.dict[l] ?? {})) all.add(k);
    for (const l of this.langs) {
      const table = this.dict[l] ?? {};
      for (const k of all) if (table[k] === void 0) out.add(`${l}:${k}`);
    }
    return [...out].sort();
  }
  /** Register text that will be displayed but never passes through `t`/`pick` (story files, canvases). */
  addCorpus(...text) {
    for (const t of text) if (t) this.extra.push(t);
  }
  /** Every distinct character the game can display, sorted by code point. */
  corpus() {
    const chars = /* @__PURE__ */ new Set();
    const add = (s) => {
      for (const ch of s) chars.add(ch);
    };
    for (const l of Object.keys(this.dict)) for (const v of Object.values(this.dict[l])) add(v);
    for (const s of this.seen) add(s);
    for (const s of this.extra) add(s);
    return [...chars].sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join("");
  }
};
function interpolate(s, vars) {
  return s.replace(/\{(\w+)\}/g, (m, k) => vars[k] !== void 0 ? String(vars[k]) : m);
}

// src/ui/canvas/geometry.ts
function containsPoint(r, x, y) {
  return x >= r.left && y >= r.top && x < r.left + r.width && y < r.top + r.height;
}
function intersectRects(a, b) {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right2 = Math.min(a.left + a.width, b.left + b.width);
  const bottom2 = Math.min(a.top + a.height, b.top + b.height);
  return { left, top, width: Math.max(0, right2 - left), height: Math.max(0, bottom2 - top) };
}
function margin(n = 0) {
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}
function insetRect(r, padding) {
  const p = typeof padding === "number" ? { left: padding, right: padding, top: padding, bottom: padding } : padding;
  const dx = Math.min(r.width, margin(p.left));
  const dy = Math.min(r.height, margin(p.top));
  return {
    left: r.left + dx,
    top: r.top + dy,
    width: Math.max(0, r.width - dx - margin(p.right)),
    height: Math.max(0, r.height - dy - margin(p.bottom))
  };
}
function drawBox(ctx, bounds, style) {
  const width = style.stroke ? Math.max(0, style.lineWidth ?? 1) : 0;
  const r = insetRect(bounds, width / 2);
  if (!(r.width > 0 && r.height > 0)) return;
  ctx.save();
  try {
    ctx.beginPath();
    const radius = Math.max(0, (style.radius ?? 0) - width / 2);
    if (radius) ctx.roundRect(r.left, r.top, r.width, r.height, radius);
    else ctx.rect(r.left, r.top, r.width, r.height);
    if (style.fill) {
      ctx.fillStyle = style.fill;
      ctx.fill();
    }
    if (style.stroke && width) {
      ctx.lineWidth = width;
      ctx.strokeStyle = style.stroke;
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

// src/ui/canvas/input.ts
function canFocus(r) {
  return !r.disabled && r.focusable !== false;
}
function navigate(regions, from, nav) {
  const choices = regions.filter(canFocus);
  const n = choices.length;
  if (!n) return;
  if (nav === "first") return choices[0];
  if (nav === "last") return choices[n - 1];
  if (!from || !canFocus(from)) return nav === "previous" ? choices[n - 1] : choices[0];
  if (nav === "next" || nav === "previous") {
    return choices[(choices.indexOf(from) + (nav === "next" ? 1 : -1) + n) % n];
  }
  const explicit = from.neighbors?.[nav];
  const linked = explicit && choices.find((r) => r.id === explicit);
  if (linked) return linked;
  const horizontal2 = nav === "left" || nav === "right";
  const sign = nav === "left" || nav === "up" ? -1 : 1;
  let best;
  let closest = Infinity;
  for (const r of choices) {
    const dx = r.left - from.left + (r.width - from.width) / 2;
    const dy = r.top - from.top + (r.height - from.height) / 2;
    const forward = sign * (horizontal2 ? dx : dy);
    if (forward <= 0) continue;
    const side = Math.abs(horizontal2 ? dy : dx);
    const reach = (horizontal2 ? from.height + r.height : from.width + r.width) / 2;
    const gap = Math.max(0, side - reach);
    const score = forward + side * 0.35 + gap * 3 + gap * gap / forward;
    if (score < closest) {
      best = r;
      closest = score;
    }
  }
  return best;
}
var PadState = class {
  held = 0;
  direction;
  wait = 0;
  read(pad, dt) {
    if (!pad || pad.connected === false) {
      this.held = this.wait = 0;
      this.direction = void 0;
      return;
    }
    const pressed = (i) => !!pad.buttons[i]?.pressed || pad.buttons[i]?.value > 0.5;
    const buttons = (pressed(0) ? 1 : 0) | (pressed(1) ? 2 : 0);
    const edge = buttons & ~this.held;
    this.held = buttons;
    if (edge) return edge & 2 ? "back" : "accept";
    let x = Number(pressed(15)) - Number(pressed(14));
    let y = Number(pressed(13)) - Number(pressed(12));
    if (!x && !y) {
      x = pad.axes[0] ?? 0;
      y = pad.axes[1] ?? 0;
    }
    let direction;
    if (Math.max(Math.abs(x), Math.abs(y)) > (this.direction ? 0.38 : 0.56)) {
      direction = Math.abs(x) > Math.abs(y) ? x > 0 ? "right" : "left" : y > 0 ? "down" : "up";
    }
    if (direction !== this.direction) {
      this.direction = direction;
      this.wait = 0.38;
      return direction;
    }
    this.wait -= Math.max(0, Math.min(0.25, dt));
    if (direction && this.wait <= 0) {
      this.wait = 0.095;
      return direction;
    }
  }
};

// src/ui/canvas/CanvasSurface.ts
var CanvasSurface = class {
  constructor(canvas, emit) {
    this.canvas = canvas;
    this.emit = emit;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("wfe: CanvasSurface requires an available 2D canvas context");
    this.ctx = ctx;
    this.viewport = this.safe = this.clipBounds = { left: 0, top: 0, width: canvas.width, height: canvas.height };
  }
  canvas;
  emit;
  ctx;
  /** Optional target for Escape or the gamepad's B button. */
  backId = "";
  viewport;
  insets = {};
  safe;
  ratio = 1;
  clipBounds;
  drawing = false;
  disposed = false;
  list = [];
  byId = /* @__PURE__ */ new Map();
  contacts = /* @__PURE__ */ new Map();
  releasing;
  pad = new PadState();
  epoch = 0;
  focused = "";
  hovered = "";
  mouse;
  get width() {
    return this.viewport.width;
  }
  get height() {
    return this.viewport.height;
  }
  get dpr() {
    return this.ratio;
  }
  get safeArea() {
    return this.safe;
  }
  get regions() {
    return this.list;
  }
  get focusId() {
    return this.focused;
  }
  get hoverId() {
    return this.hovered;
  }
  /** Set logical dimensions and backing store. The host owns the canvas display size and position. */
  resize(width, height, dpr = globalThis.devicePixelRatio || 1) {
    if (this.disposed) return;
    if (!(Number.isFinite(width) && Number.isFinite(height) && width >= 0 && height >= 0)) {
      throw new RangeError("wfe: CanvasSurface dimensions must be finite and nonnegative");
    }
    if (!(dpr > 0 && Number.isFinite(dpr))) dpr = 1;
    if (this.width !== width || this.height !== height) {
      this.cancel();
      this.byId.clear();
      this.list.length = 0;
      this.viewport = this.clipBounds = { left: 0, top: 0, width, height };
      this.safe = insetRect(this.viewport, this.insets);
    }
    this.ratio = dpr;
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }
  /** Insets are for layout. Full-bleed backgrounds can still extend under a display cutout. */
  setSafeArea(insets = {}) {
    this.insets = { ...insets };
    this.safe = insetRect(this.viewport, insets);
  }
  begin() {
    if (this.disposed) throw new Error("wfe: CanvasSurface is disposed");
    if (this.drawing) this.end();
    this.drawing = true;
    this.byId.clear();
    this.list.length = 0;
    this.clipBounds = this.viewport;
    const c = this.ctx;
    c.save();
    c.setTransform(this.canvas.width / this.width || 1, 0, 0, this.canvas.height / this.height || 1, 0, 0);
    c.clearRect(0, 0, this.width, this.height);
    c.beginPath();
  }
  end() {
    if (!this.drawing) return;
    this.ctx.restore();
    this.drawing = false;
    const active = this.region(this.focused);
    if (!active || !canFocus(active)) this.focused = "";
    if (this.mouse) this.hovered = this.at(this.mouse.x, this.mouse.y)?.id ?? "";
  }
  /** Nested, axis-aligned clips constrain both pixels and every region added by draw. */
  clip(rect2, draw) {
    const parent = this.clipBounds;
    const b = intersectRects(parent, rect2);
    if (!(b.width > 0 && b.height > 0)) return;
    this.clipBounds = b;
    const c = this.ctx;
    c.save();
    try {
      c.beginPath();
      c.rect(b.left, b.top, b.width, b.height);
      c.clip();
      c.beginPath();
      draw(c);
    } finally {
      c.restore();
      this.clipBounds = parent;
    }
  }
  /** Use unique, stable IDs within a frame. Completely clipped targets are omitted. */
  add(region) {
    if (this.disposed) return;
    let bounds = intersectRects(this.clipBounds, region);
    if (region.clip) bounds = intersectRects(bounds, region.clip);
    if (!(bounds.width > 0 && bounds.height > 0)) return;
    if (!region.id || this.byId.has(region.id)) {
      throw new Error('wfe: expected a unique nonempty UI region ID, received "' + region.id + '"');
    }
    const visible = { ...region, ...bounds };
    this.list.push(visible);
    this.byId.set(visible.id, visible);
  }
  /** Topmost visible region. A disabled region also shields the controls behind it. */
  at(x, y) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i];
      if (containsPoint(r, x, y)) return r.disabled ? void 0 : r;
    }
  }
  region(id) {
    return this.byId.get(id);
  }
  pressed(id) {
    for (const p of this.contacts.values()) if (p.region.id === id) return true;
    return false;
  }
  /** Silent programmatic focus. May be set before drawing a page, reconciled at end(). */
  focus(id) {
    const target = this.region(id);
    if (!target || canFocus(target)) this.focused = id;
  }
  /** Convert viewport pixels to the local coordinate space, including scaled or inset canvases. */
  local(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: r.width ? (clientX - r.left) * this.width / r.width : -1,
      y: r.height ? (clientY - r.top) * this.height / r.height : -1
    };
  }
  /** Suppress activation during a move or up handler, e.g. when a drag or scroll wins. */
  suppressActivation(pointerId) {
    const contact = this.releasing?.original.pointerId === pointerId ? this.releasing : this.contacts.get(pointerId);
    if (contact) contact.suppress = true;
  }
  sendPointer(type, contact) {
    const { region, x, y, original } = contact;
    this.emit({ type, id: region.id, region, x, y, original, source: "pointer" });
  }
  pointer(phase, e) {
    if (this.disposed) return false;
    const id = e.pointerId;
    const p = this.contacts.get(id);
    const { x, y } = this.local(e.clientX, e.clientY);
    if (e.pointerType !== "touch") {
      this.mouse = phase === "cancel" ? void 0 : { x, y };
      this.hovered = this.mouse ? this.at(x, y)?.id ?? "" : "";
    }
    if (phase === "down") {
      if (p) return true;
      if (e.button > 0) return false;
      const region = this.at(x, y);
      if (!region) return false;
      if (e.pointerType === "touch") this.clearHover();
      const contact = { x, y, region, original: e, suppress: false };
      this.contacts.set(id, contact);
      if (canFocus(region) && this.focused !== region.id) {
        this.focused = region.id;
        this.sendPointer("focus", contact);
      }
      if (this.contacts.get(id) === contact) this.sendPointer("down", contact);
      return true;
    }
    if (!p) return false;
    p.x = x;
    p.y = y;
    p.original = e;
    if (phase === "move") {
      this.sendPointer(phase, p);
      return true;
    }
    this.contacts.delete(id);
    const epoch = this.epoch;
    const click = phase === "up" && !p.suppress && this.at(x, y)?.id === p.region.id;
    const previous = this.releasing;
    this.releasing = p;
    try {
      this.sendPointer(phase, p);
    } finally {
      this.releasing = previous;
    }
    if (click && !p.suppress && epoch === this.epoch && this.at(x, y)?.id === p.region.id) this.sendPointer("activate", p);
    return true;
  }
  wheel(e) {
    if (this.disposed) return false;
    const { x, y } = this.local(e.clientX, e.clientY);
    if (!containsPoint(this.viewport, x, y)) return false;
    const region = this.at(x, y);
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.height : this.height / this.canvas.getBoundingClientRect().height);
    this.emit({ type: "scroll", id: region?.id ?? "", x, y, delta, original: e, region, source: "wheel" });
    return true;
  }
  command(nav, original) {
    const current = this.region(this.focused);
    const source = original ? "keyboard" : "gamepad";
    const send = (type, r, delta) => {
      this.clearHover();
      this.emit({ type, source, original, region: r, id: r.id, x: r.left + r.width / 2, y: r.top + r.height / 2, delta });
    };
    if (nav === "back" || nav === "accept") {
      const target2 = nav === "back" ? this.region(this.backId) : current;
      if (!target2 || target2.disabled || nav === "accept" && !canFocus(target2)) return false;
      if (!original?.repeat) send("activate", target2);
      return true;
    }
    if (current?.adjustable && canFocus(current) && (nav === "left" || nav === "right")) {
      send("adjust", current, nav === "left" ? -1 : 1);
      return true;
    }
    const target = navigate(this.list, current, nav);
    if (!target) return false;
    if (this.focused !== target.id) {
      this.focused = target.id;
      send("focus", target);
    }
    return true;
  }
  key(e) {
    if (this.disposed || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return false;
    switch (e.code || e.key) {
      case "Tab":
        return this.command(e.shiftKey ? "previous" : "next", e);
      case "ArrowLeft":
        return this.command("left", e);
      case "ArrowRight":
        return this.command("right", e);
      case "ArrowUp":
        return this.command("up", e);
      case "ArrowDown":
        return this.command("down", e);
      case "Home":
        return this.command("first", e);
      case "End":
        return this.command("last", e);
      case "Escape":
        return this.command("back", e);
      case " ":
      case "Space":
      case "Enter":
      case "NumpadEnter":
        return this.command("accept", e);
      default:
        return false;
    }
  }
  /** Poll once per UI frame, including while the simulation is paused. dt is in seconds. */
  gamepad(pad, dt) {
    if (this.disposed) return false;
    const action = this.pad.read(pad, dt);
    return action ? this.command(action) : false;
  }
  clearHover() {
    this.mouse = void 0;
    this.hovered = "";
  }
  /** Clear all held pointers before emitting their cancellation callbacks. */
  cancel() {
    this.epoch++;
    this.clearHover();
    const held = [...this.contacts.values()];
    this.contacts.clear();
    for (const p of held) this.sendPointer("cancel", p);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancel();
    this.end();
    this.list.length = 0;
    this.byId.clear();
    this.focused = this.backId = "";
  }
};

// src/ui/canvas/text.ts
var segmenter;
function clusters(s) {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    segmenter ??= new Intl.Segmenter(void 0, { granularity: "grapheme" });
    return Array.from(segmenter.segment(s), (part) => part.segment);
  }
  const out = [];
  for (const cp of s) {
    const last = out[out.length - 1];
    if (last && (last.endsWith("\u200D") || /[\p{M}\p{Emoji_Modifier}\u200d]/u.test(cp) || new RegExp("^\\p{Regional_Indicator}$", "u").test(last) && new RegExp("\\p{Regional_Indicator}", "u").test(cp))) {
      out[out.length - 1] += cp;
    } else out.push(cp);
  }
  return out;
}
function prefix(ctx, chars, start, width, suffix = "") {
  const fits = (end) => ctx.measureText(chars.slice(start, end).join("") + suffix).width <= width;
  let lo = start;
  let hi = Math.min(start + 8, chars.length);
  while (fits(hi)) {
    if (hi === chars.length) return hi;
    lo = hi;
    hi = Math.min(start + (hi - start) * 2, chars.length);
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}
function fitText(ctx, text, maxWidth, suffix = "\u2026") {
  if (!(maxWidth > 0)) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  if (ctx.measureText(suffix).width > maxWidth) return "";
  const chars = clusters(text);
  const end = prefix(ctx, chars, 0, maxWidth, suffix);
  return chars.slice(0, end).join("").trimEnd() + suffix;
}
var opening = /^[（《「『【〈［(“‘\[]/u;
var closing = /^[，。！？：；、…）》」』】〉］)”’\],.!?:;]/u;
var eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
function breakAt(chars, start, end) {
  if (end >= chars.length) return end;
  for (let i = end; i > start; i--) {
    const a = chars[i - 1];
    const b = chars[i];
    if (closing.test(b) || opening.test(a)) continue;
    if (/[\s\-‐/]/u.test(a) || /\s/u.test(b) || eastAsian.test(a) || eastAsian.test(b)) return i;
  }
  return end;
}
var paragraphs = /* @__PURE__ */ new WeakMap();
function clearTextCache(ctx) {
  paragraphs.delete(ctx);
}
function wrapText(ctx, text, maxWidth, maxLines = Infinity) {
  if (text.length < 32 || text.length > 8192 || !("font" in ctx)) {
    return wrap(ctx, text, maxWidth, maxLines);
  }
  const c = ctx;
  const key = [
    maxWidth,
    maxLines,
    c.font,
    c.direction,
    c.fontKerning,
    c.fontStretch,
    c.fontVariantCaps,
    c.letterSpacing,
    c.wordSpacing,
    c.textRendering,
    ctx.measureText(text).width,
    text
  ].join("\0");
  let cache2 = paragraphs.get(ctx);
  if (!cache2) paragraphs.set(ctx, cache2 = /* @__PURE__ */ new Map());
  const hit = cache2.get(key);
  if (hit) return hit.slice();
  const rows = wrap(ctx, text, maxWidth, maxLines);
  if (cache2.size >= 64) cache2.delete(cache2.keys().next().value);
  cache2.set(key, rows.slice());
  return rows;
}
function wrap(ctx, text, maxWidth, maxLines) {
  const limit = Math.floor(maxLines);
  if (!(maxWidth > 0 && limit > 0)) return [];
  const lines = [];
  function truncated() {
    lines[limit - 1] = fitText(ctx, lines[limit - 1] + "\u2026", maxWidth);
    return lines;
  }
  for (const paragraph of text.split(/\r\n?|\n/u)) {
    if (lines.length >= limit) return truncated();
    if (ctx.measureText(paragraph).width <= maxWidth) {
      lines.push(paragraph);
      continue;
    }
    const chars = clusters(paragraph);
    let start = 0;
    while (start < chars.length) {
      const fit = Math.max(start + 1, prefix(ctx, chars, start, maxWidth));
      const end = breakAt(chars, start, fit);
      lines.push(chars.slice(start, end).join("").trimEnd());
      start = end;
      while (start < chars.length && /\s/u.test(chars[start])) start++;
      if (lines.length >= limit && start < chars.length) return truncated();
    }
  }
  return lines;
}
function layout(ctx, text, o) {
  if (o.font) ctx.font = o.font;
  const lines = wrapText(ctx, text, o.maxWidth ?? Infinity, o.maxLines);
  const em = Number(ctx.font.match(/([\d.]+)px/u)?.[1]) || 16;
  const lineHeight = o.lineHeight ?? Math.ceil(em * 1.25);
  let width = 0;
  for (const line of lines) width = Math.max(width, ctx.measureText(line).width);
  return { lines, lineHeight, width, height: lineHeight * lines.length };
}
function measureTextBlock(ctx, text, o = {}) {
  ctx.save();
  try {
    return layout(ctx, text, o);
  } finally {
    ctx.restore();
  }
}
function drawText(ctx, text, x, top, o = {}) {
  ctx.save();
  try {
    const block = layout(ctx, text, o);
    ctx.textAlign = o.align ?? "left";
    ctx.textBaseline = "middle";
    if (o.color) ctx.fillStyle = o.color;
    for (let i = 0; i < block.lines.length; i++) {
      const y = top + (i + 0.5) * block.lineHeight;
      if (o.maxWidth !== void 0 && block.width > o.maxWidth) ctx.fillText(block.lines[i], x, y, o.maxWidth);
      else ctx.fillText(block.lines[i], x, y);
    }
    return block;
  } finally {
    ctx.restore();
  }
}

// src/ui/system/theme.ts
function createUITheme(overrides = {}) {
  const theme = {
    text: "#f4eee2",
    accent: "#ffcf7e",
    muted: "#babbb8",
    warning: "#ff977e",
    background: "#0b1014",
    font: "system-ui, sans-serif",
    display: 'Georgia, "Times New Roman", serif',
    mono: 'Consolas, "SFMono-Regular", monospace',
    tracking: 0.13,
    scale: 1,
    reducedMotion: false,
    contrast: false,
    ...overrides
  };
  if (theme.contrast) {
    theme.muted = theme.text;
    theme.background = "#020406";
  }
  theme.scale = Number.isFinite(theme.scale) ? Math.min(2, Math.max(0.75, theme.scale)) : 1;
  return theme;
}

// src/ui/system/ink.ts
var paths = {
  display: "M3 9V4H9 M15 4H21V9 M3 15V20H9 M15 20H21V15",
  camera: "M12 2 A10 10 0 0 1 12 22 A10 10 0 0 1 12 2 M3 8H15L21 18 M10 2L4 13L10 22 M20 7L14 17H3",
  sound: "M3 10V14 M7.5 6V18 M12 2V22 M16.5 7V17 M21 9V15",
  controls: "M12 1V6M12 18V23M1 12H6M18 12H23M12 4L20 12L12 20L4 12Z",
  access: "M11 4A1.3 1.3 0 1 0 13.6 4A1.3 1.3 0 1 0 11 4 M3 7Q12 10 21 7 M12 9V12L8 22 M12 12L16 22",
  bag: "M3 7H21V20H3Z M9 7V4H15V7M3 11H21M8 10V13M16 10V13",
  map: "M2 5L8 2L16 5L22 2V19L16 22L8 19L2 22Z M8 2V19 M16 5V22",
  journal: "M5 2H14L20 8V22H5Z M14 2V8H20M8 11H17M8 15H17M8 19H14",
  tasks: "M3 6L5 8L9 3M12 6H21M3 13L5 15L9 10M12 13H21M4 20H8M12 20H21",
  gear: "M10 2H14L15 5L18 4L21 7L20 10L23 11V14L20 15L20.5 18L18 20L15 19L14 22H10L9 19L6 20L3 17L4 14L1 13V10L4 9L3 6L6 4L9 5Z M12 8A4 4 0 1 0 12 16A4 4 0 1 0 12 8",
  examine: "M10 3A7 7 0 1 0 10 17A7 7 0 1 0 10 3 M15 15L22 22",
  rotate: "M2 12A10 10 0 0 1 21 8 M21 3V8H16 M22 12A10 10 0 0 1 3 16 M3 21V16H8",
  flip: "M3 5L10 3V21L3 19Z M21 5L14 3V21L21 19Z M1 11L4 8M1 11L4 14M23 11L20 8M23 11L20 14",
  back: "M3 10H15C23 10 23 19 15 19H11M9 4L3 10L9 16",
  left: "M15 5L8 12L15 19",
  right: "M9 5L16 12L9 19",
  check: "M3 12L9 18L21 5",
  combine: "M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15M12 7V17M7 12H17",
  play: "M6 4V20L20 12Z",
  pause: "M8 4V20M16 4V20",
  replay: "M2 5V11H8 M3 11A9 9 0 1 1 5 18 M10 8V16L16 12Z",
  step: "M4 6V18L14 12Z M19 5V19",
  plus: "M5 12H19M12 5V19",
  minus: "M5 12H19",
  light: "M7 4H17V8L14 12V22H10V12L7 8Z M7 8H17M12 15V16M5 1L3 3M19 1L21 3",
  hand: "M7 13V5C7 3 9.8 3 9.8 5V11 V3C9.8 1 13 1 13 3V11 V4C13 2 16 2 16 4V12 V6C16 4 19 4 19 6V15Q19 21 14 22H12Q8 22 6 18L2.5 12C2 10 4 9 5 11L7 13Z",
  sprint: "M15 3A2 2 0 1 0 19 3A2 2 0 1 0 15 3M4 11L8 7H14L10 14L15 17V22 M14 7L17 12H22 M10 14L7 19H1",
  duck: "M14 4A2 2 0 1 0 18 4A2 2 0 1 0 14 4M8 13L11 7H15L16 11L21 12M8 13L16 15L13 21H17 M8 13L6 18L2 20",
  hold: "M12 2V10M12 10L8 15M12 10L16 15 M9 7C3 7 1 19 3 21C5 22 10 20 10 17V12M15 7C21 7 23 19 21 21C19 22 14 20 14 17V12",
  close: "M5 5L19 19M19 5L5 19",
  arrow: "M3 12H21M15 6L21 12L15 18",
  power: "M12 2V12M7 5A9 9 0 1 0 17 5",
  grip: "M5 8L1 12L5 16 M1 12H23 M19 8L23 12L19 16",
  save: "M3 3H17L21 7V21H3Z M7 3V10H16V3M7 21V14H17V21"
};
var cache = /* @__PURE__ */ new Map();
function drawUIGlyph(c, name, cx, cy, size, color, stroke = 1.4) {
  const data = Object.hasOwn(paths, name) ? paths[name] : "";
  if (!data || !(size > 0) || typeof Path2D === "undefined") return false;
  let p = cache.get(name);
  if (!p) {
    p = new Path2D(data);
    cache.set(name, p);
  }
  c.save();
  c.translate(cx - size * 0.5, cy - size * 0.5);
  c.scale(size / 24, size / 24);
  c.strokeStyle = color;
  c.lineWidth = Math.max(stroke, 22 / size);
  c.lineJoin = "round";
  c.lineCap = "round";
  c.stroke(p);
  c.restore();
  return true;
}

// src/ui/system/paint.ts
var rect = (left, top, width, height) => ({
  left,
  top,
  width: Math.max(0, width),
  height: Math.max(0, height)
});
var clamp = (n, a, b) => Math.max(a, Math.min(n, b));
var idx = (i) => String(i + 1).padStart(2, "0");
var midX = (r) => r.left + r.width * 0.5;
var midY = (r) => r.top + r.height * 0.5;
var right = (r) => r.left + r.width;
var bottom = (r) => r.top + r.height;
var Paint = class {
  constructor(s, t, screen, layout2, time, hot, input, register) {
    this.s = s;
    this.t = t;
    this.screen = screen;
    this.layout = layout2;
    this.time = time;
    this.hot = hot;
    this.input = input;
    this.register = register;
    const r = this.bounds = s.safeArea;
    const w = r.width, h = r.height;
    this.c = s.ctx;
    this.narrow = w < 510 || w < 660 && h > 480 || w < h * 0.98;
    this.compact = h < 510;
    const k = this.k = clamp(Math.min(w / 1540, h / 860), 0.59, 1.8);
    const scale = t.scale;
    this.small = Math.max(12, k * 17) * Math.pow(scale, 0.74);
    this.body = Math.max(15, k * 22) * scale;
    this.label = Math.max(17, k * 27) * scale;
    this.display = Math.max(28, Math.min(w * 0.083, h * 0.082)) * Math.pow(scale, 0.3);
    this.margin = clamp(w * (this.narrow ? 0.054 : 0.055), 14, 125);
    const tabs = screen.tabs?.length;
    this.head = Math.min(this.narrow ? 100 : h * 0.25, Math.max(this.compact ? 53 : 80, h * 0.17)) + (this.narrow && tabs ? 44 : 0);
    this.foot = Math.min(this.narrow ? 72 : h * 0.21, Math.max(this.compact ? 48 : 57, h * 0.116));
    this.area = rect(r.left + this.margin, r.top + this.head, w - this.margin * 2, h - this.head - this.foot);
  }
  s;
  t;
  screen;
  layout;
  time;
  hot;
  input;
  register;
  c;
  bounds;
  k;
  small;
  body;
  label;
  display;
  margin;
  narrow;
  compact;
  head;
  foot;
  area;
  shortcut(o) {
    return this.input === "gamepad" ? o.padHint : this.input === "keyboard" ? o.hint : void 0;
  }
  active(id) {
    return this.hot === id || this.s.pressed(id);
  }
  font(px, face = "font", tracking = 0, weight = 400) {
    this.c.font = weight + " " + Math.max(1, px).toFixed(2) + "px " + this.t[face];
    this.c.letterSpacing = tracking * px + "px";
  }
  text(str, x, y, px, color = this.t.text, max = Infinity, align = "left", face = "font", tracking = 0, weight = 400) {
    if (!str || !(max > 0)) return 0;
    const c = this.c;
    this.font(px, face, tracking, weight);
    c.textAlign = align;
    c.textBaseline = "middle";
    c.fillStyle = color;
    let w = c.measureText(str).width;
    if (w > max) {
      const scale = Math.max(0.79, max / w);
      this.font(px * scale, face, tracking, weight);
      str = fitText(c, str, max);
      w = c.measureText(str).width;
    }
    if (this.screen.kind === "hud" && c.shadowOffsetY !== 0) {
      c.save();
      c.strokeStyle = "#0009";
      c.lineWidth = Math.max(1.6, px * 0.088);
      c.lineJoin = "round";
      c.strokeText(str, x, y);
      c.restore();
    }
    c.fillText(str, x, y);
    return w;
  }
  paragraph(str, r, px = this.body, color = this.t.text, center = false, leading = 1.56) {
    if (!str || r.width < 1 || r.height < px * 0.95) return 0;
    this.font(px);
    const line = px * leading;
    const rows = wrapText(this.c, str, r.width, Math.max(1, 1 + Math.floor((r.height - px) / line)));
    for (const [i, row] of rows.entries())
      this.text(
        row,
        center ? midX(r) : r.left,
        r.top + px * 0.56 + line * i,
        px,
        color,
        r.width,
        center ? "center" : "left"
      );
    return Math.max(0, (rows.length - 1) * line + px);
  }
  fill(r, color, alpha = 1) {
    const c = this.c, opacity = c.globalAlpha;
    c.fillStyle = color;
    c.globalAlpha = opacity * alpha;
    c.fillRect(r.left, r.top, r.width, r.height);
    c.globalAlpha = opacity;
  }
  line(x, y, u, v, color = this.t.text, alpha = 1, weight = 1) {
    const c = this.c, opacity = c.globalAlpha;
    c.strokeStyle = color;
    c.globalAlpha = opacity * alpha;
    c.lineWidth = weight;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    c.stroke();
    c.globalAlpha = opacity;
  }
  diamond(x, y, d, color = this.t.accent, empty = false) {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.rotate(Math.PI / 4);
    if (empty) {
      c.strokeStyle = color;
      c.lineWidth = 1.1;
      c.strokeRect(-d / 2, -d / 2, d, d);
    } else {
      c.fillStyle = color;
      c.fillRect(-d / 2, -d / 2, d, d);
    }
    c.restore();
  }
  /** Narrow spectral highlight: quadratic falloff from a white core to a tapered hairline. */
  beam(x, y, w, strength = 1, peak = 0.43, color = this.t.accent) {
    if (w <= 0) return;
    const c = this.c;
    c.save();
    c.globalAlpha *= strength;
    const q = clamp(peak, 0.1, 0.9), hotspot = x + q * w;
    const g = c.createLinearGradient(x, y, x + w, y);
    g.addColorStop(0, "transparent");
    g.addColorStop(q * 0.57, color);
    g.addColorStop(q - 0.056, color);
    g.addColorStop(q, "#fffced");
    g.addColorStop(q + 0.06, color);
    g.addColorStop(1, "transparent");
    const h = this.t.contrast ? 2.3 : Math.max(1, this.k * 1.4);
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x, y - 0.3);
    c.lineTo(hotspot - w * 0.08, y - 0.61 * h);
    c.lineTo(hotspot, y - h);
    c.lineTo(hotspot + w * 0.06, y - 0.6 * h);
    c.lineTo(x + w, y);
    c.lineTo(hotspot + w * 0.06, y + 0.5 * h);
    c.lineTo(hotspot, y + h);
    c.lineTo(hotspot - w * 0.08, y + 0.56 * h);
    c.lineTo(x, y + 0.3);
    c.closePath();
    c.fill();
    c.translate(hotspot, y);
    c.scale(w * 0.4, Math.max(9, this.k * 19));
    const halo = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    halo.addColorStop(0, color);
    halo.addColorStop(1, "transparent");
    c.globalAlpha *= 0.25;
    c.fillStyle = halo;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  spot(x, y, r, color, amount) {
    const c = this.c, g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "transparent");
    this.fill(rect(x - r, y - r, r * 2, r * 2), g, amount);
  }
  symbol(name, x, y, size, color = this.t.text) {
    if (this.screen.kind === "hud") drawUIGlyph(this.c, name, x, y, size, "#000b", 3);
    return drawUIGlyph(this.c, name, x, y, size, color);
  }
  keycap(key, x, y, px, color) {
    const c = this.c;
    this.font(px, "mono");
    const w = Math.max(px * 1.44, c.measureText(key).width + px * 0.75), h = px * 1.38;
    c.save();
    c.strokeStyle = color;
    c.lineWidth = 1;
    c.beginPath();
    c.roundRect(x, y - h / 2, w, h, Math.min(3, h * 0.12));
    c.stroke();
    this.text(key, x + w / 2, y + 0.04 * px, px, color, w - 3, "center", "mono");
    c.restore();
    return w;
  }
  image(img, r, cover = true, alpha = 1, ax = 0.5, ay = 0.5) {
    if (!img || r.width <= 0 || r.height <= 0) return;
    const c = this.c;
    const source = img;
    const w = source.naturalWidth || source.videoWidth || source.displayWidth || Number(source.width);
    const h = source.naturalHeight || source.videoHeight || source.displayHeight || Number(source.height);
    if (!w || !h) return;
    const scale = cover ? Math.max(r.width / w, r.height / h) : Math.min(r.width / w, r.height / h);
    c.save();
    c.globalAlpha *= alpha;
    if (cover)
      c.drawImage(
        img,
        (w - r.width / scale) * ax,
        (h - r.height / scale) * ay,
        r.width / scale,
        r.height / scale,
        r.left,
        r.top,
        r.width,
        r.height
      );
    else
      c.drawImage(
        img,
        r.left + (r.width - w * scale) * ax,
        r.top + (r.height - h * scale) * ay,
        w * scale,
        h * scale
      );
    c.restore();
  }
};

// src/ui/system/reader.ts
var Reader = class {
  id = "";
  fingerprint = "";
  line = 0;
  max = 0;
  visible = 0;
  size = 1;
  drag;
  active = false;
  begin() {
    this.active = false;
  }
  reset() {
    this.drag = void 0;
    this.fingerprint = "";
    this.active = false;
  }
  draw(p, body, region, size, id, label) {
    if (!body || region.height < size * 0.94 || region.width < 1) return;
    const step = size * 1.49;
    const visible = Math.max(1, 1 + Math.floor((region.height - size) / step));
    p.font(size);
    const lines = wrapText(p.c, body, region.width);
    this.size = step;
    this.max = Math.max(0, lines.length - visible);
    this.visible = visible;
    const key = (p.screen.selected || "") + "\n" + body;
    if (this.fingerprint !== key) {
      this.line = 0;
      this.fingerprint = key;
      this.drag = void 0;
    }
    this.line = clamp(this.line, 0, this.max);
    for (let i = 0; i < Math.min(visible, lines.length); i++) {
      p.text(
        lines[this.line + i],
        region.left,
        region.top + size * 0.54 + step * i,
        size,
        p.t.text,
        region.width
      );
    }
    if (!this.max) return;
    this.id = id;
    this.active = true;
    p.s.add({ ...region, id, label, adjustable: true, clip: p.s.safeArea });
    p.layout.body = region;
    const x = right(region) + Math.min(p.margin * 0.5, 10);
    const len = Math.min(region.height, Math.max(10, region.height * visible / lines.length));
    const y = region.top + (region.height - len) * this.line / this.max;
    p.line(x, region.top, x, bottom(region), p.t.muted, 0.45);
    p.line(x, y, x, y + len, p.t.accent, 1, p.active(id) ? 3 : 1.6);
  }
  key(e, focused) {
    if (!this.active || this.id !== focused || e.ctrlKey || e.metaKey || e.altKey) return false;
    const d = {
      ArrowUp: -1,
      ArrowDown: 1,
      PageDown: Math.max(1, this.visible - 1),
      PageUp: -Math.max(1, this.visible - 1),
      Home: -this.max,
      End: this.max
    };
    const delta = d[e.code];
    if (!delta) return false;
    const next = clamp(this.line + delta, 0, this.max);
    if (next === this.line) return false;
    this.line = next;
    return true;
  }
  handle(e) {
    if (!this.active || e.id !== this.id) return false;
    const pointer = e.original?.pointerId;
    if (e.type === "down" && pointer !== void 0 && !this.drag)
      this.drag = { pointer, y: e.y, line: this.line };
    else if (this.drag && pointer === this.drag.pointer) {
      if (e.type === "move" || e.type === "up")
        this.line = clamp(this.drag.line + Math.round((this.drag.y - e.y) / this.size), 0, this.max);
      if (e.type === "cancel" || e.type === "up") this.drag = void 0;
    } else if (e.type === "adjust" || e.type === "scroll") {
      const delta = e.delta || 0;
      const amount = e.type === "adjust" ? delta : Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / this.size));
      this.line = clamp(this.line + amount, 0, this.max);
    }
    return true;
  }
};

// src/ui/system/navigation.ts
function rangeValue(row, value) {
  const step = row.step > 0 ? row.step : 1;
  const snapped = row.min + Math.round((value - row.min) / step) * step;
  return clamp(Number(snapped.toFixed(10)), row.min, row.max);
}
var Navigation = class {
  constructor(s, send, layout2) {
    this.s = s;
    this.send = send;
    this.layout = layout2;
  }
  s;
  send;
  layout;
  reader = new Reader();
  controls = /* @__PURE__ */ new Map();
  fingers = /* @__PURE__ */ new Map();
  scroll = 0;
  list;
  lastSelected = "";
  selected = "";
  page = "";
  cursor = "";
  lastHover = "";
  assignedBack = "";
  dragging;
  screen;
  reset() {
    this.scroll = 0;
    this.reader.reset();
    this.list = void 0;
    this.screen = void 0;
    this.page = this.cursor = this.lastHover = this.lastSelected = this.selected = "";
    this.dragging = void 0;
    this.controls.clear();
    this.fingers.clear();
    this.s.focus("");
  }
  begin(screen) {
    const key = screen.kind + "/" + (screen.page ?? "");
    if (key !== this.page) {
      this.reset();
      this.page = key;
    }
    this.controls.clear();
    this.reader.begin();
    this.screen = screen;
    this.list = void 0;
    if (!this.s.backId || this.s.backId === this.assignedBack) {
      this.assignedBack = screen.back?.id || "";
      this.s.backId = this.assignedBack;
    } else this.assignedBack = "";
    this.selected = screen.selected || "";
    if (this.s.hoverId !== this.lastHover) {
      this.cursor = this.lastHover = this.s.hoverId;
    }
    const options = screen.kind === "settings" ? screen.rows : screen.items;
    return this.cursor || this.s.focusId || this.selected || options?.find((r) => r.active && !r.disabled)?.id || options?.find((r) => !r.disabled)?.id || "";
  }
  register = (o, r, adjust = false, focus = true) => {
    this.controls.set(o.id, { option: o, rect: r });
    this.s.add({
      ...r,
      clip: this.s.safeArea,
      id: o.id,
      label: o.label,
      adjustable: adjust,
      disabled: o.disabled,
      focusable: focus
    });
  };
  setList(items, r, h) {
    const limit = items.length * h - r.height > 1e-5 ? items.length * h - r.height : 0;
    if (!Array.from(this.fingers.values()).some((f) => f.kind === "scroll"))
      this.scroll = Math.round(this.scroll / h) * h;
    this.list = { items, rect: r, row: h, limit };
    this.layout.list = r;
    if (this.lastSelected !== this.selected) {
      this.lastSelected = this.selected;
      this.reveal(this.selected);
    }
    this.scroll = clamp(this.scroll, 0, limit);
    return this.scroll;
  }
  reveal(id, pad = 0) {
    const l = this.list;
    if (!l) return;
    const i = l.items.findIndex((o) => o.id === id);
    if (i < 0) return;
    const top = i * l.row;
    const margin2 = Math.min(l.row * pad, Math.max(0, (l.rect.height - l.row) / 2));
    if (top < this.scroll + margin2) this.scroll = top - margin2;
    else if (top + l.row > this.scroll + l.rect.height - margin2)
      this.scroll = top + l.row - l.rect.height + margin2;
    this.scroll = clamp(this.scroll, 0, l.limit);
  }
  key(e) {
    if (this.reader.key(e, this.s.focusId)) return true;
    const l = this.list;
    if (!l || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return false;
    let i = l.items.findIndex((o) => o.id === this.s.focusId);
    const k = e.code;
    const dir = k === "PageDown" || k === "ArrowDown" ? 1 : k === "PageUp" || k === "ArrowUp" ? -1 : 0;
    if (k === "Home") i = 0;
    else if (k === "End") i = l.items.length - 1;
    else if (dir && i >= 0)
      i = clamp(
        i + dir * (k.startsWith("Page") ? Math.max(1, Math.floor(l.rect.height / l.row) - 1) : 1),
        0,
        l.items.length - 1
      );
    else return false;
    if (l.items[i]?.id === this.s.focusId && !k.startsWith("Page")) return false;
    while (l.items[i]?.disabled) i += dir || (k === "End" ? -1 : 1);
    if (!l.items[i]) return false;
    this.cursor = l.items[i].id;
    this.reveal(this.cursor);
    this.s.focus(this.cursor);
    return true;
  }
  handle(e) {
    if (this.reader.handle(e)) {
      if (e.type === "focus") this.cursor = e.id;
      return true;
    }
    const { s } = this;
    if (e.type === "scroll") {
      if (this.list && this.list.limit > 0 && containsPoint(this.list.rect, e.x, e.y)) {
        const d = e.delta || 0;
        const lines = Math.sign(d) * Math.max(1, Math.round(Math.abs(d) / this.list.row));
        this.scroll = clamp(this.scroll + lines * this.list.row, 0, this.list.limit);
        return true;
      }
      return false;
    }
    const pointer = e.original?.pointerId ?? -1;
    const f = this.fingers.get(pointer);
    const control = f?.control ?? this.controls.get(e.id);
    if (!control || control.option.disabled) return false;
    const { row, track, cell } = control;
    if (e.type === "focus") {
      this.cursor = e.id;
      if (e.source !== "pointer") this.reveal(e.id, 1);
      return true;
    }
    if (this.screen?.kind === "inventory" && this.screen.externalDrag && e.source === "pointer" && this.screen.items.some((o) => o.id === e.id))
      return false;
    if (e.type === "activate" || e.type === "adjust") {
      const offset = track && e.source === "pointer" && e.x >= track.left && e.x < midX(track) ? -1 : 1;
      if (row) this.adjust(row, e.delta ?? offset, e.source === "pointer");
      else if (e.type === "activate") this.send({ id: e.id });
      return true;
    }
    if (e.type === "down") {
      const list = !!(this.list?.limit && containsPoint(this.list.rect, e.x, e.y));
      const kind = row?.type === "range" && track && e.x >= track.left - 5 && e.x <= right(track) + 5 && !list ? "range" : "pending";
      const finger = {
        x: e.x,
        y: e.y,
        offset: this.scroll,
        list,
        kind,
        control
      };
      this.fingers.set(pointer, finger);
      if (kind === "range" && row && track) this.setRange(row, track, e.x, finger);
      return true;
    }
    if (!f) return false;
    if (e.type === "cancel" || e.type === "up") this.fingers.delete(pointer);
    if (e.type === "cancel") {
      if (f.kind === "drag") this.dragging = void 0;
      return true;
    }
    const dx = e.x - f.x, dy = e.y - f.y;
    if (f.kind === "pending" && Math.hypot(dx, dy) > 5) {
      if (f.list && Math.abs(dy) > Math.abs(dx)) f.kind = "scroll";
      else if (cell && !this.dragging) f.kind = "drag";
      else if (row?.type === "range" && track) f.kind = "range";
      if (f.kind !== "pending") s.suppressActivation(pointer);
    }
    if (f.kind === "scroll" && this.list) this.scroll = clamp(f.offset - dy, 0, this.list.limit);
    else if (row?.type === "range" && track && (f.kind === "range" || e.type === "up" && f.kind === "pending" && e.x >= track.left - 5)) {
      this.setRange(row, track, e.x, f);
    } else if (f.kind === "drag" && cell && this.layout.grid && this.screen?.kind === "inventory") {
      this.dragging = { item: cell, dx, dy };
      if (e.type === "up") {
        this.dragging = void 0;
        const grid = this.layout.grid;
        this.send({
          id: cell.id,
          drop: {
            x: cell.x + Math.round(dx * this.screen.columns / grid.width),
            y: cell.y + Math.round(dy * this.screen.rows / grid.height)
          }
        });
      }
    }
    return true;
  }
  setRange(row, track, x, finger) {
    if (row.type !== "range") return;
    const value = rangeValue(
      row,
      row.min + clamp((x - track.left) / Math.max(1, track.width), 0, 1) * (row.max - row.min)
    );
    if (value === (finger.lastValue ?? row.value)) return;
    finger.lastValue = value;
    this.send({ id: row.id, value });
  }
  adjust(row, d, pointer) {
    const id = row.id;
    if (row.type === "range") {
      if (!pointer) this.send({ id, value: rangeValue(row, row.value + d * row.step) });
    } else if (row.type === "toggle") this.send({ id, value: !row.value });
    else if (row.type === "choice") {
      const a = row.options, i = a.findIndex((o) => o.id === row.value);
      if (a.length) this.send({ id, value: a[(i + d + a.length) % a.length].id });
    } else this.send({ id });
  }
};

// src/ui/system/chrome.ts
function backdrop(p) {
  const { screen: q, s, c, t } = p;
  const r = rect(0, 0, s.width, s.height);
  if (q.transparent || q.kind === "hud") return;
  p.fill(r, t.background);
  if (q.background) p.image(q.background, r, true, 1, q.kind === "title" ? 0.63 : 0.5);
  else {
    p.spot(r.width * 0.78, r.height * 0.5, r.width * 0.65, t.muted, 0.08);
    p.spot(r.width * 0.18, r.height * 0.84, r.height * 0.7, t.accent, 0.04);
  }
  if (q.kind === "title") {
    const g = c.createLinearGradient(0, 0, r.width, 0);
    g.addColorStop(0, t.background);
    g.addColorStop(p.narrow ? 0.56 : 0.26, t.background);
    g.addColorStop(p.narrow ? 1 : 0.72, "transparent");
    p.fill(r, g, p.narrow ? 0.67 : t.contrast ? 0.87 : 0.42);
    const floor = c.createLinearGradient(0, r.height * 0.71, 0, r.height);
    floor.addColorStop(0, "transparent");
    floor.addColorStop(1, t.background);
    p.fill(r, floor, 0.82);
  } else {
    const g = c.createRadialGradient(
      r.width * 0.66,
      r.height * 0.49,
      3,
      r.width * 0.5,
      r.height * 0.41,
      Math.max(r.width * 0.67, r.height * 0.84)
    );
    g.addColorStop(0, "transparent");
    g.addColorStop(0.78, t.background);
    g.addColorStop(1, t.background);
    p.fill(r, g, 0.75);
    if (q.background) p.fill(r, t.background, t.contrast ? 0.85 : 0.53);
  }
}
function horizontal(p, list, r, mode = "action", align = "center") {
  if (!list.length || r.width < 1) return;
  const { t, c, small } = p;
  const tab = mode === "tab";
  let px = Math.min(
    r.height * 0.48,
    mode === "foot" ? Math.max(small, p.body * 0.81) : p.body * (tab ? 1.09 : 1)
  );
  p.font(px);
  const measure = (o) => {
    const glyph = o.icon ? px * 1.6 : 0;
    const hint = p.shortcut(o);
    const key = hint ? Math.max(px * 1.5, hint.length * small * 0.61 + small * 0.8) + px * 0.6 : 0;
    return Math.max(44, c.measureText(o.label).width + glyph + key + px * (tab ? 3 : 2.2));
  };
  const wanted = list.map(measure), total = wanted.reduce((a, b) => a + b, 0);
  const narrow = total > r.width;
  const hideKeys = narrow && total > r.width * 1.08;
  const hideIcons = narrow && r.width / list.length < px * 3.75;
  const widths = narrow ? list.map((_, i) => {
    const limit = Math.min(49, r.width / list.length);
    return limit + Math.max(0, r.width - limit * list.length) * wanted[i] / total;
  }) : wanted;
  let x = r.left + (r.width - Math.min(total, r.width)) * (align === "right" ? 1 : align === "center" ? 0.5 : 0);
  for (const [i, o] of list.entries()) {
    let w = widths[i];
    const b = rect(x, r.top, w, r.height), focus = p.active(o.id), pressed = p.s.pressed(o.id);
    p.register(o, b);
    const selected = focus || o.active, color = o.disabled ? t.muted : selected ? t.accent : o.warning ? t.warning : t.text;
    const y = midY(b) + (pressed ? 2 : 0);
    c.save();
    if (o.disabled) c.globalAlpha *= 0.52;
    const hint = hideKeys ? "" : p.shortcut(o) ?? "";
    const icon = o.icon && !hideIcons ? o.icon : "";
    let size = px;
    if (narrow)
      size = Math.max(
        12,
        Math.min(
          px,
          (w - 8) / Math.max(1, Array.from(o.label).length * (/[^ -~]/.test(o.label) ? 1 : 0.57) + (icon ? 1.5 : 0))
        )
      );
    p.font(size);
    const textWidth = c.measureText(o.label).width;
    p.font(small * 0.91, "mono");
    const keyWidth = hint ? Math.max(small * 1.35, c.measureText(hint).width + small * 0.7) + size * 0.48 : 0;
    const glyphWidth = icon ? size * 1.49 : 0;
    const available = Math.max(1, w - 5 - keyWidth - glyphWidth);
    let start = midX(b) - (Math.min(textWidth, available) + keyWidth + glyphWidth) * 0.5;
    if (hint) p.keycap(hint, start, y, small * 0.91, color);
    start += keyWidth;
    if (icon) p.symbol(icon, start + size * 0.54, y, size * 1.1, color);
    p.text(o.label, start + glyphWidth, y, size, color, available, "left", "font", tab ? 0.06 : 0);
    if (selected && !o.disabled) {
      p.beam(x + w * 0.05, y + Math.min(r.height * 0.36, size * 0.96), w * 0.9, focus ? 1 : 0.72, 0.5);
      if (tab && o.active) p.diamond(midX(b), y + Math.min(r.height * 0.36, size * 0.96), 4.5, t.accent);
    }
    c.restore();
    x += w;
  }
}
function header(p) {
  const { screen: q, t, bounds: r, area: a, head, compact, narrow } = p;
  const tabs = q.tabs || [];
  const band = head - (narrow && tabs.length ? 40 : 0);
  const px = Math.min(band * (q.eyebrow ? 0.47 : 0.53), p.display);
  const y = r.top + band * (q.eyebrow ? 0.62 : 0.51);
  const cap = tabs.length && !narrow ? Math.max(a.width * 0.27, p.display * 3) : q.status ? a.width * 0.64 : a.width;
  if (q.eyebrow)
    p.text(
      q.eyebrow,
      a.left,
      r.top + band * 0.245,
      Math.min(p.small, band * 0.21),
      t.text,
      cap,
      "left",
      "mono",
      0.32
    );
  const w = p.text(q.title, a.left, y, px, t.text, cap, "left", "display", t.tracking);
  if (q.status)
    p.text(
      q.status,
      right(a),
      r.top + band * 0.47,
      p.body * 0.87,
      t.text,
      a.width * (tabs.length && !narrow ? 0.23 : 0.34),
      "right",
      "mono",
      0.05
    );
  if (tabs.length) {
    const x = narrow ? a.left : a.left + Math.max(a.width * 0.2, Math.min(cap, w) + p.body * 2);
    const end = right(a) - (q.status && !narrow ? a.width * 0.235 : 0);
    horizontal(
      p,
      tabs,
      rect(
        x,
        narrow ? r.top + band : y - Math.max(p.input === "touch" ? 42 : 32, Math.min(band * 0.46, 86 * p.k)) * 0.5,
        end - x,
        narrow ? 44 : Math.max(p.input === "touch" ? 42 : 32, Math.min(band * 0.46, 86 * p.k))
      ),
      "tab",
      "right"
    );
  }
  p.beam(a.left - p.margin * 0.5, a.top - (compact ? 1 : 4), a.width + p.margin, 0.33, 0.3, t.text);
}
function footer(p) {
  const { screen: q, t, area: a, foot, compact } = p;
  const items = q.footer || [];
  if (!items.length && !q.back) return;
  const y = bottom(a);
  const reserved = q.back ? clamp(p.label * 6.3, Math.min(82, a.width * 0.3), items.length ? Math.max(74, a.width * 0.25) : a.width) : 0;
  if (q.kind !== "title" && q.kind !== "inspect" && q.kind !== "dialog" && q.kind !== "error")
    p.beam(a.left, y + 3, a.width, 0.21, 0.59, t.muted);
  const h = Math.min(foot - 2, Math.max(44, p.k * 63)), cy = y + foot * (compact ? 0.49 : 0.46);
  const offset = q.kind === "title" && q.status ? p.narrow ? 0 : a.width * 0.38 : 0;
  horizontal(
    p,
    items,
    rect(a.left + offset - 7, cy - h / 2, a.width - reserved - offset + 7, h),
    "foot",
    q.kind === "title" ? "right" : "left"
  );
  if (q.back) horizontal(p, [q.back], rect(right(a) - reserved, cy - h / 2, reserved + 5, h), "foot", "right");
}

// src/ui/system/lists.ts
function listRows(p, n, items, r, h, paint) {
  if (!items.length || !r.height || h <= 0) return;
  if (items.length * h > r.height) h = r.height / Math.max(1, Math.floor(r.height / h + 1e-6));
  const offset = n.setList(items, r, h);
  const first = clamp(Math.floor(offset / h + 1e-6), 0, items.length - 1), last = Math.min(items.length, Math.ceil((offset + r.height) / h - 1e-6));
  p.s.clip(r, () => {
    for (let i = first; i < last; i++) {
      const box = rect(r.left, r.top + i * h - offset, r.width, h);
      p.c.save();
      if (items[i].disabled) p.c.globalAlpha *= 0.48;
      paint(items[i], box, i);
      p.c.restore();
    }
  });
  if (n.list?.limit) {
    const x = right(r) + Math.max(4, p.k * 9), length = Math.min(r.height, Math.max(16, r.height * r.height / (r.height + n.list.limit)));
    const y = r.top + (r.height - length) * offset / n.list.limit;
    p.line(x, r.top, x, bottom(r), p.t.muted, 0.3);
    p.line(x, y, x, y + length, p.t.accent, 0.9, 2);
  }
}
function optionRow(p, o, b, i, mode) {
  const { t, k, c } = p;
  const focus = p.active(o.id), on = !o.disabled && (focus || o.active || o.id === p.screen.selected);
  const px = Math.min(mode === "journal" ? p.body * 1.07 : p.label * 1.072, b.height * 0.49);
  const pad = Math.max(9, px * 0.64), left = b.left + pad;
  const down = p.s.pressed(o.id);
  const color = on ? t.accent : o.warning ? t.warning : t.text;
  const y = midY(b) + (down ? 2 : 0);
  p.register(o, b);
  if (on) {
    const strength = focus ? 1 : 0.65;
    p.beam(
      b.left,
      midY(b) + (o.detail ? b.height * 0.427 : Math.min(px * 0.79, b.height * 0.39)),
      b.width,
      strength,
      0.41 + (t.reducedMotion ? 0 : Math.sin(p.time * 1.7) * 0.04)
    );
    p.spot(left, y, px, t.accent, down ? 0.4 : 0.14);
    p.diamond(left, y, Math.max(5, k * 8), t.accent, !focus);
    if (down) p.fill(rect(b.left, midY(b) - px * 0.7, b.width * 0.62, px * 1.4), t.accent, 0.07);
  }
  let x = left + Math.max(15, px * 1.05);
  const index = o.index ?? idx(i);
  if (index) {
    p.text(
      index,
      x,
      y,
      Math.min(px * 0.73, p.small),
      on ? t.accent : t.muted,
      px * 1.58,
      "left",
      "mono",
      0.12
    );
    x += px * 1.84;
  }
  if (mode === "journal") {
    p.line(x - px * 0.36, y - px * 0.45, x - px * 0.36, y + px * 0.45, color, 0.46);
    x += px * 0.56;
  }
  if (o.image) {
    const h = b.height * 0.655, w = Math.min(b.width * 0.24, h * 1.79);
    p.image(o.image, rect(x, y - h / 2, w, h));
    x += w + pad;
  } else if (o.icon) {
    p.symbol(o.icon, x + px * 0.5, y, px, color);
    x += px * 1.56;
  }
  const margin2 = mode === "menu" ? Math.min(50, b.width * 0.076) : p.small;
  if (focus && !t.reducedMotion) x += Math.min(3, k * 3);
  let avail = right(b) - x - margin2;
  if (o.completed) {
    p.symbol("check", right(b) - margin2 - px * 0.5, y, px * 0.82, t.accent);
    avail -= px * 1.3;
  }
  if (o.hint && avail > px * 6) {
    const rightWidth = Math.min(avail * 0.37, p.small * o.hint.length);
    p.text(o.hint, x + avail, y, p.small, t.muted, rightWidth, "right", "mono");
    avail -= rightWidth + p.small;
  }
  if (o.detail && b.height > px * 1.67) {
    p.text(o.label, x, y - px * 0.4, px * 0.89, color, avail, "left", "font", 0.045);
    p.text(o.detail, x, y + px * 0.52, Math.min(px * 0.61, p.small), on ? t.text : t.muted, avail);
  } else {
    c.shadowColor = "#000";
    c.shadowBlur = 5;
    p.text(o.label, x, y, px, color, avail, "left", mode === "journal" ? "display" : "font", 0.083);
  }
}
function menu(p, n, q) {
  const { area: a, bounds: r, narrow, compact, t, k } = p;
  const title = q.kind === "title", saves = q.kind === "saves", items = q.items || [];
  const pad = title && !narrow ? r.width * 0.034 : 0;
  const left = a.left + pad;
  let start = a.top;
  if (title) {
    const x = left, y2 = r.top + r.height * (narrow ? 0.175 : 0.17);
    const fs = Math.min(r.height * 0.091, r.width * (narrow ? 0.103 : 0.058));
    const w = p.text(
      q.title,
      x,
      y2,
      fs,
      t.text,
      a.width * (narrow ? 0.9 : 0.62),
      "left",
      "display",
      t.tracking * 1.6,
      500
    );
    if (q.emblem) p.image(q.emblem, rect(x + w + fs * 0.34, y2 - fs * 0.5, fs * 1.4, fs), false);
    p.text(
      q.eyebrow,
      x + 1,
      y2 + fs * 0.81,
      Math.max(11, fs * 0.245),
      t.text,
      a.width * (narrow ? 1 : 0.6),
      "left",
      "display",
      0.62
    );
    if (q.subtitle) p.text(q.subtitle, x, y2 + fs * 1.56, p.small, t.muted, a.width * 0.8);
    if (q.status)
      p.text(
        q.status,
        a.left,
        narrow && q.footer?.length ? r.top + 2 * p.small : bottom(a) + p.foot * 0.46,
        p.small,
        t.text,
        a.width * (narrow ? 0.58 : 0.36),
        "left",
        "mono",
        0.145
      );
    start = r.top + r.height * (narrow ? 0.39 : 0.34);
  } else header(p);
  const showDetail = !!(q.body || q.image || q.subtitle) && !title;
  const reserve = showDetail && narrow ? Math.min(125, a.height * 0.25) : 0;
  const topY = start + (saves ? 0.07 : !title ? 0.082 : 0) * a.height;
  const height = bottom(a) - topY - reserve;
  const width = narrow ? a.width : saves && !showDetail ? a.width * 0.86 : title ? a.width * 0.461 : a.width * (showDetail ? 0.474 : 0.61);
  const idealH = clamp(
    r.height * (saves ? 0.147 : title ? 0.082 : 0.091),
    compact ? 36 : 46,
    k * (saves ? 130 : 88)
  );
  const h = Math.max(compact ? 35 : 44, Math.min(idealH, height / Math.max(1, items.length)));
  const y = topY + (!title ? Math.max(0, (height - h * items.length) * 0.23) : 0);
  const inset = Math.min(p.margin + pad, p.label * 0.9);
  const box = rect(
    left - inset,
    y,
    Math.min(a.width + inset, width + inset),
    Math.min(h * items.length, bottom(a) - y - reserve)
  );
  listRows(p, n, items, box, h, (o, b, i) => optionRow(p, o, b, i, saves ? "save" : "menu"));
  if (showDetail) {
    const d = narrow ? rect(a.left, bottom(a) - reserve + 6, a.width, reserve - 6) : rect(a.left + a.width * 0.627, a.top + a.height * 0.145, a.width * 0.36, a.height * 0.755);
    let y2 = d.top;
    if (!narrow && q.image) {
      const height2 = d.height * 0.42;
      p.image(q.image, rect(d.left, d.top, d.width, height2));
      y2 += height2 + p.body;
    } else if (!narrow) y2 += d.height * 0.236;
    if (q.subtitle) {
      p.diamond(d.left + p.small * 0.4, y2 + p.small * 0.5, p.small * 0.54, t.accent, true);
      p.text(
        q.subtitle,
        d.left + p.small * 1.7,
        y2 + p.small * 0.5,
        p.small,
        t.accent,
        d.width - p.small * 2,
        "left",
        "font",
        0.14
      );
      y2 += p.small * 1.8;
    }
    const [subject, ...rest] = (q.body || "").split("\n");
    const fs = narrow ? p.body * 1.14 : p.label * 1.4;
    p.text(subject, d.left, y2 + fs * 0.54, fs, t.text, d.width, "left", "display", 0.06);
    y2 += fs * 1.66;
    p.paragraph(rest.join("\n"), rect(d.left, y2, d.width, bottom(d) - y2), p.body * 0.89, t.text);
  }
}
function dialog(p, q) {
  const { bounds: r, t, area: a } = p;
  const cx = midX(r), width = Math.min(a.width, Math.max(r.width * 0.46, 640 * p.k));
  const fs = Math.min(p.display * 0.84, width * 0.116);
  const y = r.top + r.height * 0.38;
  const color = q.kind === "error" ? t.warning : t.accent;
  if (q.eyebrow) p.text(q.eyebrow, cx, y - fs * 1.14, p.small, color, width, "center", "mono", 0.28);
  p.text(q.title, cx, y, fs, t.text, width, "center", "display", t.tracking);
  const message = rect(
    cx - width * 0.48,
    y + fs * 0.95,
    width * 0.96,
    Math.max(0, bottom(a) - y - fs * 1.07 - 64 * p.k)
  );
  const h = p.paragraph(q.subtitle, message, p.body, t.text, true);
  const band = message.top + h + Math.min(32 * p.k, r.height * 0.049);
  if (q.kind === "loading" && q.progress != null) {
    const start = cx - width * 0.36;
    p.line(start, band, cx + width * 0.36, band, t.muted, 0.38);
    p.beam(start, band, width * 0.72 * clamp(q.progress, 0, 1), 1, 0.88);
  } else p.beam(cx - width * 0.5, band, width, 0.86, 0.5, color);
  const items = q.items || [];
  horizontal(p, items, rect(cx - width / 2, band + p.small * 0.5, width, Math.max(44, 72 * p.k)));
}

// src/ui/system/settings.ts
function diagram(p, r, icon, ratio) {
  const { c, t } = p, x = midX(r), y = midY(r);
  const scale = Math.min(r.width / 440, r.height / 302);
  if (scale <= 0) return;
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  p.spot(-42, -16, 182, t.muted, 0.08);
  p.beam(-214, 0, 428, 0.36, 0.23, t.text);
  if (icon === "sound") {
    for (let m = 0; m < 6; m++) {
      c.strokeStyle = m === 0 ? t.accent : t.muted;
      c.globalAlpha = m ? 0.17 : 0.9;
      c.lineWidth = m ? 1 : 1.55;
      c.beginPath();
      const a = p.time * 0.43;
      for (let i = -190; i <= 190; i++) {
        const v = i / 190;
        c.lineTo(
          i,
          Math.pow(1 - v * v, 2) * (Math.sin(i * 0.067 + a + m * 0.47) + 0.56 * Math.cos(i * 0.12 - a) + 0.23 * Math.sin(i * 0.19)) * 58 * (0.3 + 0.86 * ratio)
        );
      }
      c.stroke();
    }
  } else if (icon === "camera") {
    for (let i = 6; i >= 0; i--) {
      const position = [-104, -79, -31, 4, 42, 98, 139][i];
      const height = [131, 126, 121, 109, 94, 62, 43][i];
      const w = height * [0.36, 0.36, 0.25, 0.36, 0.41, 0.28, 0.35][i];
      const v = position + (ratio - 0.5) * 16 * (i - 3) / 3;
      const g = c.createLinearGradient(v - w, -height * 0.4, v + w, height * 0.55);
      g.addColorStop(0, "#fff8d21f");
      g.addColorStop(0.29, "#72829313");
      g.addColorStop(0.65, "#04070b45");
      g.addColorStop(1, "#d1e7fb16");
      c.beginPath();
      c.ellipse(v, 0, w, height, 0.035, 0, Math.PI * 2);
      c.fillStyle = g;
      c.fill();
      c.strokeStyle = t.muted;
      c.globalAlpha = i === 0 ? 0.79 : 0.26;
      c.lineWidth = 1;
      c.stroke();
      c.globalAlpha = 1;
      if (i === 0 || i === 4) {
        c.beginPath();
        c.ellipse(v + 4, 0, w - 2, height - 2, 0.035, Math.PI * 0.66, Math.PI * 1.43);
        c.strokeStyle = t.text;
        c.globalAlpha = 0.45;
        c.stroke();
        c.globalAlpha = 1;
        p.spot(v - w, -height * 0.18, 22, t.text, 0.42);
        p.spot(v - w, -height * 0.18, 7, t.text, 0.95);
      }
    }
    p.diamond(191, 0, 7, t.text, true);
  } else {
    const target = icon === "controls";
    const glow = ratio * 32;
    for (let i = 0; i < 4; i++) {
      const r2 = 61 + i * 19.5 + i * glow * 0.23;
      c.lineWidth = 1;
      c.strokeStyle = t.muted;
      c.globalAlpha = 0.36 - i * 0.05;
      c.beginPath();
      if (target) c.arc(0, 0, r2, 0, Math.PI * 2);
      else c.rect(-1.34 * r2, -0.775 * r2, r2 * 2.68, r2 * 1.55);
      c.stroke();
    }
    c.globalAlpha = 1;
    for (let i = 0; i < (target ? 60 : 31); i++) {
      if (target) {
        c.rotate(Math.PI / 30);
        p.line(0, 104, 0, 104 + (i % 5 === 0 ? 12 : 5), i < ratio * 60 ? t.accent : t.muted, 0.63);
      } else {
        const x2 = -147 + 9.8 * i;
        p.line(x2, 65, x2 + 5, 65, t.muted, 0.55);
        p.line(x2, -65, x2 + 5, -65, t.muted, 0.55);
      }
    }
    p.symbol(icon || "display", 0, 0, 56, t.text);
    p.spot(0, 0, 45, t.text, 0.14);
  }
  c.restore();
}
function setting(p, n, row, r, i) {
  const { t, k, narrow } = p;
  const selected = p.active(row.id) || !!row.active;
  const color = selected ? t.accent : t.text;
  let px = Math.min(p.label * 1.02, r.height * 0.45);
  if (narrow) px = Math.min(px, r.width * 0.05);
  const cy = midY(r) + (p.s.pressed(row.id) ? 1.5 : 0);
  const pad = px * 0.69;
  const left = r.left + pad + (narrow ? 0 : 2.09 * px);
  const x = right(r) - pad, w = r.width * (narrow ? 0.47 : 0.49);
  const track = rect(x - w, cy - r.height * 0.5, w, r.height);
  const adjustable = ["range", "toggle", "choice"].includes(row.type);
  p.register(row, r, adjustable);
  const control = n.controls.get(row.id);
  control.row = row;
  control.track = track;
  if (selected) {
    p.beam(r.left, midY(r) + Math.min(r.height * 0.39, px * 0.91), r.width);
    p.spot(r.left + r.width * 0.27, midY(r), px * 2.05, t.accent, 0.062);
    if (narrow) p.diamond(r.left + 4, midY(r), 5);
  }
  if (!narrow)
    p.text(
      row.index ?? idx(i),
      r.left + pad,
      cy,
      p.small,
      selected ? t.accent : t.muted,
      1.55 * px,
      "left",
      "mono",
      0.09
    );
  p.text(row.label, left, cy, px, color, track.left - left - px * 0.46, "left", "font", 0.045);
  if (row.type === "range") {
    const v = row.format ? row.format(row.value) : String(row.value) + (row.unit || "");
    p.font(px * 0.83, "mono");
    const labelWidth = Math.min(w * 0.48, Math.max(px * 2.3, p.c.measureText(v).width + px * 0.33));
    const lineWidth = track.width - labelWidth - px * 0.65;
    const m = clamp((row.value - row.min) / (row.max - row.min || 1), 0, 1);
    const u = track.left + m * lineWidth;
    track.width = lineWidth;
    p.line(track.left, cy, track.left + lineWidth, cy, t.muted, 0.46, 1.4);
    p.line(track.left, cy, u, cy, color, 0.92, 1.6);
    if (selected) p.spot(u, cy, px, t.accent, 0.24);
    p.diamond(u, cy, px * 0.325, color);
    p.text(v, x, cy, px * 0.87, color, labelWidth, "right", "mono");
  } else if (row.type === "choice" || row.type === "toggle") {
    const title = row.type === "choice" ? row.options.find((o) => o.id === row.value)?.label ?? row.value : row.labels?.[row.value ? 1 : 0] ?? (row.value ? "I" : "O");
    const width = Math.min(w, Math.max(px * 6.76, p.body * (title.length + 3)));
    p.symbol("left", x - width + px * 0.4, cy, px * 0.88, color);
    p.symbol("right", x - px * 0.35, cy, px * 0.88, color);
    p.text(title, x - width * 0.5, cy, px * 0.9, color, width - 2 * px, "center", "font", 0.05);
    track.left = x - width;
    track.width = width;
  } else if (row.type === "binding") {
    const size = Math.min(px * 0.76, p.body);
    if (row.listening) {
      p.text(row.value, x, cy, size, t.accent, w, "right", "mono", 0.05);
    } else {
      p.font(size, "mono");
      const len = p.c.measureText(row.value).width;
      if (len + size < w) p.keycap(row.value, x - Math.max(size * 1.44, len + size * 0.75), cy, size, color);
      else p.text(row.value, x, cy, size, color, w, "right", "mono");
    }
    if (row.hint && w > px * 5) p.text(row.hint, track.left, cy, p.small, t.muted, Math.max(0, w * 0.53));
  } else {
    if (row.value) p.text(row.value, x - px, cy, px * 0.89, color, w - px, "right");
    p.symbol("right", x - px * 0.33, cy, px * 0.89, color);
  }
}
function settings(p, n, q) {
  header(p);
  const { area: a, narrow, compact, k, body, t } = p, rows = q.rows;
  const active = rows.find((o) => o.id === p.hot) ?? rows.find((o) => o.id === q.selected) ?? rows[0];
  const icon = q.tabs?.find((o) => o.active)?.icon || "display";
  const inset = Math.min(k * 20, a.width * 0.03);
  const band = compact ? 5 : Math.max(8, a.height * 0.064);
  const reserve = narrow && rows.some((row) => row.detail) ? clamp(body * 3.35, 40, a.height * 0.24) : 0;
  const h = a.height - band * 1.45 - reserve;
  const rowHeight = clamp(
    h / Math.max(1, rows.length),
    compact ? 39 : Math.max(45, p.body * 2.22),
    Math.max(52, 80 * k)
  );
  const total = Math.min(h, rowHeight * rows.length);
  const r = rect(
    a.left - inset,
    a.top + band + (h - total) * 0.39,
    narrow ? a.width + inset : a.width * 0.568,
    total
  );
  listRows(p, n, rows, r, rowHeight, (_, b, i) => setting(p, n, rows[i], b, i));
  if (!active) return;
  const detail = active.detail || q.subtitle;
  if (!narrow) {
    const d = rect(a.left + a.width * 0.659, a.top + a.height * 0.103, a.width * 0.335, a.height * 0.817);
    const diagramBox = rect(d.left, d.top, d.width, d.height * 0.655);
    const ratio = active.type === "range" ? clamp((active.value - active.min) / (active.max - active.min || 1), 0, 1) : 0.58;
    if (active.image || q.image) p.image(active.image || q.image, diagramBox, false);
    else diagram(p, diagramBox, icon, ratio);
    const y = bottom(diagramBox) + p.small * 0.71;
    p.paragraph(detail, rect(d.left, y, d.width, bottom(a) - y), p.body * 0.96, t.text);
  } else if (reserve)
    p.paragraph(detail, rect(a.left, bottom(a) - reserve + 6, a.width, reserve - 6), p.body * 0.93, t.muted);
}

// src/ui/system/inventory.ts
function brackets(p, r, valid) {
  const color = valid ? p.t.accent : p.t.warning;
  const length = Math.min(r.width * 0.3, r.height * 0.3, p.k * 25);
  p.fill(r, color, 0.065);
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      const x = midX(r) + i * (r.width / 2 - 1), y = midY(r) + j * (r.height / 2 - 1);
      p.line(x, y, x - i * length, y, color, 1, 2);
      p.line(x, y, x, y - j * length, color, 1, 2);
      p.spot(x, y, length * 0.93, color, 0.18);
    }
}
function thumbnail(p, o, b) {
  if (!o.image) return;
  const c = p.c;
  c.save();
  c.translate(midX(b), midY(b));
  if (o.rotated) c.rotate(Math.PI / 2);
  const w = (o.rotated ? b.height : b.width) * 0.92, h = (o.rotated ? b.width : b.height) * 0.92;
  c.shadowColor = "#0009";
  c.shadowBlur = 8;
  c.shadowOffsetY = 4;
  p.image(o.image, rect(-w * 0.5, -h * 0.5, w, h), false);
  c.restore();
}
function inventory(p, n, q) {
  header(p);
  const { c, t, area: a, narrow, compact } = p;
  const cols = q.columns, rows = q.rows;
  if (!(cols >= 1 && rows >= 1 && cols <= 256 && rows <= 256)) return;
  const scale = Math.min(
    (narrow ? a.width : a.width * 0.635) / cols,
    a.height * (narrow ? 0.51 : 0.91) / rows
  );
  const w = scale * cols, h = scale * rows;
  const b = rect(
    a.left + ((narrow ? a.width : a.width * 0.635) - w) * 0.5,
    narrow ? a.top + a.height * 0.032 : midY(a) - h * 0.5,
    w,
    h
  );
  p.layout.grid = b;
  const box = (o) => rect(b.left + scale * o.x, b.top + scale * o.y, o.w * scale, o.h * scale);
  const occluded = (x2, y2) => q.items.some((o) => x2 > o.x && x2 < o.x + o.w && y2 > o.y && y2 < o.y + o.h);
  const ink = t.muted;
  const opacity = t.contrast ? 0.68 : 0.24;
  for (let i = 0; i <= cols; i++)
    for (let j = 0; j <= rows; j++) {
      const x2 = b.left + scale * i, y2 = b.top + scale * j;
      if (j !== rows && !occluded(i, j + 0.5)) p.line(x2, y2, x2, y2 + scale, ink, opacity);
      if (i !== cols && !occluded(i + 0.5, j)) p.line(x2, y2, x2 + scale, y2, ink, opacity);
      if (occluded(i, j)) continue;
      const len = Math.min(4 * p.k, scale * 0.041);
      p.line(x2 - len, y2, x2 + len, y2, ink, 0.65);
      p.line(x2, y2 - len, x2, y2 + len, ink, 0.65);
    }
  const current = q.items.find((o) => o.id === q.selected) ?? q.items[0];
  for (const o of q.items) {
    const r = box(o);
    p.register(o, r);
    if (!q.externalDrag) n.controls.get(o.id).cell = o;
    const focus = p.active(o.id);
    if (o.id === current?.id && !q.target && !n.dragging) brackets(p, r, true);
    else if (focus || o.active) p.fill(r, t.text, 0.09);
    if (n.dragging?.item.id !== o.id) {
      if (o.image) thumbnail(p, o, r);
      else if (!q.transparent) {
        if (o.icon) p.symbol(o.icon, midX(r), midY(r) - scale * 0.1, scale * 0.37, focus ? t.accent : t.text);
        p.text(
          o.label,
          midX(r),
          midY(r) + (o.icon ? scale * 0.25 : 0),
          Math.min(scale * 0.243, p.body),
          t.text,
          r.width - 6,
          "center"
        );
      }
    }
  }
  if (q.target) brackets(p, box(q.target), q.target.valid);
  if (n.dragging) {
    const { item, dx, dy } = n.dragging;
    const dest = {
      ...item,
      x: item.x + Math.round(dx / scale),
      y: item.y + Math.round(dy / scale)
    };
    const valid = dest.x >= 0 && dest.y >= 0 && dest.x + item.w <= cols && dest.y + item.h <= rows && !q.items.some(
      (o) => o.id !== item.id && o.x < dest.x + item.w && o.x + o.w > dest.x && o.y < dest.y + item.h && o.y + o.h > dest.y
    );
    brackets(p, box(dest), valid);
    const r = box(item);
    r.left += dx;
    r.top += dy;
    if (item.image) thumbnail(p, item, r);
    else p.text(item.label, midX(r), midY(r), p.body, t.text, r.width, "center");
  }
  if (!current) return;
  const d = narrow ? rect(a.left, bottom(b) + a.height * 0.028, a.width, bottom(a) - bottom(b) - a.height * 0.028) : rect(a.left + a.width * 0.685, a.top + a.height * 0.043, a.width * 0.315, a.height * 0.94);
  const line = q.actions?.length ? Math.max(43, p.body * 2.35) : 0;
  const statsHeight = q.stats?.length ? Math.max(19, p.small * 1.97) : 0;
  const py = bottom(d) - line - statsHeight;
  const narrowHeight = Math.min(py - d.top, d.width * 0.39);
  const narrowStart = d.top + Math.max(0, (py - d.top - narrowHeight) * 0.365);
  const preview = narrow ? rect(d.left, narrowStart, d.width * 0.34, narrowHeight) : rect(d.left, d.top, d.width, clamp(py - d.top - p.body * 6, 0, (py - d.top) * 0.56));
  p.layout.preview = preview;
  const image = q.preview || current.image;
  if (image) {
    c.save();
    c.translate(midX(preview), midY(preview));
    c.rotate(-0.14);
    p.image(
      image,
      rect(-preview.width * 0.456, -preview.height * 0.44, preview.width * 0.912, preview.height * 0.88),
      false
    );
    c.restore();
  }
  const x = narrow ? right(preview) + p.small : d.left;
  const y = narrow ? narrowStart + clamp((preview.height - p.body * (current.detail ? 5 : 2)) * 0.34, 0, p.body * 1.6) : bottom(preview) + p.body * 0.45;
  const width = right(d) - x, fs = narrow ? p.label * 1.27 : Math.min(p.display * 0.71, p.label * 1.7);
  p.text(current.label, x, y + fs * 0.5, fs, t.text, width, "left", "display", t.tracking);
  p.diamond(x + 4, y + fs * 1.38, Math.max(5, p.k * 7));
  p.beam(x, y + fs * 1.38, width, 0.65, 0.16);
  p.paragraph(
    current.detail,
    rect(x, y + fs * 1.82, width, py - y - fs * 1.82),
    p.body * 0.94,
    t.text,
    false,
    1.46
  );
  if (q.stats?.length) {
    const width2 = d.width / q.stats.length;
    for (const [i, stat] of q.stats.entries())
      p.text(
        stat.label + " " + stat.value,
        d.left + width2 * (i + 0.5),
        py + statsHeight * 0.45,
        p.small * 0.93,
        t.muted,
        width2 - 4,
        "center"
      );
  }
  if (q.actions)
    horizontal(p, q.actions, rect(d.left - 5, bottom(d) - line, d.width + 10, line), "action", "left");
}
function inspect(p, q) {
  const { bounds: r, t, area: a, narrow, c } = p;
  const fs = Math.min(p.display * 0.79, q.title.length > 12 ? a.width * 0.053 : p.display);
  const top = r.top + p.head * 0.56;
  p.text(q.title, a.left, top, fs, t.text, a.width * (narrow ? 0.72 : 0.5), "left", "display", t.tracking);
  p.text(q.eyebrow, a.left, top - fs * 0.91, p.small, t.text, a.width * 0.53, "left", "mono", 0.27);
  p.text(q.status, right(a), top, p.small, t.muted, a.width * 0.27, "right", "mono", 0.05);
  p.diamond(a.left + 4, top + fs * 0.83, p.small * 0.36);
  p.beam(a.left, top + fs * 0.83, a.width * (narrow ? 0.77 : 0.46), 0.85, 0.24);
  const b = rect(a.left, a.top, a.width, a.height - (q.subtitle ? Math.max(39, p.body * 2.6) : 0));
  p.layout.specimen = b;
  if (q.gesture) p.s.add({ ...q.gesture, ...b, focusable: false });
  c.save();
  c.translate(midX(b), midY(b));
  const distance = Math.min(b.width * 0.47, b.height * 0.825);
  for (const d of [-1, 1]) {
    c.save();
    if (d < 0) c.rotate(Math.PI);
    const v = p.time * 0.52, a2 = 0.12 + Math.sin(v) * 0.048;
    c.beginPath();
    c.arc(0, 0, distance, a2 - 0.32, a2 + 0.32);
    c.strokeStyle = t.muted;
    c.globalAlpha = 0.43;
    c.lineWidth = 1;
    c.stroke();
    c.globalAlpha = 1;
    p.diamond(distance * Math.cos(a2), distance * Math.sin(a2), p.small * 0.32, t.accent, true);
    c.restore();
  }
  const scale = q.scale ?? 1;
  c.rotate(q.rotation || 0);
  c.scale(scale, scale);
  p.image(q.image, rect(-b.width * 0.42, -b.height * 0.43, b.width * 0.84, b.height * 0.86), false);
  c.restore();
  if (q.subtitle) {
    const y = bottom(b) + (bottom(a) - bottom(b)) * 0.5;
    const w = p.text(q.subtitle, midX(b), y, p.body, t.text, a.width * 0.87, "center", "font", 0.065);
    const l = Math.min(a.width * 0.115, (a.width - w) / 2 - p.body);
    if (l > 5) {
      p.beam(midX(b) - w / 2 - p.body - l, y, l, 0.52, 0.87);
      p.beam(midX(b) + w / 2 + p.body, y, l, 0.52, 0.13);
    }
  }
}

// src/ui/system/journal.ts
function mapView(p, map, r) {
  const { t, c } = p;
  const scale = Math.min((r.width - 12) / map.width, (r.height - 12) / map.height);
  if (!(scale > 0)) return;
  const b = rect(
    midX(r) - scale * map.width * 0.5,
    midY(r) - scale * map.height * 0.5,
    map.width * scale,
    map.height * scale
  );
  p.layout.map = b;
  const x = (v) => b.left + scale * v, y = (v) => b.top + scale * v;
  p.image(map.image, b);
  c.save();
  c.lineWidth = 1;
  for (const [l, h, w, d] of map.rooms || []) {
    const a = rect(x(l), y(h), w * scale, d * scale);
    p.fill(a, t.muted, 0.063);
    c.strokeStyle = t.text;
    c.globalAlpha = 0.71;
    c.strokeRect(a.left, a.top, a.width, a.height);
    c.globalAlpha = 0.37;
    c.strokeRect(a.left + 2.4, a.top + 2.4, a.width - 4.8, a.height - 4.8);
    c.globalAlpha = 1;
  }
  for (const [l, h, w, d] of map.objects || []) {
    p.fill(rect(x(l), y(h), w * scale, d * scale), t.muted, 0.107);
    c.strokeStyle = t.muted;
    c.globalAlpha = 0.55;
    c.strokeRect(x(l), y(h), w * scale, d * scale);
    c.globalAlpha = 1;
    if (w * scale > 15 && d * scale > 14) {
      for (let j = 4; j < Math.min(w, d) * scale - 1; j += 4)
        p.line(x(l) + j, y(h), x(l), y(h) + j, t.text, 0.19);
    }
  }
  c.setLineDash([1.5, 4]);
  for (const [l, h, u, v] of map.paths || []) p.line(x(l), y(h), x(u), y(v), t.text, 0.91, 1.25);
  c.restore();
  if (map.player) {
    const a = map.player;
    c.save();
    c.translate(x(a.x), y(a.y));
    c.rotate(a.angle);
    c.fillStyle = t.text;
    c.strokeStyle = t.background;
    c.lineWidth = 1.4;
    const z = clamp(p.small * 0.57, 7, 14);
    c.beginPath();
    c.moveTo(0, -z * 1.4);
    c.lineTo(z, z);
    c.lineTo(0, z * 0.56);
    c.lineTo(-z, z);
    c.closePath();
    c.stroke();
    c.fill();
    c.restore();
  }
  for (const o of map.markers || []) {
    const u = x(o.x), v = y(o.y);
    const focus = p.active(o.id) || o.active;
    const color = focus ? t.accent : t.text;
    const size = Math.max(13, p.small * 1.03);
    if (focus) p.spot(u, v, size * 2.14, color, 0.4);
    p.diamond(u, v, size * (o.index ? 1.23 : 0.69), t.background);
    p.diamond(u, v, size * (o.index ? 1.27 : 0.72), color, true);
    if (o.index) p.text(o.index, u, v, Math.max(10, size * 0.71), color, size * 1.25, "center", "mono");
    else if (focus) p.diamond(u, v, size * 0.32, color);
    const side = Math.max(25, size * 1.96);
    p.register(o, rect(u - side / 2, v - side / 2, side, side));
  }
}
function journal(p, n, q) {
  header(p);
  const { t, area: a, narrow, compact } = p;
  const items = q.items || [], actions = q.actions || [];
  const pad = compact ? 5 : Math.min(27 * p.k, a.height * 0.06);
  const cols = items.length > 0, listHeight = narrow ? Math.min(a.height * 0.395, 280) : a.height - 2 * pad;
  const list = rect(a.left - 5, a.top + pad, narrow ? a.width : a.width * 0.393, listHeight);
  const d = cols ? narrow ? rect(a.left, bottom(list) + pad, a.width, bottom(a) - bottom(list) - pad * 1.25) : rect(a.left + a.width * 0.449, a.top + pad, a.width * 0.547, a.height - pad * 1.33) : rect(a.left, a.top + pad, a.width, a.height - pad * 1.54);
  if (cols) {
    const h = clamp(
      list.height / items.length,
      compact ? 35 : Math.max(44, p.body * 2.08),
      Math.max(51, 69 * p.k)
    );
    listRows(p, n, items, list, h, (o, b, i) => optionRow(p, o, b, i, "journal"));
  }
  const actionHeight = actions.length ? Math.max(41, Math.min(d.height * 0.186, p.label * 2.31)) : 0;
  const room = d.height - actionHeight;
  const fs = Math.min(p.display * 0.68, Math.max(p.body * 1.2, room * 0.134));
  const item = items.find((o) => o.id === (q.selected || p.hot)) ?? items[0];
  const info = q.heading ?? item?.label;
  const body = q.body || item?.detail;
  const subtitle = q.subtitle;
  const caption = q.caption;
  const hasImage = q.kind === "map" && q.map || q.image;
  const captionHeight = caption ? p.small * 1.95 : 0;
  const minText = (subtitle ? p.small * 1.84 : 0) + (info ? fs * 1.52 : 0) + (body ? p.body * (narrow ? 3.97 : 4.42) : 0) + captionHeight;
  const pictureH = hasImage ? Math.max(q.map ? room * 0.48 : 0, Math.min(room * 0.65, room - minText)) : 0;
  let y = d.top;
  if (pictureH > 20) {
    const pic = rect(d.left, y, d.width, pictureH);
    if (q.kind === "map" && q.map) mapView(p, q.map, pic);
    else if (q.image) {
      const c = p.c;
      c.save();
      c.filter = "saturate(0.62)";
      p.image(q.image, pic);
      c.restore();
      const g = c.createLinearGradient(d.left, bottom(pic) - pic.height * 0.39, d.left, bottom(pic));
      g.addColorStop(0, "transparent");
      g.addColorStop(1, t.background);
      p.fill(rect(pic.left, bottom(pic) - pic.height * 0.39, pic.width, pic.height * 0.39), g, 0.76);
    }
    y += pic.height + Math.min(15 * p.k, p.body * 0.62);
  }
  if (subtitle) {
    p.text(subtitle, d.left, y + p.small * 0.61, p.small, t.accent, d.width, "left", "font", 0.06);
    y += p.small * 1.86;
  }
  if (info) {
    const width = p.text(
      info,
      d.left,
      y + fs * 0.52,
      fs,
      t.text,
      d.width,
      "left",
      "display",
      t.tracking * 0.73
    );
    p.beam(d.left + width + fs * 0.35, y + fs * 0.63, d.width - width - fs * 0.35, 0.38, 0.32, t.text);
    y += fs * 1.45;
  }
  const remaining = bottom(d) - actionHeight - y;
  const endY = bottom(d) - actionHeight;
  const showCaption = remaining > captionHeight + p.body * 3 || !body;
  n.reader.draw(
    p,
    body,
    rect(d.left, y, d.width, remaining - (showCaption ? captionHeight : 0)),
    Math.max(13, p.body * 0.92),
    q.bodyId || "@wfe/body",
    info || q.title
  );
  if (showCaption && caption) {
    p.diamond(d.left + 6, endY - captionHeight * 0.56, 6);
    p.text(
      caption,
      d.left + p.small * 1.21,
      endY - captionHeight * 0.56,
      p.small,
      t.accent,
      d.width - p.small * 1.28
    );
  }
  if (actions.length)
    horizontal(p, actions, rect(d.left - 6, endY, d.width + 10, actionHeight), "action", "left");
}

// src/ui/system/hud.ts
function captions(p, text, box, scale = 1, background = false, speaker = "") {
  if (!text || !(box.width > 0 && box.height > 0)) return;
  const { c, t } = p, x = midX(box);
  const size = clamp(Math.max(17, p.k * 31) * clamp(scale, 0.65, 2.15), 13, Math.max(18, box.width * 0.083));
  const step = size * 1.43;
  p.font(size, "font", 0.026);
  const rows = wrapText(
    c,
    (speaker ? speaker + "  " : "") + text,
    box.width,
    Math.max(1, Math.floor(box.height / step))
  );
  c.save();
  for (const [i, row] of rows.entries()) {
    const y = bottom(box) - (rows.length - i - 0.5) * step;
    c.shadowColor = "transparent";
    if (background || t.contrast) {
      const w = c.measureText(row).width + size * 0.94;
      p.fill(rect(x - w / 2, y - step * 0.51, w, step * 1.02), "#000", 0.8);
    }
    c.shadowColor = "#000";
    c.shadowBlur = size * 0.18;
    c.shadowOffsetY = 1;
    c.strokeStyle = "#0009";
    c.lineWidth = Math.max(2, size * 0.071);
    c.lineJoin = "round";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.strokeText(row, x, y);
    p.text(row, x, y, size, t.text, box.width, "center", "font", 0.026);
  }
  c.restore();
}
function hud(p, q) {
  const { c, bounds: r, t, body, narrow, margin: margin2 } = p;
  const x = midX(r), y = midY(r);
  const pad = Math.max(14, margin2 * 0.6), left = r.left + pad, top = r.top + pad * 0.69;
  c.save();
  c.shadowColor = "#000";
  c.shadowBlur = Math.max(1.6, p.s.dpr * 1.66);
  c.shadowOffsetY = p.s.dpr;
  c.shadowColor = "#000e";
  const textWidth = r.width * (narrow ? 0.66 : 0.455);
  p.text(q.title, left, top + body * 0.55, body, t.text, textWidth, "left", "font", 0.045);
  if (q.subtitle)
    p.paragraph(
      q.subtitle,
      rect(left, top + (q.title ? body * 1.72 : 0), textWidth, body * 4.7),
      p.small,
      t.text
    );
  if (q.status)
    p.text(
      q.status,
      r.left + r.width - pad,
      top + body * 0.55,
      p.small,
      t.text,
      r.width * 0.32,
      "right",
      "mono",
      0.07
    );
  if (q.crosshair || q.progress != null) {
    c.beginPath();
    c.arc(x, y, 2, 0, 2 * Math.PI);
    c.fillStyle = t.text;
    c.fill();
    if (q.progress != null && q.progress > 0) {
      c.lineWidth = 2;
      c.strokeStyle = t.accent;
      c.beginPath();
      c.arc(x, y, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(q.progress, 0, 1));
      c.stroke();
    }
  }
  if (q.prompt) {
    const cy = y + clamp(r.height * 0.07, 29, 58);
    const { label, icon } = q.prompt;
    const hint = p.shortcut(q.prompt);
    const px = Math.min(body, Math.max(14, r.height * 0.026));
    p.font(px);
    const words = Math.min(c.measureText(label).width, r.width * 0.66);
    p.font(px * 0.79, "mono");
    const w2 = hint ? Math.max(px * 1.2, c.measureText(hint).width + px * 0.61) + px * 0.54 : 0;
    const width = words + w2 + (icon ? px * 1.57 : 0);
    const start = x - width * 0.5;
    if (hint) p.keycap(hint, start, cy, px * 0.79, t.text);
    if (icon) p.symbol(icon, start + w2 + px * 0.51, cy, px * 1.25);
    p.text(label, start + width - words, cy, px, t.text, words + 0.75);
    if (q.prompt.id) p.register(q.prompt, rect(start - 8, cy - 20, width + 16, 40));
  }
  for (const a of q.controls || []) {
    p.register(a, a, false, false);
    const hot = p.active(a.id), pressed = p.s.pressed(a.id), color = hot ? t.accent : t.text;
    const u = midX(a), v = midY(a), sz = Math.min(a.width, a.height);
    c.save();
    c.globalAlpha = hot ? 0.98 : 0.79;
    if (hot) p.spot(u, v, sz * 0.65, t.accent, 0.23);
    if (a.icon) {
      const glyph = clamp(sz * 0.46, 16, 35);
      p.symbol(a.icon, u, v + (pressed ? 1 : 0), glyph, color);
    } else p.text(a.label, u, v, Math.min(body, sz * 0.39), color, a.width - 2, "center");
    c.restore();
  }
  if (q.notice) p.text(q.notice, x, r.top + r.height * 0.205, body, t.text, r.width * 0.85, "center");
  c.restore();
  const w = r.width * (narrow ? 0.89 : 0.75);
  captions(
    p,
    q.caption || "",
    rect(x - w / 2, r.top + r.height * 0.59, w, r.height * 0.33),
    q.captionScale,
    q.captionBackground,
    q.speaker
  );
}

// src/ui/system/SystemUI.ts
var SystemUI = class {
  constructor(surface, onAction, theme = {}) {
    this.surface = surface;
    this.theme = createUITheme(theme);
    this.nav = new Navigation(surface, onAction, this.layout);
  }
  surface;
  layout = {};
  pendingInput;
  theme;
  input = globalThis.matchMedia?.("(pointer:coarse)").matches ? "touch" : "keyboard";
  nav;
  setTheme(theme) {
    this.theme = createUITheme(theme);
  }
  reset() {
    this.nav.reset();
  }
  handle(event) {
    if (event.source === "pointer" && (event.type === "up" || event.type === "cancel"))
      this.pendingInput = event.original?.pointerType === "touch" ? "touch" : "keyboard";
    if (event.source === "keyboard" || event.source === "gamepad") {
      this.pendingInput = void 0;
      this.input = event.source;
    }
    return this.nav.handle(event);
  }
  key(e) {
    this.pendingInput = void 0;
    this.input = "keyboard";
    return this.nav.key(e);
  }
  draw(screen, timeSeconds = 0) {
    const s = this.surface;
    if (this.pendingInput && !this.nav.fingers.size) {
      this.input = this.pendingInput;
      this.pendingInput = void 0;
    }
    const hot = this.nav.begin(screen);
    for (const k of Object.keys(this.layout)) delete this.layout[k];
    if (!(s.safeArea.width > 0 && s.safeArea.height > 0)) return;
    const p = new Paint(
      s,
      this.theme,
      screen,
      this.layout,
      this.theme.reducedMotion ? 0 : timeSeconds,
      hot,
      screen.input ?? this.input,
      this.nav.register
    );
    const c = s.ctx;
    c.save();
    try {
      backdrop(p);
      switch (screen.kind) {
        case "menu":
        case "title":
        case "pause":
        case "saves":
          menu(p, this.nav, screen);
          break;
        case "dialog":
        case "error":
        case "loading":
          dialog(p, screen);
          break;
        case "settings":
          settings(p, this.nav, screen);
          break;
        case "journal":
        case "map":
        case "tasks":
          journal(p, this.nav, screen);
          break;
        case "inventory":
          inventory(p, this.nav, screen);
          break;
        case "inspect":
          inspect(p, screen);
          break;
        case "hud":
          hud(p, screen);
          break;
      }
      footer(p);
      if (!s.focusId && hot && s.region(hot)?.focusable !== false && s.region(hot)) s.focus(hot);
    } finally {
      c.restore();
    }
  }
};

// src/ui/PerformanceMeter.ts
function performanceSetting(value = false) {
  return {
    id: "setting:showPerformance",
    type: "toggle",
    label: "\u6027\u80FD\u4FE1\u606F",
    detail: "\u663E\u793A\u5B9E\u65F6\u5E27\u7387\uFF08FPS\uFF09\u3001\u5E73\u5747\u5E27\u65F6\u95F4\uFF08\u6BEB\u79D2\uFF09\u548C\u6E32\u67D3\u5206\u8FA8\u7387\u3002",
    labels: ["\u5173\u95ED", "\u5F00\u542F"],
    value
  };
}
var PerformanceMeter = class {
  start = -1;
  frames = 0;
  text = "";
  reset() {
    this.start = -1;
    this.frames = 0;
    this.text = "";
  }
  sample(width, height, now = performance.now()) {
    if (this.start < 0) {
      this.start = now;
      this.text = "\u2014 FPS   \u2014 ms   " + width + "\xD7" + height;
    } else {
      this.frames++;
      const elapsed = now - this.start;
      if (elapsed >= 400) {
        const ms = elapsed / this.frames;
        this.text = (1e3 / ms).toFixed(0) + " FPS   " + ms.toFixed(2) + " ms   " + width + "\xD7" + height;
        this.start = now;
        this.frames = 0;
      }
    }
    return this.text;
  }
};

export {
  OverlayManager,
  I18n,
  containsPoint,
  intersectRects,
  insetRect,
  drawBox,
  CanvasSurface,
  fitText,
  clearTextCache,
  wrapText,
  measureTextBlock,
  drawText,
  createUITheme,
  drawUIGlyph,
  SystemUI,
  performanceSetting,
  PerformanceMeter
};
