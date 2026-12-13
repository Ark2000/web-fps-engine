import * as THREE from 'three';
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
 * Zero-allocation transient GPU particle pool (sparks, dust grit, glass shards).
 */
export declare class ParticlePool {
    readonly points: THREE.Points;
    private readonly pos;
    private readonly vel;
    private readonly life;
    private readonly posAttr;
    private readonly count;
    private readonly floorY;
    private next;
    private alive;
    constructor(opts: ParticlePoolOptions);
    emit(x: number, y: number, z: number, n: number, spread: number, up: number, out: number, span: number): void;
    update(dt: number, gravity: number, drag: number): void;
    dispose(): void;
}
