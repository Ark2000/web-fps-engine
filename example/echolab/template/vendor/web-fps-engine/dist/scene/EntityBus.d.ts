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
export type EntityAction = (arg?: unknown, sender?: string) => void;
export interface EntityDef {
    id: string;
    tags?: readonly string[];
    actions?: Record<string, EntityAction>;
}
export interface Entity {
    readonly id: string;
    readonly tags: Set<string>;
    readonly actions: Map<string, EntityAction>;
    enabled: boolean;
}
export interface ConnectionOptions {
    /** Seconds before the input fires (default 0 = immediately, inside `fire`). */
    delay?: number;
    /** Fire only once, then become spent until `reset()` (Hammer "Fire Once"). */
    once?: boolean;
    /** Parameter override; when defined it replaces the argument passed to `fire`. */
    arg?: unknown;
}
export interface Connection {
    readonly id: number;
    readonly source: string;
    readonly output: string;
    readonly target: string;
    readonly action: string;
    readonly delay: number;
    readonly once: boolean;
    readonly arg: unknown;
    spent: boolean;
    fireCount: number;
}
export interface PendingInput {
    time: number;
    seq: number;
    target: string;
    action: string;
    arg: unknown;
    sender: string;
    caller: string | undefined;
}
export interface EntityBusState {
    v: 1;
    time: number;
    spent: number[];
    pending: PendingInput[];
    disabled: string[];
}
export interface EntityBusOptions {
    /** Max nested synchronous fire depth before an I/O loop is broken (default 64). */
    maxDepth?: number;
    /** Called when a connection targets nothing (typo in a target name). */
    onMissing?: (target: string, action: string, sender: string) => void;
    /** Debug trace of every input delivery (`developer 2`-style). */
    trace?: (sender: string, target: string, action: string, arg: unknown) => void;
}
type OutputListener = (arg: unknown, sender: string) => void;
export declare class EntityBus {
    readonly entities: Map<string, Entity>;
    /** Deterministic bus clock (seconds), advanced by `update(dt)`. */
    time: number;
    onMissing: EntityBusOptions['onMissing'];
    trace: EntityBusOptions['trace'];
    private readonly bySource;
    private readonly connections;
    private readonly listeners;
    private readonly pending;
    private readonly maxDepth;
    private depth;
    private seq;
    private connSeq;
    constructor(o?: EntityBusOptions);
    register(def: EntityDef): Entity;
    unregister(id: string): void;
    has(id: string): boolean;
    get(id: string): Entity | undefined;
    addAction(id: string, name: string, fn: EntityAction): void;
    addTag(id: string, tag: string): void;
    /** Disabled entities ignore inputs (except `Enable`). */
    setEnabled(id: string, on: boolean): void;
    /** Resolve a target selector to entity ids (allocates; not for per-frame use). */
    resolve(target: string, self?: string, caller?: string): string[];
    connect(source: string, output: string, target: string, action: string, o?: ConnectionOptions): Connection;
    disconnect(c: Connection | number): void;
    /** Remove every connection (optionally only those from one source). */
    disconnectAll(source?: string): void;
    getConnections(source?: string): readonly Connection[];
    /** Code-side listener on an entity output. `source` may be `*` for every source. Returns an unsubscribe. */
    on(source: string, output: string, fn: OutputListener): () => void;
    /**
     * Fire an output. Immediate connections run synchronously; delayed ones are queued on the bus clock.
     * `caller` is the activator (e.g. `'player'`), addressable as `!caller`.
     */
    fire(source: string, output: string, arg?: unknown, caller?: string): number;
    /** Direct input (`ent_fire target action arg`), optionally delayed. */
    input(target: string, action: string, arg?: unknown, sender?: string, delay?: number): void;
    /** Cancel queued inputs addressed to a target selector (Hammer `CancelPending`). */
    cancelPending(target?: string): number;
    get pendingCount(): number;
    /** Advance the bus clock and deliver due delayed inputs in (time, insertion) order. */
    update(dt: number): void;
    /** Clear the queue and re-arm spent `once` connections. Entities and wiring are kept. */
    reset(): void;
    serialize(): EntityBusState;
    /** Restore runtime state. Wiring must be re-created in the same order first (ids are sequential). */
    deserialize(s: EntityBusState): void;
    private schedule;
    private deliver;
    private invoke;
    private forEachTarget;
    private emitListeners;
}
export {};
