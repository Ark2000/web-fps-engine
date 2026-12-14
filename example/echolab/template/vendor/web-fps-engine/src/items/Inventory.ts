/**
 * Inventory — typed item definitions, stacks, an equipped/active item, a document archive (notes, logs,
 * clipboards) and change listeners. `serialize()` output is plain JSON for `SaveStore`.
 */

export type ItemCategory = 'key' | 'tool' | 'consumable' | 'document' | 'misc'

export interface ItemDef {
  id: string
  name: string
  description?: string
  category: ItemCategory
  /** Can hold more than one (default: true for consumables, false otherwise). */
  stackable?: boolean
  /** Max per stack when stackable (default 99). */
  maxStack?: number
  icon?: string
  /** Can be equipped as the active item (default: true for tools). */
  equippable?: boolean
  metadata?: Record<string, unknown>
}

export interface DocumentEntry {
  id: string
  title: string
  body: string
  /** Game time / sequence index when picked up. */
  foundAt?: number
  read?: boolean
  metadata?: Record<string, unknown>
}

export interface ItemStack {
  def: ItemDef
  count: number
}

export type InventoryChange =
  | { type: 'add'; id: string; count: number; total: number }
  | { type: 'remove'; id: string; count: number; total: number }
  | { type: 'equip'; id: string | null; previous: string | null }
  | { type: 'document'; id: string }
  | { type: 'clear' }
  | { type: 'load' }

export type InventoryListener = (change: InventoryChange, inv: Inventory) => void

export interface InventoryState {
  v: 1
  items: [string, number][]
  active: string | null
  docs: DocumentEntry[]
}

export interface InventoryOptions {
  items?: readonly ItemDef[]
  /** Max distinct item slots (default Infinity). */
  capacity?: number
}

export class Inventory {
  readonly defs = new Map<string, ItemDef>()
  capacity: number
  private readonly counts = new Map<string, number>()
  private readonly docs = new Map<string, DocumentEntry>()
  private readonly listeners = new Set<InventoryListener>()
  private active: string | null = null

  constructor(o: InventoryOptions = {}) {
    this.capacity = o.capacity ?? Infinity
    if (o.items) this.define(o.items)
  }

  define(defs: ItemDef | readonly ItemDef[]): this {
    const list = Array.isArray(defs) ? (defs as readonly ItemDef[]) : [defs as ItemDef]
    for (const d of list) this.defs.set(d.id, d)
    return this
  }

  getDef(id: string): ItemDef | undefined {
    return this.defs.get(id)
  }

  /** Effective max count for one item id. */
  maxOf(id: string): number {
    const d = this.defs.get(id)
    if (!d) return 0
    const stack = d.stackable ?? d.category === 'consumable'
    return stack ? Math.max(1, d.maxStack ?? 99) : 1
  }

  /** Add up to `count`; returns how many were actually added (stack limits / capacity). */
  add(id: string, count = 1): number {
    if (!this.defs.has(id)) throw new Error(`wfe: unknown item '${id}' (define() it first)`)
    if (count <= 0) return 0
    const cur = this.counts.get(id) ?? 0
    if (cur === 0 && this.counts.size >= this.capacity) return 0
    const added = Math.min(count, this.maxOf(id) - cur)
    if (added <= 0) return 0
    this.counts.set(id, cur + added)
    this.emit({ type: 'add', id, count: added, total: cur + added })
    return added
  }

  /** Remove up to `count`; returns how many were removed. Unequips when the stack empties. */
  remove(id: string, count = 1): number {
    const cur = this.counts.get(id) ?? 0
    const n = Math.min(cur, Math.max(0, count))
    if (n === 0) return 0
    const total = cur - n
    if (total === 0) this.counts.delete(id)
    else this.counts.set(id, total)
    this.emit({ type: 'remove', id, count: n, total })
    if (total === 0 && this.active === id) this.equip(null)
    return n
  }

  has(id: string, count = 1): boolean {
    return (this.counts.get(id) ?? 0) >= count
  }

  count(id: string): number {
    return this.counts.get(id) ?? 0
  }

  /** Stacks in acquisition order (optionally one category). */
  list(category?: ItemCategory): ItemStack[] {
    const out: ItemStack[] = []
    for (const [id, count] of this.counts) {
      const def = this.defs.get(id)
      if (def && (!category || def.category === category)) out.push({ def, count })
    }
    return out
  }

  get size(): number {
    return this.counts.size
  }

  isEquippable(id: string): boolean {
    const d = this.defs.get(id)
    return !!d && (d.equippable ?? d.category === 'tool')
  }

  /** Equip an owned equippable item (or `null` to holster). */
  equip(id: string | null): boolean {
    if (id !== null && (!this.has(id) || !this.isEquippable(id))) return false
    if (id === this.active) return true
    const previous = this.active
    this.active = id
    this.emit({ type: 'equip', id, previous })
    return true
  }

  get activeId(): string | null {
    return this.active
  }

  get activeItem(): ItemDef | null {
    return this.active ? (this.defs.get(this.active) ?? null) : null
  }

  /** Cycle through owned equippable items (weapon-wheel style); returns the new active id. */
  cycle(dir: 1 | -1 = 1): string | null {
    const ids: string[] = []
    for (const id of this.counts.keys()) if (this.isEquippable(id)) ids.push(id)
    if (ids.length === 0) return null
    const i = this.active ? ids.indexOf(this.active) : -1
    const next = ids[(i + dir + ids.length) % ids.length]
    this.equip(next)
    return next
  }

  // ---------------------------------------------------------------------------------------------- documents

  addDocument(doc: DocumentEntry): boolean {
    if (this.docs.has(doc.id)) return false
    this.docs.set(doc.id, { read: false, ...doc })
    this.emit({ type: 'document', id: doc.id })
    return true
  }

  hasDocument(id: string): boolean {
    return this.docs.has(id)
  }

  getDocument(id: string): DocumentEntry | undefined {
    return this.docs.get(id)
  }

  getDocuments(): DocumentEntry[] {
    return [...this.docs.values()]
  }

  markRead(id: string): void {
    const d = this.docs.get(id)
    if (d) d.read = true
  }

  get unreadCount(): number {
    let n = 0
    for (const d of this.docs.values()) if (!d.read) n++
    return n
  }

  // ---------------------------------------------------------------------------------------------- events & IO

  onChange(fn: InventoryListener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  clear(): void {
    this.counts.clear()
    this.docs.clear()
    this.active = null
    this.emit({ type: 'clear' })
  }

  serialize(): InventoryState {
    return {
      v: 1,
      items: [...this.counts.entries()],
      active: this.active,
      docs: [...this.docs.values()].map((d) => ({ ...d })),
    }
  }

  /** Restore from `serialize()` output; unknown item ids are skipped, counts are clamped to stack limits. */
  deserialize(s: InventoryState): void {
    if (!s || s.v !== 1) return
    this.counts.clear()
    this.docs.clear()
    for (const [id, n] of s.items) {
      if (!this.defs.has(id) || !(n > 0)) continue
      if (this.counts.size >= this.capacity) break
      this.counts.set(id, Math.min(n, this.maxOf(id)))
    }
    for (const d of s.docs ?? []) this.docs.set(d.id, { ...d })
    this.active = s.active && this.counts.has(s.active) && this.isEquippable(s.active) ? s.active : null
    this.emit({ type: 'load' })
  }

  private emit(c: InventoryChange): void {
    for (const fn of this.listeners) fn(c, this)
  }
}
