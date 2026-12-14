import { Vector3, type Camera } from 'three/webgpu';
import { type SpatialWorld, type Vec3Like } from '../world/SpatialWorld';
export interface ViewLightMountOptions {
    /** Unobstructed camera-local offset. Negative Z points forward. Positive Z is invalid. */
    offset?: Vec3Like;
    /** Distance from the eye where the mount reaches the eye. Default 0.36 m. */
    retractAt?: number;
    /** Clearance for the full offset. Default 1 m. */
    extendAt?: number;
    /** Convergence range for the centre ray. Default 8 m. */
    range?: number;
    /** Offset recovery rate per second. Default 16. */
    response?: number;
    /** Optional horizontal floor when it has no collision box. */
    floorY?: number;
    /** Defaults to MASK_SOLID. */
    mask?: number;
}
/**
 * Places a virtual light in the free space around the eye, independently of
 * first-person meshes, their scale and their equip animation. World units
 * match SpatialWorld. The returned vectors are reused and in world space.
 */
export declare class ViewLightMount {
    readonly origin: Vector3;
    readonly direction: Vector3;
    /** Depth of the centre-ray hit, capped at range. */
    distance: number;
    /** Fraction of retraction, from open space (0) to the eye (1). */
    near: number;
    private readonly eye;
    private readonly rotation;
    private readonly offset;
    private readonly retractAt;
    private readonly extendAt;
    private readonly range;
    private readonly response;
    private readonly floorY?;
    private readonly mask;
    private readonly neighbors;
    private readonly hit;
    private initialized;
    constructor(options?: ViewLightMountOptions);
    /** Discard recovery history before a cut or teleport. */
    reset(): void;
    /**
     * Update after the camera and moving colliders. Optional surfaceDepth is
     * an extra centre-ray hit (e.g. a protruding handle outside a walk box).
     */
    update(dt: number, camera: Camera, world: SpatialWorld, surfaceDepth?: number): this;
}
