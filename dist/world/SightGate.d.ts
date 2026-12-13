import { type PerspectiveCamera } from 'three/webgpu';
import type { SpatialWorld } from './SpatialWorld';
/**
 * Conservative visibility gate for changing a set of props off camera.
 * Test BOTH the current and the proposed bounds. Commit on a sustained blind
 * interval, once per observed-to-hidden cycle. Add secondary cameras as needed.
 */
export declare class SightGate {
    private frusta;
    private eyes;
    private active;
    private pv;
    private scratch;
    private delays;
    begin(...views: PerspectiveCamera[]): void;
    visible(x: number, y: number, z: number, radius?: number, world?: SpatialWorld): boolean;
    /** Pass visibility of origin and destination separately so a seen destination never arms a move. */
    ready(key: string, dt: number, seen: boolean, destinationSeen: boolean, delay?: number): boolean;
    clear(): void;
}
