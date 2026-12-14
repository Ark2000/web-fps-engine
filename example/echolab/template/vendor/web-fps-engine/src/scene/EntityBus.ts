/**
 * EntityBus — Valve Hammer / Source style Entity I/O.
 *
 * Entities register named *inputs* (actions). Connections wire an entity's named *output* event to an input on
 * one or many targets:
 *
 *   bus.connect('button_1', 'OnPressed', 'door_a', 'Open', { delay: 0.5 })
 *   bus.connect('button_1', 'OnPressed', '@alarm_lights', 'SetStyle', { arg: 'emergency_beacon' })
 *   bus.fire('button_1', 'OnPressed')
 *
 * Delayed outputs are scheduled on a deterministic internal clock advanced only by `update(dt)` (never
 * `setTimeout`), so they pause, slow-mo and single-step together with the game loop, and serialize cleanly.
 *
 * Target selectors:
 *   - `name`     exact entity id
 *   - `@tag`     every entity carrying that tag
 *   - `*`        every registered entity exposing the action
 *   - `prefix*`  every entity whose id starts with `prefix` (Hammer-style wildcard)
 *   - `!self`    the entity that fired the output
 *   - `!caller`  the `sender` passed to `fire()` (activator), when given
 */

export type EntityAction = (arg?: unknown, sender?: string) => void

export interface EntityDef {
  id: string
  tags?: readonly string[]
  actions?: Record<string, EntityAction>
}

export interface Entity {
  readonly id: string
  readonly tags: Set<string>
  readonly actions: Map<string, EntityAction>
  enabled: boolean
}

export interface ConnectionOptions {
  /** Seconds before the input fires (default 0 = immediately, inside `fire`). */
  delay?: number
  /** Fire only once, then become spent until `reset()` (Hammer "Fire Once"). */
  once?: boolean
  /** Parameter override; when defined it replaces the argument passed to `fire`. */
  arg?: unknown
}

export interface Connection {
  readonly id: number
  readonly source: string
  readonly output: string
  readonly target: string
  readonly action: string
  readonly delay: number
  readonly once: boolean
  readonly arg: unknown
  spent: boolean
  fireCount: number
}

export interface PendingInput {
  time: number
  seq: number
  target: string
  action: string
  arg: unknown
  sender: string
  caller: string | undefined
}

export interface EntityBusState {
  v: 1
  time: number
  spent: number[]
  pending: PendingInput[]
  disabled: string[]
}

export interface EntityBusOptions {
  /** Max nested synchronous fire depth before an I/O loop is broken (default 64). */
  maxDepth?: number
  /** Called when a connection targets nothing (typo in a target name). */
  onMissing?: (target: string, action: string, sender: string) => void
  /** Debug trace of every input delivery (`developer 2`-style). */
  trace?: (sender: string, target: string, action: string, arg: unknown) => void
}

type OutputListener = (arg: unknown, sender: string) => void

const EMPTY: readonly Connection[] = []

export class EntityBus {
  readonly entities = new Map<string, Entity>()
  /** Deterministic bus clock (seconds), advanced by `update(dt)`. */
  time = 0
  onMissing: EntityBusOptions['onMissing']
  trace: EntityBusOptions['trace']

  private readonly bySource = new Map<string, Connection[]>()
  private readonly connections: Connection[] = []
  private readonly listeners = new Map<string, Set<OutputListener>>()
  private readonly pending: PendingInput[] = []
  private readonly maxDepth: number
  private depth = 0
  private seq = 0
  private connSeq = 0

  constructor(o: EntityBusOptions = {}) {
    this.maxDepth = o.maxDepth ?? 64
    this.onMissing = o.onMissing
    this.trace = o.trace
  }

  // ---------------------------------------------------------------------------------------------- entities

  register(def: EntityDef): Entity {
    let e = this.entities.get(def.id)
    if (!e) {
      e = { id: def.id, tags: new Set(), actions: new Map(), enabled: true }
      this.entities.set(def.id, e)
    }
    if (def.tags) for (const t of def.tags) e.tags.add(t)
    if (def.actions) for (const k of Object.keys(def.actions)) e.actions.set(k, def.actions[k])
    return e
  }

  unregister(id: string): void {
    this.entities.delete(id)
  }

  has(id: string): boolean {
    return this.entities.has(id)
  }

  get(id: string): Entity | undefined {
    return this.entities.get(id)
  }

  addAction(id: string, name: string, fn: EntityAction): void {
    this.register({ id }).actions.set(name, fn)
  }

  addTag(id: string, tag: string): void {
    this.register({ id }).tags.add(tag)
  }

  /** Disabled entities ignore inputs (except `Enable`). */
  setEnabled(id: string, on: boolean): void {
    const e = this.entities.get(id)
    if (e) e.enabled = on
  }

  /** Resolve a target selector to entity ids (allocates; not for per-frame use). */
  resolve(target: string, self = '', caller?: string): string[] {
    const out: string[] = []
    this.forEachTarget(target, self, caller, (e) => out.push(e.id))
    return out
  }

  // ---------------------------------------------------------------------------------------------- wiring

  connect(source: string, output: string, target: string, action: string, o: ConnectionOptions = {}): Connection {
    const c: Connection = {
      id: ++this.connSeq,
      source,
      output,
      target,
      action,
      delay: Math.max(0, o.delay ?? 0),
      once: !!o.once,
      arg: o.arg,
      spent: false,
      fireCount: 0,
    }
    let list = this.bySource.get(source)
    if (!list) {
      list = []
      this.bySource.set(source, list)
    }
    list.push(c)
    this.connections.push(c)
    return c
  }

  disconnect(c: Connection | number): void {
    const id = typeof c === 'number' ? c : c.id
    const i = this.connections.findIndex((x) => x.id === id)
    if (i < 0) return
    const conn = this.connections[i]
    this.connections.splice(i, 1)
    const list = this.bySource.get(conn.source)
    if (list) {
      const j = list.indexOf(conn)
      if (j >= 0) list.splice(j, 1)
    }
  }

  /** Remove every connection (optionally only those from one source). */
  disconnectAll(source?: string): void {
    if (source === undefined) {
      this.connections.length = 0
      this.bySource.clear()
      return
    }
    const list = this.bySource.get(source)
    if (!list) return
    for (const c of list) {
      const i = this.connections.indexOf(c)
      if (i >= 0) this.connections.splice(i, 1)
    }
    this.bySource.delete(source)
  }

  getConnections(source?: string): readonly Connection[] {
    return source === undefined ? this.connections : (this.bySource.get(source) ?? EMPTY)
  }

  /** Code-side listener on an entity output. `source` may be `*` for every source. Returns an unsubscribe. */
  on(source: string, output: string, fn: OutputListener): () => void {
    const k = `${source}\u0000${output}`
    let set = this.listeners.get(k)
    if (!set) {
      set = new Set()
      this.listeners.set(k, set)
    }
    set.add(fn)
    return () => set.delete(fn)
  }

  // ---------------------------------------------------------------------------------------------- firing

  /**
   * Fire an output. Immediate connections run synchronously; delayed ones are queued on the bus clock.
   * `caller` is the activator (e.g. `'player'`), addressable as `!caller`.
   */
  fire(source: string, output: string, arg?: unknown, caller?: string): number {
    const src = this.entities.get(source)
    if (src && !src.enabled) return 0
    this.emitListeners(source, output, arg)
    const list = this.bySource.get(source)
    if (!list || list.length === 0) return 0
    let n = 0
    // Iterate by index over a stable length: connections added during dispatch apply next fire.
    const len = list.length
    for (let i = 0; i < len && i < list.length; i++) {
      const c = list[i]
      if (c.output !== output || c.spent) continue
      if (c.once) c.spent = true
      c.fireCount++
      n++
      const a = c.arg !== undefined ? c.arg : arg
      if (c.delay > 0) this.schedule(c.delay, c.target, c.action, a, source, caller)
      else this.deliver(c.target, c.action, a, source, caller)
    }
    return n
  }

  /** Direct input (`ent_fire target action arg`), optionally delayed. */
  input(target: string, action: string, arg?: unknown, sender = '', delay = 0): void {
    if (delay > 0) this.schedule(delay, target, action, arg, sender, undefined)
    else this.deliver(target, action, arg, sender, undefined)
  }

  /** Cancel queued inputs addressed to a target selector (Hammer `CancelPending`). */
  cancelPending(target?: string): number {
    let n = 0
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (target === undefined || this.pending[i].target === target) {
        this.pending.splice(i, 1)
        n++
      }
    }
    return n
  }

  get pendingCount(): number {
    return this.pending.length
  }

  /** Advance the bus clock and deliver due delayed inputs in (time, insertion) order. */
  update(dt: number): void {
    if (dt > 0) this.time += dt
    const q = this.pending
    let guard = 4096
    while (q.length > 0 && q[0].time <= this.time + 1e-9 && guard-- > 0) {
      const p = q.shift() as PendingInput
      this.deliver(p.target, p.action, p.arg, p.sender, p.caller)
    }
  }

  /** Clear the queue and re-arm spent `once` connections. Entities and wiring are kept. */
  reset(): void {
    this.pending.length = 0
    this.time = 0
    for (const c of this.connections) {
      c.spent = false
      c.fireCount = 0
    }
    for (const e of this.entities.values()) e.enabled = true
  }

  serialize(): EntityBusState {
    const disabled: string[] = []
    for (const e of this.entities.values()) if (!e.enabled) disabled.push(e.id)
    return {
      v: 1,
      time: this.time,
      spent: this.connections.filter((c) => c.spent).map((c) => c.id),
      pending: this.pending.map((p) => ({ ...p })),
      disabled,
    }
  }

  /** Restore runtime state. Wiring must be re-created in the same order first (ids are sequential). */
  deserialize(s: EntityBusState): void {
    if (!s || s.v !== 1) return
    this.time = s.time
    const spent = new Set(s.spent)
    for (const c of this.connections) c.spent = spent.has(c.id)
    this.pending.length = 0
    for (const p of s.pending) this.pending.push({ ...p })
    this.pending.sort(byTimeSeq)
    this.seq = this.pending.reduce((m, p) => Math.max(m, p.seq), this.seq)
    const disabled = new Set(s.disabled)
    for (const e of this.entities.values()) e.enabled = !disabled.has(e.id)
  }

  // ---------------------------------------------------------------------------------------------- internals

  private schedule(delay: number, target: string, action: string, arg: unknown, sender: string, caller: string | undefined): void {
    const p: PendingInput = { time: this.time + delay, seq: ++this.seq, target, action, arg, sender, caller }
    // Sorted insert (queues are short; binary search keeps it O(log n) compares).
    const q = this.pending
    let lo = 0
    let hi = q.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (byTimeSeq(q[mid], p) <= 0) lo = mid + 1
      else hi = mid
    }
    q.splice(lo, 0, p)
  }

  private deliver(target: string, action: string, arg: unknown, sender: string, caller: string | undefined): void {
    if (this.depth >= this.maxDepth) return
    this.depth++
    try {
      let hits = 0
      this.forEachTarget(target, sender, caller, (e) => {
        if (this.invoke(e, action, arg, sender)) hits++
      })
      if (hits === 0) this.onMissing?.(target, action, sender)
    } finally {
      this.depth--
    }
  }

  private invoke(e: Entity, action: string, arg: unknown, sender: string): boolean {
    if (!e.enabled && action !== 'Enable') return true
    this.trace?.(sender, e.id, action, arg)
    const fn = e.actions.get(action)
    if (fn) {
      fn(arg, sender)
      return true
    }
    // Built-in inputs every Source entity understands.
    switch (action) {
      case 'Enable':
        e.enabled = true
        return true
      case 'Disable':
        e.enabled = false
        return true
      case 'FireUser1':
      case 'FireUser2':
      case 'FireUser3':
      case 'FireUser4':
        this.fire(e.id, `OnUser${action.charAt(8)}`, arg, sender)
        return true
      case 'Trigger':
        this.fire(e.id, 'OnTrigger', arg, sender)
        return true
      default:
        return false
    }
  }

  private forEachTarget(target: string, self: string, caller: string | undefined, fn: (e: Entity) => void): void {
    if (target === '!self') {
      const e = this.entities.get(self)
      if (e) fn(e)
      return
    }
    if (target === '!caller') {
      const e = caller !== undefined ? this.entities.get(caller) : undefined
      if (e) fn(e)
      return
    }
    const c0 = target.charCodeAt(0)
    if (c0 === 64 /* @ */) {
      const tag = target.slice(1)
      for (const e of this.entities.values()) if (e.tags.has(tag)) fn(e)
      return
    }
    if (target === '*') {
      for (const e of this.entities.values()) fn(e)
      return
    }
    if (target.length > 1 && target.charCodeAt(target.length - 1) === 42 /* * */) {
      const prefix = target.slice(0, -1)
      for (const e of this.entities.values()) if (e.id.startsWith(prefix)) fn(e)
      return
    }
    const e = this.entities.get(target)
    if (e) fn(e)
  }

  private emitListeners(source: string, output: string, arg: unknown): void {
    if (this.listeners.size === 0) return
    const a = this.listeners.get(`${source}\u0000${output}`)
    if (a) for (const fn of a) fn(arg, source)
    const b = this.listeners.get(`*\u0000${output}`)
    if (b) for (const fn of b) fn(arg, source)
  }
}

function byTimeSeq(a: PendingInput, b: PendingInput): number {
  return a.time - b.time || a.seq - b.seq
}
