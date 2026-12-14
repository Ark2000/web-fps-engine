import * as THREE from 'three/webgpu';
export type InstanceHandle = number;
export interface InstancePoolOptions {
    capacity?: number;
    dynamic?: boolean;
    castShadow?: boolean;
    receiveShadow?: boolean;
    radius?: number;
}
/**
 * High-performance InstancedMesh pool with arbitrary capacity (no 32-bit bitmask!),
 * O(1) swap-remove, union frustum culling, and dirty-span GPU buffer uploads.
 */
export declare class InstancePool {
    readonly mesh: THREE.InstancedMesh;
    private readonly geometry;
    private readonly material;
    private readonly baseCenter;
    private readonly baseRadius;
    private readonly dynamic;
    private capacity;
    private count;
    private nextHandle;
    private matrices;
    private spheres;
    private visible;
    private slotToHandle;
    private handleToSlot;
    private freeHandles;
    private dirtyAll;
    private dirtyMin;
    private dirtyMax;
    private lastCullHash;
    private lastVisibleCount;
    constructor(geometry: THREE.BufferGeometry, material: THREE.Material, opts?: InstancePoolOptions);
    get size(): number;
    private grow;
    private writeSphere;
    add(matrix: THREE.Matrix4, visible?: boolean): InstanceHandle;
    set(handle: InstanceHandle, matrix: THREE.Matrix4): void;
    setTRS(handle: InstanceHandle, pos: THREE.Vector3, quat: THREE.Quaternion, scale: THREE.Vector3): void;
    setVisible(handle: InstanceHandle, on: boolean): void;
    remove(handle: InstanceHandle): void;
    private markDirty;
    /**
     * Compact all visible instances passing ANY of the provided frustums into GPU instanceMatrix.
     * Pass `forceAll = true` when rendering a static shadow map that needs off-camera casters.
     */
    cull(frustums: readonly THREE.Frustum[], forceAll?: boolean): number;
    dispose(): void;
}
