import * as THREE from 'three/webgpu';
import type { SpatialWorld, Vec3Like } from '../world/SpatialWorld';
export interface LoopTriggerSpec {
    id: string;
    /** Axis-aligned trigger box `[minX, minY, minZ]`..`[maxX, maxY, maxZ]`. */
    min: [number, number, number];
    max: [number, number, number];
    /** Relative offset applied seamlessly to the player position when triggered. */
    offset: [number, number, number];
    /** Optional minimum travel direction dot check (`[dx, dy, dz]`) so walking backwards doesn't misfire. */
    direction?: [number, number, number];
    /** Cooldown in seconds before this seam can fire again (default 0.35). */
    cooldown?: number;
    /** Maximum times this loop fires (0 / undefined = infinite). */
    maxLoops?: number;
    /** Callback invoked on every seamless shift with the cumulative loop count. */
    onLoop?: (count: number, playerPos: Vec3Like) => void;
}
/**
 * Seamless non-Euclidean spatial distortion controller.
 * Shifts player coordinates by an exact architectural repeat vector when crossing an invisible seam,
 * creating lengthening corridors, endless aisles, impossible floors, and false exits with zero visual pop.
 */
export declare class SeamlessLoopSystem {
    private readonly zones;
    add(spec: LoopTriggerSpec): this;
    setEnabled(id: string, enabled: boolean): void;
    getCount(id: string): number;
    reset(id?: string): void;
    /**
     * Evaluate seams against `playerPos` (mutated in-place on shift) and optional movement `velocity`.
     * Returns the triggered zone id, or `null` if no shift occurred.
     */
    update(dt: number, playerPos: Vec3Like, velocity?: Vec3Like): string | null;
}
export interface EscalatorSpec {
    id: string;
    /** Bottom landing center `[x, y, z]`. */
    start: [number, number, number];
    /** Top landing center `[x, y, z]`. */
    end: [number, number, number];
    /** Tread width in meters (default 1.35). */
    width?: number;
    /** Belt speed in m/s; positive = start->end (up), negative = end->start (down). Default 0.72. */
    speed?: number;
    /** Number of visible instanced steps (default 26). */
    stepCount?: number;
    /** Step material (optional; creates a metallic ribbed fallback if omitted). */
    stepMaterial?: THREE.Material;
    /** Balustrade/frame material (optional). */
    frameMaterial?: THREE.Material;
    /** Optional glass side panel material. */
    glassMaterial?: THREE.Material;
}
/**
 * Working instanced mall escalator: animated cycling steps, height query for FirstPersonController,
 * smooth player transport along the incline, and optional speed/direction reversal.
 */
export declare class Escalator {
    readonly id: string;
    readonly group: THREE.Group;
    readonly steps: THREE.InstancedMesh;
    readonly start: THREE.Vector3;
    readonly end: THREE.Vector3;
    readonly width: number;
    speed: number;
    running: boolean;
    private readonly dir;
    private readonly right;
    private readonly horizDir;
    private readonly length;
    private readonly horizLen;
    private readonly stepCount;
    private phase;
    private readonly dummy;
    constructor(spec: EscalatorSpec);
    /** Advance animated steps and transport `playerPos` if standing on the escalator. Returns true if riding. */
    update(dt: number, playerPos?: Vec3Like): boolean;
    /** Height query compatible with `FirstPersonController` (`heightAt(x, z, curY)`). */
    heightAt(x: number, z: number, currentY: number): number | null;
    private projectParam;
    private syncSteps;
}
export interface WatchedEntitySpec {
    id: string;
    /** World position of the entity (can be mutated when it shifts). */
    position: THREE.Vector3;
    /** Bounding radius for frustum margin (default 0.55). */
    radius?: number;
    /** Eye-height offset for LOS raycast (default 1.35). */
    eyeOffset?: number;
    /** Minimum unwatched seconds before `onUnwatched` fires (default 0.45). */
    unwatchedDelay?: number;
    /** Maximum distance from camera where the entity can react (default 32). */
    maxDistance?: number;
    /** Minimum distance so it never teleports directly inside the player (default 2.4). */
    minDistance?: number;
    /** Callback fired once each time the entity transitions from watched -> unwatched for `unwatchedDelay`. */
    onUnwatched?: (id: string, state: WatchedEntityState) => void;
}
export interface WatchedEntityState {
    id: string;
    watched: boolean;
    everWatched: boolean;
    unwatchedSeconds: number;
    shiftCount: number;
}
/**
 * Tracks whether entities (such as mannequins or shuttered storefronts) are inside the player's
 * view cone + line of sight, firing shifts strictly while unobserved.
 */
export declare class ObservationWatcher {
    private readonly entries;
    private readonly fwd;
    private readonly to;
    register(spec: WatchedEntitySpec): WatchedEntityState;
    unregister(id: string): void;
    getState(id: string): WatchedEntityState | undefined;
    update(dt: number, camera: THREE.PerspectiveCamera, world?: SpatialWorld): void;
}
