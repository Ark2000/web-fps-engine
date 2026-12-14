import { type UIInsets, type UIRect } from './geometry.js';
import { type UIPointerPhase, type UIRegion, type UIEvent } from './input.js';
/**
 * An immediate-mode drawing surface with retained focus and per-pointer ownership.
 * The host supplies events and decides whether to capture a pointer or stop propagation.
 * No document, rendering loop, game state, or Three.js dependency.
 */
export declare class CanvasSurface {
    readonly canvas: HTMLCanvasElement;
    private readonly emit;
    readonly ctx: CanvasRenderingContext2D;
    /** Optional target for Escape or the gamepad's B button. */
    backId: string;
    private viewport;
    private insets;
    private safe;
    private ratio;
    private clipBounds;
    private drawing;
    private disposed;
    private readonly list;
    private readonly byId;
    private readonly contacts;
    private releasing?;
    private readonly pad;
    private epoch;
    private focused;
    private hovered;
    private mouse?;
    constructor(canvas: HTMLCanvasElement, emit: (event: UIEvent) => void);
    get width(): number;
    get height(): number;
    get dpr(): number;
    get safeArea(): UIRect;
    get regions(): readonly UIRegion[];
    get focusId(): string;
    get hoverId(): string;
    /** Set logical dimensions and backing store. The host owns the canvas display size and position. */
    resize(width: number, height: number, dpr?: number): void;
    /** Insets are for layout. Full-bleed backgrounds can still extend under a display cutout. */
    setSafeArea(insets?: UIInsets): void;
    begin(): void;
    end(): void;
    /** Nested, axis-aligned clips constrain both pixels and every region added by draw. */
    clip(rect: UIRect, draw: (ctx: CanvasRenderingContext2D) => void): void;
    /** Use unique, stable IDs within a frame. Completely clipped targets are omitted. */
    add(region: UIRegion): void;
    /** Topmost visible region. A disabled region also shields the controls behind it. */
    at(x: number, y: number): UIRegion | undefined;
    region(id: string): UIRegion | undefined;
    pressed(id: string): boolean;
    /** Silent programmatic focus. May be set before drawing a page, reconciled at end(). */
    focus(id: string): void;
    /** Convert viewport pixels to the local coordinate space, including scaled or inset canvases. */
    local(clientX: number, clientY: number): {
        x: number;
        y: number;
    };
    /** Suppress activation during a move or up handler, e.g. when a drag or scroll wins. */
    suppressActivation(pointerId: number): void;
    private sendPointer;
    pointer(phase: UIPointerPhase, e: PointerEvent): boolean;
    wheel(e: WheelEvent): boolean;
    private command;
    key(e: KeyboardEvent): boolean;
    /** Poll once per UI frame, including while the simulation is paused. dt is in seconds. */
    gamepad(pad: Gamepad | null | undefined, dt: number): boolean;
    private clearHover;
    /** Clear all held pointers before emitting their cancellation callbacks. */
    cancel(): void;
    dispose(): void;
}
