import { Quaternion, Vector3, type PerspectiveCamera } from 'three/webgpu';
/** Local transform and vertical field of view (degrees). Both a pose and a
 * PerspectiveCamera can be passed as a source or a live destination. */
export type CameraPoseLike = Pick<PerspectiveCamera, 'position' | 'quaternion' | 'fov'>;
export declare class CameraPose implements CameraPoseLike {
    readonly position: Vector3;
    readonly quaternion: Quaternion;
    fov: number;
    constructor(source?: CameraPoseLike);
    copy(source: CameraPoseLike): this;
    blend(from: CameraPoseLike, to: CameraPoseLike, weight: number): this;
    /** Commit before doing screen-space picking, audio or viewmodel updates. */
    apply(camera: PerspectiveCamera): void;
}
export interface CameraTransitionOptions {
    /** Duration in seconds. Zero finishes on the next update. */
    duration?: number;
    /** Defaults to the camera's displayed pose. Copied when start is called. */
    from?: CameraPoseLike;
    /** Customise intermediate samples, e.g. to duck under a lintel. The pose
     * already contains the eased blend. Only mutate the first argument. */
    path?: (pose: CameraPose, weight: number, from: CameraPoseLike, to: CameraPoseLike, progress: number) => void;
}
/** A finite, interruptible hand-off to a moving camera, driven entirely by
 * simulation time. Start before the new owner writes its first pose. */
export declare class CameraTransition {
    readonly camera: PerspectiveCamera;
    private readonly source;
    private readonly pose;
    private readonly lastTurn;
    private readonly halfway;
    private path?;
    private elapsed;
    private duration;
    private running;
    private paused;
    private fraction;
    constructor(camera: PerspectiveCamera);
    get active(): boolean;
    get progress(): number;
    get weight(): number;
    /** Replaces any previous motion, including a paused one. */
    start({ duration, from, path }?: CameraTransitionOptions): void;
    pause(): void;
    resume(): void;
    /** Release ownership without touching the current camera transform. */
    cancel(): void;
    /** Re-read the destination each frame. It may be the output camera itself
     * when a rig writes its unblended pose before each call. No frame allocations.
     * Returns true while another update is needed. */
    update(dt: number, to: CameraPoseLike): boolean;
}
