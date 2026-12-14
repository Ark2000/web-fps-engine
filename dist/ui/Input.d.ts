/**
 * Input: keyboard / mouse / pointer-lock / gamepad / touch → named actions and a look delta.
 *
 * Pointer lock is a single state machine driven by ONE `pointerlockchange` listener on the document
 * (no dual listeners racing on `click` + `change`). States: `unlocked → requesting → locked → unlocked`.
 * `pointerlockerror`, a rejected `requestPointerLock()` promise and Chrome's ~1 s re-lock cooldown all fall
 * back to `unlocked`; while unlocked, drag-look (hold a mouse button and move) keeps the game playable.
 *
 * Per frame: call `update(dt)` once (gamepad poll, arrow-key look), read `down/pressed/look/move`, then
 * `endFrame()` to clear edge flags. `look(out)` and `move(out)` write into caller objects (zero allocation).
 */
import { TouchPad, type TouchPadOptions } from './TouchPad';
export interface ActionBinding {
    /** `KeyboardEvent.code` values, e.g. 'KeyW', 'ArrowUp', 'Space', 'ShiftLeft'. */
    keys?: string[];
    /** Mouse buttons (0 left, 1 middle, 2 right). Only counted while locked unless `mouseUnlocked`. */
    mouse?: number[];
    /** Standard-mapping gamepad button indices. */
    pad?: number[];
    /** 'tap' = right-half tap; otherwise a CSS selector of an on-screen button element. */
    touch?: string;
    /** Count mouse buttons even when the pointer is not locked. */
    mouseUnlocked?: boolean;
}
export type LockState = 'unlocked' | 'requesting' | 'locked';
export interface InputOptions {
    /** Element that owns pointer lock and mouse look (usually the canvas). */
    target: HTMLElement;
    actions: Record<string, ActionBinding>;
    /** Multiplier applied to mouse pixels (default 1). The controller applies its own rad/px. */
    sensitivity?: number;
    invertY?: boolean;
    /** Hold-a-button drag look while unlocked (default true). */
    dragLook?: boolean;
    /** Arrow-key look speed in "pixels" per second (default 600; 0 disables). Arrows also stay bindable. */
    arrowLook?: number;
    /** Gamepad right-stick look speed in pixels per second (default 900). */
    padLook?: number;
    /** Touch controls; `true` = defaults on `target`, false = off. Default: on when the device has touch. */
    touch?: boolean | Partial<TouchPadOptions>;
    /** Clamp of a single mouse event's movement, guards against browser spikes (default 250 px). */
    spikeClamp?: number;
    /** Action names for movement axes used by `move()` (default forward/back/left/right). */
    axes?: {
        forward: string;
        back: string;
        left: string;
        right: string;
    };
}
/** Radians per CSS pixel for pointers, radians per second at full
 * deflection for continuous sources. TouchPad.lookScale defaults to 1. */
export interface LookRates {
    mouse: number;
    drag: number;
    touch: number;
    horizontal: number;
    vertical: number;
    stick: number;
}
export declare class Input {
    readonly target: HTMLElement;
    readonly touch: TouchPad | null;
    sensitivity: number;
    invertY: boolean;
    dragLook: boolean;
    arrowLook: number;
    padLook: number;
    /** Set false to ignore all input (cutscenes); held states are released. */
    private _enabled;
    private _state;
    private readonly actions;
    private readonly byKey;
    private readonly byMouse;
    private readonly heldKeys;
    private readonly heldMouse;
    private readonly padHeld;
    private readonly touchButtons;
    private readonly lockListeners;
    private readonly cleanup;
    private readonly spike;
    private readonly axes;
    private ldx;
    private ldy;
    private dragging;
    private padX;
    private padY;
    private padLX;
    private padLY;
    private arrowDx;
    private arrowDy;
    private lastUnlock;
    constructor(o: InputOptions);
    /** Add or replace an action binding at runtime (rebinding menus). */
    bind(name: string, b: ActionBinding): void;
    unbind(name: string): void;
    binding(name: string): ActionBinding | undefined;
    /** Held right now. */
    down(a: string): boolean;
    /** Went down since the last `endFrame()` (or `consumePressed`). */
    pressed(a: string): boolean;
    /** Went up since the last `endFrame()`. */
    released(a: string): boolean;
    /** `pressed(a)`, clearing the edge so only one consumer sees it. */
    consumePressed(a: string): boolean;
    /** −1..1 from two actions (digital), e.g. `axis('left', 'right')`. */
    axis(neg: string, pos: string): number;
    /**
     * Movement intent (x right, y forward), merging keys, gamepad left stick and the touch stick.
     * Length ≤ 1. Writes into `out`.
     */
    move(out: {
        x: number;
        y: number;
    }): void;
    /** Accumulated look delta in pixels since the last call (sensitivity & invert applied). Zero allocation. */
    look(out: {
        dx: number;
        dy: number;
    }): void;
    /** Consume all look channels once in radians. This alternative to look()
     * preserves native pointer deltas for physical dragging. Rates replace
     * pixel sensitivity; gain is the user's dimensionless adjustment.
     * If pan is supplied, write keyboard / stick angular travel there and
     * leave only direct mouse and touch travel in out. */
    lookRadians(out: {
        dx: number;
        dy: number;
    }, rates: LookRates, gain?: number, pointer?: {
        x: number;
        y: number;
    }, pan?: {
        dx: number;
        dy: number;
    }): void;
    /** Per-frame integration: gamepad poll, arrow-key look, touch taps. Call once before reading. */
    update(dt: number): void;
    /** Clear `pressed`/`released` edges. Call at the end of each frame. */
    endFrame(): void;
    get enabled(): boolean;
    set enabled(v: boolean);
    get lockState(): LockState;
    get locked(): boolean;
    /** Whether the user is on touch (no pointer lock needed). */
    get touchMode(): boolean;
    /** Request pointer lock (call from a user gesture). Resolves with the resulting lock state. */
    lock(): Promise<boolean>;
    unlock(): void;
    /** Subscribe to lock changes. Returns an unsubscribe function. */
    onLock(cb: (locked: boolean) => void): () => void;
    /** Release every held key/button and zero look (blur, overlay, visibility). */
    readonly releaseAll: () => void;
    dispose(): void;
    private on;
    private waitLock;
    private setState;
    private readonly onLockChange;
    private readonly onLockError;
    private hold;
    private edge;
    private unhold;
    private releaseMouse;
    private readonly onKeyDown;
    private readonly onKeyUp;
    private readonly onMouseDown;
    private readonly onMouseUp;
    private readonly onMouseMove;
    private bindTouchButtons;
    private pollPad;
}
