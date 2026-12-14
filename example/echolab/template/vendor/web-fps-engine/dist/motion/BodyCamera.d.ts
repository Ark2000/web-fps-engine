import type { LookRates } from '../ui/Input';
import type { FirstPersonController, MoveInput } from '../world/FirstPersonController';
import { CameraRig, type CameraGait } from './CameraRig';
/** A slow inspection walk. Copy these metre/second values into a controller
 * or use your game's own locomotion tuning with the same camera. */
export declare const BODY_CAMERA: Readonly<{
    eye: number;
    crouchEye: number;
    radius: number;
    walkSpeed: number;
    sprintSpeed: number;
    crouchSpeed: number;
    fov: number;
    sprintFov: number;
    zoomFov: number;
    zoomSpeed: number;
    minPitch: number;
    maxPitch: number;
}>;
/** Call on initialisation and viewport changes, then use Input.lookRadians.
 * The short axis, not pixel density or monitor DPI, controls finger travel. */
export declare function bodyCameraInput(width: number, height: number): LookRates & {
    radius: number;
    deadzone: number;
    fov: number;
};
export interface BodyCameraOptions {
    /** Response rates in reciprocal seconds. */
    lookResponse?: number;
    startResponse?: number;
    brakeResponse?: number;
    postureResponse?: number;
    /** Optional deterministic variation between footsteps. */
    seed?: number;
    /** Scale gait without changing walk speed or the total number of contacts. */
    sway?: number;
}
export interface BodyCameraSignals {
    /** 0..1, deepens breathing while keeping aim input independent. */
    stress?: number;
    holdBreath?: boolean;
    /** Additional angular travel in radians over this frame from continuous
     * devices. Use the optional pan output of Input.lookRadians. */
    pan?: {
        dx: number;
        dy: number;
    };
}
/** First-person locomotion and a replaceable pose for CameraRig. Neither
 * input events nor a rendering context are required. Call update INSTEAD
 * of updating the controller and rig separately, or split advance / pose
 * around portals and scripted relocations. A hard teleport needs reset().
 *
 * The character and the eye have separate collision queries. A footstep
 * belongs to the distance the body covered, even with zero camera motion. */
export declare class BodyCamera {
    readonly controller: FirstPersonController;
    readonly rig: CameraRig;
    readonly tune: Required<BodyCameraOptions>;
    readonly gait: CameraGait;
    /** Actual sight rotation for first-person arms, in radians this frame. */
    readonly look: {
        dx: number;
        dy: number;
    };
    /** Smoothed, not Boolean. Useful for mixing posture-specific audio. */
    posture: number;
    exertion: number;
    distance: number;
    speed: number;
    private clock;
    private stride;
    private phase;
    private floor;
    private grade;
    private lean;
    private headSpeed;
    private yawDebt;
    private pitchDebt;
    private respiration;
    private air;
    private pulse;
    private readonly heel;
    private readonly tilt;
    constructor(controller: FirstPersonController, rig: CameraRig, o?: BodyCameraOptions);
    /** Forget pending input on focus loss. The pose stays frozen while the
     * overlay is open. Resuming never plays buffered mouse travel. */
    stop(): void;
    reset(): void;
    update(dt: number, input: MoveInput, signals?: BodyCameraSignals): void;
    advance(dt: number, input: MoveInput, signals?: BodyCameraSignals): void;
    private integrate;
    private sample;
    /** Apply gameplay impulses and focus after computing the gait. Apply any
     * scripted sequence after this method and use the final camera for picks. */
    pose(dt: number, elapsed?: number): void;
}
