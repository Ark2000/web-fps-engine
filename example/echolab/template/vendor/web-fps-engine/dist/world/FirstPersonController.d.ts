import type * as THREE from 'three/webgpu';
import { type SpatialWorld } from './SpatialWorld';
export interface MoveInput {
    forward: number;
    right: number;
    lookDx: number;
    lookDy: number;
    sprint: boolean;
    crouch: boolean;
    zoom?: boolean;
}
export interface ControllerTune {
    eye?: number;
    crouchEye?: number;
    radius?: number;
    walkSpeed?: number;
    sprintSpeed?: number;
    crouchSpeed?: number;
    zoomSpeed?: number;
    accel?: number;
    bobAmp?: number;
    stepLength?: number;
    crouchStepLength?: number;
    fov?: number;
    sprintFov?: number;
    zoomFov?: number;
    minPitch?: number;
    maxPitch?: number;
    mask?: number;
}
export interface ControllerState {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    vx: number;
    vz: number;
    eyeHeight: number;
    moving: boolean;
    sprint: boolean;
    crouch: boolean;
    step: boolean;
    pace: number;
    bob: number;
    fov: number;
}
/**
 * DOM-free first-person movement & camera controller.
 * Reuses a single `state` object for zero per-frame allocations.
 */
export declare class FirstPersonController {
    readonly world: SpatialWorld;
    readonly tune: Required<ControllerTune>;
    readonly state: ControllerState;
    private strideDist;
    private kick;
    constructor(world: SpatialWorld, tune?: ControllerTune);
    update(dt: number, input: MoveInput): void;
    applyCamera(cam: THREE.PerspectiveCamera, motionScale?: number, shake?: number): void;
    snapshot(): [number, number, number, number, number];
    restore(a: readonly number[]): void;
}
