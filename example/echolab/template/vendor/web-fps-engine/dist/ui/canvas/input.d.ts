import type { UIRect } from './geometry.js';
export type UIDirection = 'left' | 'right' | 'up' | 'down';
export type UIPointerPhase = 'down' | 'move' | 'up' | 'cancel';
/** One visible, named interaction target. Register in paint order. */
export interface UIRegion extends UIRect {
    id: string;
    label: string;
    disabled?: boolean;
    focusable?: boolean;
    /** Left and right change a value instead of navigating away. */
    adjustable?: boolean;
    /** Optional local hit clip in addition to the surface's current clip. */
    clip?: UIRect;
    /** Explicit neighbours override geometric navigation, e.g. in an irregular inventory grid. */
    neighbors?: Partial<Record<UIDirection, string>>;
}
export interface UIEvent {
    type: UIPointerPhase | 'activate' | 'focus' | 'adjust' | 'scroll';
    /** Empty for wheel events on the background. */
    id: string;
    x: number;
    y: number;
    /** Logical pixels for scroll, -1 or +1 for adjust. */
    delta?: number;
    region?: UIRegion;
    original?: PointerEvent | KeyboardEvent | WheelEvent;
    source?: 'pointer' | 'keyboard' | 'gamepad' | 'wheel';
}
export declare function canFocus(r: UIRegion): boolean;
export type Navigation = UIDirection | 'next' | 'previous' | 'first' | 'last';
/** Use the nearest forward target. Prefer the same column/row over a short diagonal jump. */
export declare function navigate(regions: readonly UIRegion[], from: UIRegion | undefined, nav: Navigation): UIRegion | undefined;
export type PadAction = UIDirection | 'accept' | 'back';
/** Host-polled standard gamepad. Only direction keys repeat on the supplied simulation clock. */
export declare class PadState {
    private held;
    private direction?;
    private wait;
    read(pad: Gamepad | null | undefined, dt: number): PadAction | undefined;
}
