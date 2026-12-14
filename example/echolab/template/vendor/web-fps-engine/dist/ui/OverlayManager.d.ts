/**
 * OverlayManager: modal stack semantics (pause, pointer release, back navigation). DOM-free: the game
 * renders its own HUDs and modals and reacts to the callbacks.
 *
 * - `pausesWorld` (default true): the world sim pauses while any such overlay is open. Signal's "live"
 *   modals (terminals, keypads you operate while the threat keeps moving) use `false`.
 * - `releasesPointer` (default true): pointer lock should be released while the overlay is open.
 *
 * Change callbacks fire only when the derived state actually changes, and stay consistent when an
 * `onOpen`/`onClose` handler itself pushes or pops (state is diffed against what was last emitted).
 */
export interface OverlayOptions {
    pausesWorld?: boolean;
    releasesPointer?: boolean;
    /** Back/Esc on this overlay: return `true` when handled (overlay stays), anything else pops it. */
    onBack?: () => boolean | void;
    onOpen?: () => void;
    onClose?: () => void;
    /** Arbitrary game data. */
    data?: unknown;
}
export interface OverlayEntry {
    readonly id: string;
    readonly pausesWorld: boolean;
    readonly releasesPointer: boolean;
    readonly opts: OverlayOptions;
}
export interface OverlayManagerOptions {
    /** World pause changed. */
    onPause?: (paused: boolean) => void;
    /** Pointer lock wanted (`true` → re-lock on the next gesture, `false` → release now). */
    onPointer?: (wantLocked: boolean) => void;
    /** Top of the stack changed. */
    onChange?: (top: string | null, stack: readonly OverlayEntry[]) => void;
}
export declare class OverlayManager {
    onPause: ((paused: boolean) => void) | null;
    onPointer: ((wantLocked: boolean) => void) | null;
    onChange: ((top: string | null, stack: readonly OverlayEntry[]) => void) | null;
    private readonly stack;
    private lastPaused;
    private lastPointer;
    private lastTop;
    private flushing;
    private dirty;
    constructor(o?: OverlayManagerOptions);
    /** Open an overlay on top. Re-pushing an open id moves it to the top (onOpen not re-fired). */
    push(id: string, o?: OverlayOptions): void;
    /** Close the top overlay, or a specific one. Returns the closed id. */
    pop(id?: string): string | null;
    /** Top overlay id. */
    get top(): string | null;
    get topEntry(): OverlayEntry | null;
    get size(): number;
    get entries(): readonly OverlayEntry[];
    has(id: string): boolean;
    /** Whether the world should be paused. */
    get paused(): boolean;
    /** Whether pointer lock is appropriate (no open overlay releases it). */
    get wantsPointer(): boolean;
    /** Back navigation (Esc, gamepad B, touch back). Returns true if an overlay consumed it. */
    back(): boolean;
    /** Close everything (top first). */
    clear(): void;
    private index;
    private flush;
}
