import * as THREE from 'three/webgpu';
export interface ParticlePoolOptions {
    color: THREE.ColorRepresentation;
    size: number;
    count: number;
    opacity?: number;
    glow?: number;
    map?: THREE.Texture | null;
    floorY?: number;
}
/**
 * Zero-allocation WebGPU-native transient particle pool (sparks, dust grit, glass shards).
 * Uses billboarded `InstancedMesh` sprites (`SpriteNodeMaterial`) instead of `THREE.Points`,
 * because WebGPU `point-list` is locked to 1px hardware points; this renders crisp variable-size
 * soft-disc particles identically on WebGPU and WebGL2 in 1 instanced draw call.
 */
export declare class ParticlePool {
    readonly mesh: THREE.InstancedMesh;
    /** Alias kept for ergonomics when adding to a scene (`scene.add(pool.points)`). */
    readonly points: THREE.InstancedMesh;
    private readonly pos;
    private readonly vel;
    private readonly life;
    private readonly count;
    private readonly size;
    private readonly floorY;
    private next;
    private alive;
    constructor(opts: ParticlePoolOptions);
    emit(x: number, y: number, z: number, n: number, spread: number, up: number, out: number, span: number): void;
    update(dt: number, gravity: number, drag: number): void;
    private syncInstances;
    dispose(): void;
}
