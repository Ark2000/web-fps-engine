import * as THREE from 'three/webgpu';
import type { InstanceHandle, InstancePool } from '../../render/InstancePool';
import { SpatialWorld } from '../../world/SpatialWorld';
export declare function boxPoints(w: number, h: number, d: number): THREE.Vector3[];
export declare function cylPoints(rad: number, h: number, k?: number): THREE.Vector3[];
export interface PhysicsActor {
    x: number;
    z: number;
    vx: number;
    vz: number;
    r: number;
    top: number;
    player?: boolean;
}
export interface HoldTarget {
    target: THREE.Vector3;
    strain?: number;
}
export interface BodyOptions {
    size: [number, number, number];
    mass?: number;
    points?: THREE.Vector3[];
    kind?: string;
    label?: string;
    breakable?: boolean;
    shelf?: {
        open: boolean;
    } | null;
    bounce?: number;
    friction?: number;
    pool?: InstancePool;
    handle?: InstanceHandle;
    scale?: THREE.Vector3;
}
export interface RigidBody {
    mesh: THREE.Object3D | null;
    pool: InstancePool | null;
    handle: InstanceHandle;
    scale: THREE.Vector3;
    points: THREE.Vector3[];
    pos: THREE.Vector3;
    q: THREE.Quaternion;
    v: THREE.Vector3;
    w: THREE.Vector3;
    invMass: number;
    mass: number;
    invI: THREE.Vector3;
    radius: number;
    flat: number;
    half: number;
    kind: string;
    label?: string;
    breakable: boolean;
    carry: boolean;
    sleeping: boolean;
    idle: number;
    heard: number;
    thrown: boolean;
    gone: boolean;
    shelf: {
        open: boolean;
    } | null;
    e: number;
    mu: number;
}
/**
 * DOM-free sequential-impulse rigid-body solver for clutter & throwable props.
 * Upgrades Signal's original solver:
 *  - Broadphase backed by SpatialWorld.query with preallocated Int32Array (zero Set/Map allocs)
 *  - Optional InstancePool target (260 clutter props in ~5 draw calls instead of 260)
 *  - Wall-safe shove (no kicking props through walls into the void)
 */
export declare class PhysicsWorld {
    readonly spatial: SpatialWorld;
    readonly bodies: RigidBody[];
    readonly dynamic: {
        min: [number, number, number];
        max: [number, number, number];
    }[];
    held: RigidBody | null;
    time: number;
    onImpact: ((b: RigidBody, speed: number, actor?: PhysicsActor) => void) | null;
    onBreak: ((b: RigidBody) => void) | null;
    private readonly queryBuf;
    private readonly push;
    constructor(spatial?: SpatialWorld);
    solid(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number;
    add(target: THREE.Object3D | {
        position: THREE.Vector3;
        quaternion: THREE.Quaternion;
    }, o: BodyOptions): RigidBody;
    private syncVisual;
    wake(b: RigidBody): void;
    step(dt: number, actors?: readonly PhysicsActor[], hold?: HoldTarget | null): void;
    private integrate;
    private inertia;
    private impulse;
    private testBox;
    private collide;
    shatter(b: RigidBody): void;
    private pairs;
    private shove;
    pick(origin: THREE.Vector3, dir: THREE.Vector3, reach?: number): RigidBody | null;
    grab(b: RigidBody): void;
    release(v?: THREE.Vector3): void;
}
