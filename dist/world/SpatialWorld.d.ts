export interface Vec3Like {
    x: number;
    y: number;
    z: number;
}
export interface ColliderSpec {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    yaw?: number;
    mask?: number;
    enabled?: boolean;
    tag?: string;
}
export interface Collider {
    id: number;
    x: number;
    y: number;
    z: number;
    hw: number;
    hh: number;
    hd: number;
    minY: number;
    maxY: number;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    cos: number;
    sin: number;
    rotated: boolean;
    mask: number;
    enabled: boolean;
    tag: string;
    stamp: number;
}
export interface RayHit {
    t: number;
    colliderId: number;
    x: number;
    y: number;
    z: number;
}
export interface Interactable {
    id: string;
    x: number;
    y: number;
    z: number;
    r: number;
    range: number;
    hw?: number;
    hh?: number;
    hd?: number;
    yaw?: number;
    enabled: boolean;
    penalty?: number;
    meta?: unknown;
}
export interface SpatialWorldOptions {
    cell?: number;
    bounds?: [number, number, number, number];
}
export declare const MASK_SOLID: number;
export declare const MASK_SIGHT: number;
export declare const MASK_DOOR: number;
export declare const MASK_PHYSICS: number;
export declare const MASK_ALL = 4294967295;
/**
 * DOM-free uniform spatial grid supporting AABB and yaw-rotated OBB colliders,
 * circle slide resolution, slab raycast/lineOfSight, and analytic interactable picking.
 * Hot-path queries use generation-stamped deduplication and caller-provided Int32Array buffers.
 */
export declare class SpatialWorld {
    readonly cell: number;
    readonly invCell: number;
    readonly bounds: [number, number, number, number] | null;
    readonly colliders: Collider[];
    readonly uses: Interactable[];
    readonly useById: Map<string, Interactable>;
    heightAt?: (x: number, z: number, prevY: number) => number;
    private readonly grid;
    private readonly internalQuery;
    private stamp;
    constructor(opts?: SpatialWorldOptions);
    private cellKey;
    addBox(spec: ColliderSpec): number;
    addAABB(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mask?: number): number;
    private insertIntoGrid;
    setEnabled(id: number, on: boolean): void;
    /** Update an AABB collider's XZ bounds in-place (for sliding doors). */
    updateAABB(id: number, minX: number, maxX: number, minZ: number, maxZ: number): void;
    /**
     * Query all enabled colliders whose broadphase AABB overlaps (x±r, z±r) and matches `mask`.
     * Writes collider IDs into `out` and returns the count. Zero allocations.
     */
    query(x: number, z: number, r: number, mask: number, out: Int32Array): number;
    /** Push a vertical cylinder (p.x, p.z, radius r, y0..y1) out of all overlapping colliders. */
    resolveCircle(p: {
        x: number;
        z: number;
    }, r: number, y0: number, y1: number, mask?: number, passes?: number): boolean;
    /** Sub-stepped movement with optional step-height constraint (for stairs/multi-floor). */
    move(p: Vec3Like, dx: number, dz: number, r?: number, height?: number, mask?: number, maxStepY?: number): void;
    /** Check if a circle overlaps any solid collider (boolean query, no mutation). */
    blocked(x: number, y: number, z: number, r?: number, height?: number, mask?: number): boolean;
    /** Raycast along unit direction `d` up to `maxDist` against all matching colliders. */
    raycast(o: Vec3Like, d: Vec3Like, maxDist: number, mask?: number, hitOut?: RayHit): boolean;
    lineOfSight(a: Vec3Like, b: Vec3Like, mask?: number, margin?: number): boolean;
    addUse(u: Omit<Interactable, 'enabled'> & {
        enabled?: boolean;
    }): Interactable;
    setUseEnabled(id: string, on: boolean): void;
    /** Analytic ray/cone interactable picking with LOS verification (no Three Raycaster meshes). */
    pick(eye: Vec3Like, dir: Vec3Like, filter?: (u: Interactable) => boolean, losMask?: number): Interactable | null;
}
