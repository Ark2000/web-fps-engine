/**
 * CarryController — Source-style `+use` pick up / carry / rotate / drop / throw.
 *
 * Two back-ends:
 *  - `PhysicsWorld` rigid bodies: the controller computes a wall-safe hold target and hands it to
 *    `physics.step(dt, actors, carry.holdTarget)`; drop/throw go through `physics.release()`.
 *  - Plain `THREE.Object3D`s registered with `register()`: spring-followed kinematically, and after release they
 *    fall/slide with a tiny built-in ballistic integrator against `SpatialWorld` raycasts.
 *
 * Both keep held items from clipping through walls: the hold distance is pulled back to the first wall hit along
 * the view ray, and a line-of-sight check from the eye pulls the object back if it ends up behind geometry.
 */
import * as THREE from 'three/webgpu';
import type { HoldTarget, PhysicsWorld, RigidBody } from '../plugins/physics/PhysicsWorld';
import { type SpatialWorld } from '../world/SpatialWorld';
export interface CarryableOptions {
    id?: string;
    /** Bounding radius (m, default from the object's bounding sphere, min 0.08). */
    radius?: number;
    /** kg — heavier objects follow more lazily and throw slower (default 2). */
    mass?: number;
    /** Override hold distance for this object. */
    holdDistance?: number;
}
export interface Carryable {
    id: string;
    object: THREE.Object3D;
    radius: number;
    mass: number;
    holdDistance?: number;
    velocity: THREE.Vector3;
    /** Loose (released, still settling). */
    loose: boolean;
    enabled: boolean;
}
export type Held = {
    kind: 'object';
    item: Carryable;
} | {
    kind: 'body';
    body: RigidBody;
};
export interface CarryControllerOptions {
    world?: SpatialWorld;
    physics?: PhysicsWorld;
    /** Pick-up reach (m, default 2.2). */
    reach?: number;
    /** Default hold distance from the eye (m, default 1.25). */
    holdDistance?: number;
    /** Minimum hold distance when pulled back by walls (default 0.45). */
    minDistance?: number;
    /** Distance between object and target that auto-drops (default 0.85). */
    breakDistance?: number;
    /** Seconds the stretch may last before dropping (default 0.18). */
    breakTime?: number;
    /** Follow stiffness for plain objects (1/s, default 16). */
    stiffness?: number;
    /** Throw speed for a 1 kg object (m/s, default 8). */
    throwSpeed?: number;
    /** Gravity for loose plain objects (default 9.8). */
    gravity?: number;
    /** Collision mask for wall pull-back (default MASK_SOLID). */
    mask?: number;
    onPickup?: (h: Held) => void;
    onDrop?: (h: Held, thrown: boolean) => void;
    onImpact?: (item: Carryable, speed: number) => void;
}
export declare class CarryController {
    readonly world: SpatialWorld | null;
    readonly physics: PhysicsWorld | null;
    readonly items: Carryable[];
    /** Pass to `physics.step(dt, actors, carry.holdTarget)` while holding a body. */
    readonly holdTarget: HoldTarget;
    reach: number;
    holdDistance: number;
    minDistance: number;
    breakDistance: number;
    breakTime: number;
    stiffness: number;
    throwSpeed: number;
    gravity: number;
    mask: number;
    onPickup: CarryControllerOptions['onPickup'];
    onDrop: CarryControllerOptions['onDrop'];
    onImpact: CarryControllerOptions['onImpact'];
    held: Held | null;
    /** Current (wall-limited) hold distance. */
    distance: number;
    /** Held object's rotation relative to the view yaw (kept while carrying, like Source). */
    private readonly relQuat;
    private readonly viewYawQuat;
    private stretch;
    private readonly lastEye;
    private readonly lastDir;
    constructor(o?: CarryControllerOptions);
    get isHolding(): boolean;
    /** Register a plain (non-physics) object as carryable. */
    register(object: THREE.Object3D, o?: CarryableOptions): Carryable;
    unregister(c: Carryable): void;
    /** Ray-pick the nearest carryable (physics bodies first) within reach. */
    pick(eye: THREE.Vector3, dir: THREE.Vector3): Held | null;
    /** `+use` press: pick up what's under the crosshair, or drop what's held. Returns true if something changed. */
    use(eye: THREE.Vector3, dir: THREE.Vector3, viewYaw?: number): boolean;
    pickup(h: Held, eye?: THREE.Vector3, viewYaw?: number): void;
    /** Soft drop (keeps a little of the carry velocity). */
    drop(): void;
    /** Throw along the last view direction. */
    throw(strength?: number): void;
    /** Rotate the held object (radians) around the view up / right axes. */
    rotate(yaw: number, pitch?: number): void;
    /**
     * Per frame. `eye` = camera world position, `dir` = unit view direction, `viewYaw` = player yaw (radians).
     * Zero allocations.
     */
    update(dt: number, eye: THREE.Vector3, dir: THREE.Vector3, viewYaw?: number): void;
    private release;
    /** Minimal ballistic settle for released plain objects. */
    private updateLoose;
}
