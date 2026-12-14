/**
 * ViewModel — first-person held object rig (flashlight, keycard, radio, tool) parented to the camera.
 * Inertial mouse-look sway, locomotion bob phase-offset from the head bob, and spring-animated
 * `equip()` / `holster()` / `useImpulse()`.
 */
import * as THREE from 'three/webgpu';
import type { Vec3Like } from '../world/SpatialWorld';
import { Spring } from './CameraRig';
export type ViewModelState = 'holstered' | 'equipping' | 'ready' | 'holstering';
export interface ViewModelOptions {
    /** Rest offset in camera space (m). */
    offset?: Vec3Like;
    /** Look sway strength (default 1). */
    sway?: number;
    /** Max sway angle in radians (default 0.09). */
    maxSway?: number;
    /** Bob amount (default 1). */
    bob?: number;
    /** Phase offset vs the head bob (radians, default 0.65). */
    bobPhaseOffset?: number;
    /** Equip/holster spring frequency (default 9). */
    equipFrequency?: number;
    /** Global motion scale (accessibility). */
    motionScale?: number;
}
export interface ViewModelInput {
    /** Look delta this frame (radians), as fed to the controller. */
    lookDx?: number;
    lookDy?: number;
    /** Horizontal speed (m/s). */
    speed?: number;
    /** Head bob phase from `CameraRig.state.bobPhase` (keeps hands in sync with steps). */
    bobPhase?: number;
    /** Bob weight 0..1.4 from `CameraRig.state.bobWeight`. */
    bobWeight?: number;
    sprint?: boolean;
    crouch?: boolean;
}
export declare class ViewModel {
    /** Attach to the camera: `camera.add(viewModel.root)`. */
    readonly root: THREE.Group<THREE.Object3DEventMap>;
    /** Inner pivot that receives sway/bob/equip transforms; held models are parented here. */
    readonly pivot: THREE.Group<THREE.Object3DEventMap>;
    readonly offset: THREE.Vector3;
    sway: number;
    maxSway: number;
    bob: number;
    bobPhaseOffset: number;
    motionScale: number;
    state: ViewModelState;
    model: THREE.Object3D | null;
    readonly swayYaw: Spring;
    readonly swayPitch: Spring;
    readonly swayRoll: Spring;
    /** 1 = fully lowered (holstered), 0 = raised. */
    readonly lower: Spring;
    readonly kickBack: Spring;
    readonly kickPitch: Spring;
    private ownPhase;
    private sprintBlend;
    private onHolstered;
    private pendingModel;
    constructor(o?: ViewModelOptions);
    /** Reset secondary motion on a teleport or a replay boundary. Keep the
     * mounted model, discard any pending swap and deferred holster callback. */
    reset(raised?: boolean): void;
    /** Set the held model without animation. */
    setModel(obj: THREE.Object3D | null): void;
    /** Raise (optionally swapping to a new model; holsters the current one first if needed). */
    equip(obj?: THREE.Object3D | null): void;
    holster(onDone?: () => void): void;
    /** Short recoil/press animation (pressing a button, swiping a card, clicking the flashlight). */
    useImpulse(strength?: number): void;
    get isReady(): boolean;
    update(dt: number, i?: ViewModelInput): void;
}
