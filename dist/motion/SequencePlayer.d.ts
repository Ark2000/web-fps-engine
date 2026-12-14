/**
 * SequencePlayer — choreographed camera timeline (Source `point_viewcontrol` + `logic_choreographed_scene`).
 *
 * Keys carry position + (lookAt | euler) + fov + roll, interpolated with Catmull-Rom (or linear) splines and
 * per-segment easing. Timed events fire Entity I/O, SFX, captions, camera punches or callbacks.
 *
 * Blending: call `update(dt)` AFTER your normal player-camera update. The player pose currently on the camera
 * is read every frame and the sequence pose is blended over it with weight `blendIn × blendOut`, so entering and
 * leaving a sequence is seamless and player control resumes without a snap.
 */
import * as THREE from 'three/webgpu';
import type { EntityBus } from '../scene/EntityBus';
import type { Vec3Like } from '../world/SpatialWorld';
export type EaseName = 'linear' | 'in' | 'out' | 'inOut' | 'smooth' | 'hold';
type V3 = Vec3Like | readonly [number, number, number];
export interface SequenceKey {
    time: number;
    pos: V3;
    /** Look-at point (interpolated as a spline too). */
    lookAt?: V3;
    /** Alternative to lookAt: [pitch, yaw, roll] in degrees. */
    euler?: readonly [number, number, number];
    /** Degrees. */
    fov?: number;
    /** Extra roll in degrees (with lookAt). */
    roll?: number;
    /** Easing for the segment starting at this key (default 'linear'). */
    ease?: EaseName;
}
export type SequenceEvent = {
    time: number;
    type: 'fire';
    target: string;
    action: string;
    arg?: unknown;
} | {
    time: number;
    type: 'output';
    source: string;
    output: string;
    arg?: unknown;
} | {
    time: number;
    type: 'sfx';
    sound: string;
    at?: V3;
    gain?: number;
} | {
    time: number;
    type: 'caption';
    text: string;
    duration?: number;
} | {
    time: number;
    type: 'punch';
    pitch?: number;
    yaw?: number;
    roll?: number;
    fov?: number;
    trauma?: number;
} | {
    time: number;
    type: 'call';
    fn: () => void;
};
export interface SequenceDef {
    id?: string;
    keys: readonly SequenceKey[];
    events?: readonly SequenceEvent[];
    /** Seconds to blend from the player camera (default 0.6). */
    blendIn?: number;
    /** Seconds to blend back to the player camera (default 0.6). */
    blendOut?: number;
    interpolation?: 'catmull' | 'linear';
    /** Restart at the end instead of blending out. */
    loop?: boolean;
    /** Playback rate (default 1). */
    speed?: number;
}
export interface PunchTarget {
    punch(pitch: number, yaw?: number, roll?: number, fov?: number): void;
    addTrauma?(amount: number): void;
}
export interface SequencePlayerOptions {
    bus?: EntityBus;
    rig?: PunchTarget;
    onSfx?: (sound: string, at: Vec3Like | undefined, gain: number) => void;
    onCaption?: (text: string, duration: number) => void;
    onEvent?: (e: SequenceEvent) => void;
}
export declare function applyEase(name: EaseName, t: number): number;
/** Uniform Catmull-Rom between p1 and p2. */
export declare function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number;
export declare class SequencePlayer {
    readonly camera: THREE.PerspectiveCamera;
    bus: EntityBus | null;
    rig: PunchTarget | null;
    onSfx: SequencePlayerOptions['onSfx'];
    onCaption: SequencePlayerOptions['onCaption'];
    onEvent: SequencePlayerOptions['onEvent'];
    onComplete: ((id: string | undefined) => void) | null;
    /** Playhead (seconds into the track). */
    time: number;
    /** Current blend weight of the sequence over the player camera (0..1). */
    weight: number;
    private phase;
    private paused;
    private seq;
    private blendT;
    private outT;
    private nextEvent;
    private playerFov;
    private writtenFov;
    constructor(camera: THREE.PerspectiveCamera, o?: SequencePlayerOptions);
    get isPlaying(): boolean;
    get isPaused(): boolean;
    get duration(): number;
    get id(): string | undefined;
    play(def: SequenceDef): void;
    pause(): void;
    resume(): void;
    /** Immediate halt; camera control returns to the player on the next frame. Does not call onComplete. */
    stop(): void;
    /**
     * Skip to the end: remaining game-state events (`fire`, `output`, `call`) still run so logic stays consistent;
     * SFX/captions/punches are dropped. Keep the playhead on the visible frame
     * so the camera and all time-synchronised props blend out from that frame.
     */
    skip(): void;
    /** Sample the track pose at `t` into `pos`/`quat`; returns FOV. Zero allocations. */
    sample(t: number, pos: THREE.Vector3, quat: THREE.Quaternion): number;
    /** Returns true while the sequence controls (or partially controls) the camera. */
    update(dt: number): boolean;
    /** Dispatch every not-yet-fired event with time <= t, in order. */
    private fireEvents;
    private dispatch;
}
export {};
