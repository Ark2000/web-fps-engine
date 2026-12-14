/**
 * Inventory — typed item definitions, stacks, an equipped/active item, a document archive (notes, logs,
 * clipboards) and change listeners. `serialize()` output is plain JSON for `SaveStore`.
 */
export type ItemCategory = 'key' | 'tool' | 'consumable' | 'document' | 'misc';
export interface ItemDef {
    id: string;
    name: string;
    description?: string;
    category: ItemCategory;
    /** Can hold more than one (default: true for consumables, false otherwise). */
    stackable?: boolean;
    /** Max per stack when stackable (default 99). */
    maxStack?: number;
    icon?: string;
    /** Can be equipped as the active item (default: true for tools). */
    equippable?: boolean;
    metadata?: Record<string, unknown>;
}
export interface DocumentEntry {
    id: string;
    title: string;
    body: string;
    /** Game time / sequence index when picked up. */
    foundAt?: number;
    read?: boolean;
    metadata?: Record<string, unknown>;
}
export interface ItemStack {
    def: ItemDef;
    count: number;
}
export type InventoryChange = {
    type: 'add';
    id: string;
    count: number;
    total: number;
} | {
    type: 'remove';
    id: string;
    count: number;
    total: number;
} | {
    type: 'equip';
    id: string | null;
    previous: string | null;
} | {
    type: 'document';
    id: string;
} | {
    type: 'clear';
} | {
    type: 'load';
};
export type InventoryListener = (change: InventoryChange, inv: Inventory) => void;
export interface InventoryState {
    v: 1;
    items: [string, number][];
    active: string | null;
    docs: DocumentEntry[];
}
export interface InventoryOptions {
    items?: readonly ItemDef[];
    /** Max distinct item slots (default Infinity). */
    capacity?: number;
}
export declare class Inventory {
    readonly defs: Map<string, ItemDef>;
    capacity: number;
    private readonly counts;
    private readonly docs;
    private readonly listeners;
    private active;
    constructor(o?: InventoryOptions);
    define(defs: ItemDef | readonly ItemDef[]): this;
    getDef(id: string): ItemDef | undefined;
    /** Effective max count for one item id. */
    maxOf(id: string): number;
    /** Add up to `count`; returns how many were actually added (stack limits / capacity). */
    add(id: string, count?: number): number;
    /** Remove up to `count`; returns how many were removed. Unequips when the stack empties. */
    remove(id: string, count?: number): number;
    has(id: string, count?: number): boolean;
    count(id: string): number;
    /** Stacks in acquisition order (optionally one category). */
    list(category?: ItemCategory): ItemStack[];
    get size(): number;
    isEquippable(id: string): boolean;
    /** Equip an owned equippable item (or `null` to holster). */
    equip(id: string | null): boolean;
    get activeId(): string | null;
    get activeItem(): ItemDef | null;
    /** Cycle through owned equippable items (weapon-wheel style); returns the new active id. */
    cycle(dir?: 1 | -1): string | null;
    addDocument(doc: DocumentEntry): boolean;
    hasDocument(id: string): boolean;
    getDocument(id: string): DocumentEntry | undefined;
    getDocuments(): DocumentEntry[];
    markRead(id: string): void;
    get unreadCount(): number;
    onChange(fn: InventoryListener): () => void;
    clear(): void;
    serialize(): InventoryState;
    /** Restore from `serialize()` output; unknown item ids are skipped, counts are clamped to stack limits. */
    deserialize(s: InventoryState): void;
    private emit;
}
