import * as THREE from 'three/webgpu'

/**
 * Shared scratch objects for zero-allocation hot paths.
 * Callers must not hold references across awaits or nested scratch users.
 */
export const scratch = {
  v0: new THREE.Vector3(),
  v1: new THREE.Vector3(),
  v2: new THREE.Vector3(),
  v3: new THREE.Vector3(),
  v4: new THREE.Vector3(),
  v2a: new THREE.Vector2(),
  m3a: new THREE.Matrix3(),
  m3b: new THREE.Matrix3(),
  m4a: new THREE.Matrix4(),
  m4b: new THREE.Matrix4(),
  q0: new THREE.Quaternion(),
  euler: new THREE.Euler(0, 0, 0, 'YXZ'),
  sphere: new THREE.Sphere(),
  box: new THREE.Box3(),
  frustum: new THREE.Frustum(),
} as const
