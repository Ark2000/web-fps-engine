/**
 * CameraRig — WFE first-person grounded physical camera feel as layered additive channels over a base player pose:
 *
 *  - Locomotion: figure-8 stride cadence, lateral lean (`rollAngle`), damped crouch eye height,
 *    landing compression with spring recovery, idle breathing, and cadence-accurate `onFootstep` at every trough.
 *  - Impulse / trauma: critically damped angular + positional springs (`punch` / `jolt`) and trauma² noise shake.
 *  - Optical focus: spring zoom (`setZoom`) and soft attention pull (`lookAt`) that never fights player input.
 *
 * Angles passed to `punch`, `rollAngle` and FOV are in degrees; base yaw/pitch input is in radians (matching
 * `FirstPersonController.state`).
 */
import * as THREE from 'three/webgpu';
import type { Vec3Like } from '../world/SpatialWorld';
/** Damped harmonic spring on one scalar (semi-implicit Euler, sub-stepped for stability). */
export declare class Spring {
    value: number;
    velocity: number;
    target: number;
    /** Angular frequency ω (rad/s). */
    frequency: number;
    /** Damping ratio ζ (1 = critical). */
    damping: number;
    constructor(value?: number, frequency?: number, damping?: number);
    update(dt: number): number;
    /** Velocity impulse that yields a peak displacement ≈ `amount` for a critically damped spring. */
    kick(amount: number): void;
    reset(v?: number): void;
    get settled(): boolean;
}
/** Minimal pose input; `FirstPersonController.state` satisfies it directly. */
export interface CameraRigInput {
    /** Feet position. */
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    /** Horizontal velocity (m/s). */
    vx: number;
    vz: number;
    /** Vertical velocity (m/s); derived from y deltas when omitted. */
    vy?: number;
    grounded?: boolean;
    crouch?: boolean;
    sprint?: boolean;
    /** Base FOV in degrees (default rig `fov`). */
    fov?: number;
}
export type FootSide = 'left' | 'right';
/** Optional external locomotion layer. All distances are metres and angles
 * are radians. Values are unscaled; only the rig applies motionScale. */
export interface CameraGait {
    eyeHeight: number;
    bobPhase: number;
    bobWeight: number;
    bobX: number;
    bobY: number;
    forward: number;
    yaw: number;
    pitch: number;
    roll: number;
}
export interface CameraRigOptions {
    eyeHeight?: number;
    crouchEyeHeight?: number;
    /** Crouch transition rate (1/s, default 12). */
    crouchSpeed?: number;
    fov?: number;
    /** Distance per footstep (m) when walking (default 0.78; sprint ×1.25, crouch ×0.75). */
    stepLength?: number;
    /** Vertical bob amplitude at walk speed (m, default 0.032). */
    bobVertical?: number;
    /** Lateral bob amplitude at walk speed (m, default 0.022). */
    bobLateral?: number;
    /** Reference walk speed for bob scaling (m/s, default 2.3). */
    walkSpeed?: number;
    /** Max strafe roll in degrees (`cl_rollangle`, default 1.2). */
    rollAngle?: number;
    /** Strafe speed reaching full roll (`cl_rollspeed`, m/s, default 3.8). */
    rollSpeed?: number;
    /** Landing dip per m/s of fall speed (m, default 0.022), capped at `maxLandDip`. */
    landDip?: number;
    maxLandDip?: number;
    /** Minimum fall speed that triggers a landing (m/s, default 2.2). */
    landThreshold?: number;
    /** Max shake angles in degrees at trauma 1 (pitch, yaw, roll). */
    shakeAngles?: [number, number, number];
    /** Max shake translation at trauma 1 (m). */
    shakeOffset?: number;
    /** Trauma decay per second (default 0.9). */
    traumaDecay?: number;
    /** Global motion scale (accessibility "reduce motion"; 0 disables bob/roll/shake). */
    motionScale?: number;
    onFootstep?: (side: FootSide, speed: number) => void;
    onLand?: (fallSpeed: number) => void;
    seed?: number;
}
export interface CameraRigState {
    eyeHeight: number;
    bobPhase: number;
    bobWeight: number;
    bobX: number;
    bobY: number;
    roll: number;
    trauma: number;
    landOffset: number;
    speed: number;
    footsteps: number;
    grounded: boolean;
    fov: number;
}
export declare class CameraRig {
    readonly camera: THREE.PerspectiveCamera;
    readonly state: CameraRigState;
    readonly tune: Required<Omit<CameraRigOptions, 'onFootstep' | 'onLand' | 'seed'>>;
    onFootstep: CameraRigOptions['onFootstep'];
    onLand: CameraRigOptions['onLand'];
    readonly punchPitch: Spring;
    readonly punchYaw: Spring;
    readonly punchRoll: Spring;
    readonly punchPos: Spring;
    readonly fovKick: Spring;
    readonly zoom: Spring;
    readonly land: Spring;
    private lookTarget;
    private lookWeight;
    private lookSpeed;
    private lookBlend;
    private lookYaw;
    private lookPitch;
    private prevY;
    private airVy;
    private wasGrounded;
    private stepIndex;
    private readonly seeds;
    private lastFov;
    constructor(camera: THREE.PerspectiveCamera, o?: CameraRigOptions);
    /** Additive view punch in degrees (Source `ViewPunch`); optional FOV kick in degrees. */
    punch(pitch: number, yaw?: number, roll?: number, fovKick?: number): void;
    /** Positional kick along camera-down (m) — e.g. heavy door slam rattling the view. */
    jolt(amount: number): void;
    /** Add shake trauma (0..1, accumulates & clamps). Shake strength is trauma². */
    addTrauma(amount: number): void;
    /** Spring zoom by `fovDelta` degrees (negative = zoom in). 0 releases. */
    setZoom(fovDelta: number, frequency?: number): void;
    /** Soft attention pull toward a world point (weight 0..1 of the full angle). `null` releases. */
    lookAt(target: Vec3Like | null, weight?: number, speed?: number): void;
    /** Trigger a landing explicitly (when the game knows the fall speed). */
    landed(fallSpeed: number): void;
    /** Reset transient motion (teleports, cutscene exit). */
    reset(): void;
    update(dt: number, input: CameraRigInput, elapsed?: number, gait?: CameraGait): void;
}
/** Smooth 1D pseudo-noise in [-1, 1] (sum of incommensurate sines; cheap, allocation-free). */
export declare function noise1(t: number): number;
