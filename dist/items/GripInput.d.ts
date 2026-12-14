import type { Input } from '../ui/Input';
import type { GripSource } from './PhysicalInteraction';
export interface GripHandler {
    /** Return true only for a target you can grab. For centred input use
     * the crosshair, otherwise hit-test event.clientX/Y against the scene. */
    start(source: GripSource, event: PointerEvent | null, centered: boolean): boolean;
    /** Unscaled relative motion, right/down, in CSS pixels. */
    move(dx: number, dy: number): void;
    /** A cancellation must never trigger a tap or commit a mechanism. */
    end(cancel: boolean, stamp?: number): void;
}
export type GripPhase = 'down' | 'move' | 'up' | 'cancel';
export interface GripInputOptions {
    /** Mouse / pen button to try before normal WFE input. Default left. */
    button?: number;
    /** Canvas action to try as a centred grip. Default 'use'. */
    action?: string;
    /** WFE action bound to a gamepad trigger. Default 'gripTrigger'. */
    trigger?: string;
    /** CSS pixels per second at full stick deflection. */
    padSpeed?: number;
}
/**
 * Optional input layer for physical interactions. Attach once to WFE Input.
 * The first accepted pointer owns the grip. Other input remains available
 * for movement, action bindings and menu navigation. Canvas hosts own
 * hit-testing and capture for their own buttons. Pair endFrame, releaseAll
 * and dispose with the matching WFE Input calls.
 */
export declare class GripInput {
    private readonly input;
    private readonly handler;
    private owner;
    private readonly cleanup;
    private readonly held;
    private readonly edges;
    private readonly action;
    private readonly trigger;
    private readonly padSpeed;
    private waitForNeutral;
    private waitForTrigger;
    private disposed;
    constructor(input: Input, handler: GripHandler, options?: GripInputOptions);
    get source(): GripSource | null;
    private start;
    private sample;
    /** Terminate on loss of reach, forced handoff or a blocked interaction. */
    cancelGrip(): void;
    /** Route a Canvas control by its original name until pointerup or cancel.
     * A declined grip becomes a regular action, including taps between frames. */
    canvasButton(name: string, phase: GripPhase, e: PointerEvent): boolean;
    /** Canvas-only state. Combine with the corresponding Input methods. */
    down(name: string): boolean;
    pressed(name: string): boolean;
    /**
     * Pass the separate continuous pan from Input.lookRadians and the stick
     * rate times user gain. This consumes the pan in place during a pad drag
     * and until neutral, so releasing the trigger never whips the camera.
     */
    padGrip(pan: {
        dx: number;
        dy: number;
    }, radiansPerSecond: number): boolean;
    endFrame(): void;
    releaseAll(): void;
    dispose(): void;
}
