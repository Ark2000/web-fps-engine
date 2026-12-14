/**
 * TouchPad: the union of the three games' touch schemes.
 *
 * - Left half: movement stick, floating (appears under the thumb) or fixed (anchored bottom-left).
 * - Right half: drag to look (accumulated pixels, read with `look(out)`), quick tap = "use".
 * - Optional on-screen buttons are game DOM: bind them through `Input` actions (`touch: '#selector'`).
 *
 * Pointer Events only (`pointerType === 'touch'`), so mouse and pen never trigger it.
 */
export interface TouchPadOptions {
    /** Surface receiving touches (usually the canvas or a full-screen layer). */
    element: HTMLElement;
    /** 'floating' (default) re-centres under the first touch; 'fixed' stays at `fixedAt`. */
    mode?: 'floating' | 'fixed';
    /** Stick travel radius in CSS px (default 56). */
    radius?: number;
    /** Normalized deadzone (default 0.12). */
    deadzone?: number;
    /** Fixed stick centre, px from the element's left and bottom edges (default { x: 96, y: 112 }). */
    fixedAt?: {
        x: number;
        y: number;
    };
    /** Fraction of the width owned by the stick side (default 0.5). */
    split?: number;
    /** Look multiplier applied to touch pixels (default 1). */
    lookScale?: number;
    /** Tap thresholds (default 240 ms, 12 px). */
    tapMs?: number;
    tapPx?: number;
    /** Called on a right-side tap with element-relative coordinates. */
    onTap?: (x: number, y: number) => void;
    /** Render a minimal stick visual (`.wfe-stick` / `.wfe-knob`, restylable) — default true. */
    visual?: boolean;
}
export declare class TouchPad {
    /** Stick vector, x right, y forward (screen up), magnitude ≤ 1 after deadzone remap. */
    readonly stick: {
        x: number;
        y: number;
        active: boolean;
    };
    /** Becomes true on the first touch (games switch HUD hints on it). */
    used: boolean;
    enabled: boolean;
    private readonly el;
    private readonly mode;
    private radius;
    private dead;
    private readonly fixedAt;
    private readonly split;
    private readonly lookScale;
    private readonly tapMs;
    private readonly tapPx;
    private readonly onTap?;
    private move;
    private lookT;
    private cx;
    private cy;
    private dx;
    private dy;
    private taps;
    private base;
    private knob;
    private readonly cleanup;
    constructor(o: TouchPadOptions);
    /** Accumulated look pixels since the last call (added to `out`, then zeroed). Zero allocation. */
    look(out: {
        dx: number;
        dy: number;
    }): void;
    /** Whether a tap happened since the last call. */
    consumeTap(): boolean;
    /** Release every touch (blur, overlay opened). */
    readonly reset: () => void;
    dispose(): void;
    private listen;
    private local;
    private readonly onDown;
    private readonly onMove;
    private readonly onUp;
    /** Recalibrate after rotation or a profile switch, without replacing
     * pointer listeners or stealing an active right-hand drag. */
    setStick(radius: number, deadzone?: number): void;
    private updateStick;
    private buildVisual;
    private paint;
}
