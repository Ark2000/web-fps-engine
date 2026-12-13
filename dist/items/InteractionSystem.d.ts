/**
 * InteractionSystem — Source `+use`: crosshair target detection over `SpatialWorld` interactables, prompt labels,
 * locked/key checks against `Inventory`, hold-to-use progress, Entity I/O outputs and feedback callbacks.
 *
 * Outputs fired on the `EntityBus` (source = interactable id, caller = 'player'):
 *   OnUse, OnUseLocked, OnHoverStart, OnHoverEnd, OnHoldStart, OnHoldCancel
 * Inputs registered: Enable, Disable, Lock, Unlock, SetPrompt
 */
import { type Interactable, type SpatialWorld, type Vec3Like } from '../world/SpatialWorld';
import type { EntityBus } from '../scene/EntityBus';
import type { Inventory } from './Inventory';
export type DenyReason = 'locked' | 'missing_item' | 'cooldown';
export interface InteractableSpec {
    id: string;
    x: number;
    y: number;
    z: number;
    /** Pick radius (default 0.25). */
    r?: number;
    /** Max use distance (default 2). */
    range?: number;
    prompt?: string;
    /** Prompt while locked / missing the required item. */
    lockedPrompt?: string;
    /** Seconds to hold `+use` (0 = instant, default). */
    holdTime?: number;
    locked?: boolean;
    /** Item id required to use (keycards, fuses…). */
    requiresItem?: string;
    /** Remove the required item on successful use (default false). */
    consumeItem?: boolean;
    /** Unlock permanently once used with the required item (default true). */
    unlockWithItem?: boolean;
    /** Disable after first successful use. */
    once?: boolean;
    enabled?: boolean;
    /** Score penalty in picking (prefer other targets). */
    penalty?: number;
    /** Register with the bus (default true when a bus exists). */
    entity?: boolean;
    onUse?: (t: InteractionTarget) => void;
    meta?: unknown;
}
export interface InteractionTarget {
    id: string;
    spec: InteractableSpec;
    use: Interactable;
    prompt: string;
    lockedPrompt: string;
    holdTime: number;
    locked: boolean;
    uses: number;
}
export interface InteractionSystemOptions {
    world: SpatialWorld;
    bus?: EntityBus;
    inventory?: Inventory;
    /** Seconds between uses (default 0.25). */
    cooldown?: number;
    /** LOS mask for picking (default MASK_SIGHT; 0 disables). */
    losMask?: number;
    onHover?: (t: InteractionTarget | null, prev: InteractionTarget | null) => void;
    onUse?: (t: InteractionTarget) => void;
    onDenied?: (t: InteractionTarget, reason: DenyReason) => void;
    onProgress?: (t: InteractionTarget, progress: number) => void;
}
export declare class InteractionSystem {
    readonly world: SpatialWorld;
    readonly bus: EntityBus | null;
    inventory: Inventory | null;
    readonly targets: Map<string, InteractionTarget>;
    cooldown: number;
    losMask: number;
    onHover: InteractionSystemOptions['onHover'];
    onUse: InteractionSystemOptions['onUse'];
    onDenied: InteractionSystemOptions['onDenied'];
    onProgress: InteractionSystemOptions['onProgress'];
    /** Target under the crosshair. */
    hovered: InteractionTarget | null;
    /** Hold-to-use progress 0..1 (0 when idle). */
    progress: number;
    private holding;
    private wasDown;
    private cool;
    private readonly filter;
    constructor(o: InteractionSystemOptions);
    add(spec: InteractableSpec): InteractionTarget;
    get(id: string): InteractionTarget | undefined;
    remove(id: string): void;
    setEnabled(id: string, on: boolean): void;
    setLocked(id: string, locked: boolean): void;
    /** Move an interactable (e.g. attached to a moving door). */
    setPosition(id: string, p: Vec3Like): void;
    /** Prompt for the hovered target (locked prompt when it would be denied), or '' when nothing is hovered. */
    get prompt(): string;
    /**
     * Per frame. `useDown` is the current `+use` button state (edges are detected internally).
     * Zero allocations.
     */
    update(dt: number, eye: Vec3Like, dir: Vec3Like, useDown: boolean): void;
    /** Programmatic `+use` press on the hovered target (instant targets fire; hold targets start progress). */
    press(): boolean;
    /** Why a target would be denied right now (null = usable). */
    check(t: InteractionTarget): Exclude<DenyReason, 'cooldown'> | null;
    private complete;
    private cancelHold;
}
