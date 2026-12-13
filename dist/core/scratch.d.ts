import * as THREE from 'three/webgpu';
/**
 * Shared scratch objects for zero-allocation hot paths.
 * Callers must not hold references across awaits or nested scratch users.
 */
export declare const scratch: {
    readonly v0: THREE.Vector3;
    readonly v1: THREE.Vector3;
    readonly v2: THREE.Vector3;
    readonly v3: THREE.Vector3;
    readonly v4: THREE.Vector3;
    readonly v2a: THREE.Vector2;
    readonly m3a: THREE.Matrix3;
    readonly m3b: THREE.Matrix3;
    readonly m4a: THREE.Matrix4;
    readonly m4b: THREE.Matrix4;
    readonly q0: THREE.Quaternion;
    readonly euler: THREE.Euler;
    readonly sphere: THREE.Sphere;
    readonly box: THREE.Box3;
    readonly frustum: THREE.Frustum;
};
