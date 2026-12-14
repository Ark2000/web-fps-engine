import { type SpatialWorld, type Vec3Like } from '../../world/SpatialWorld';
export interface SightCheckOptions {
    fovCos?: number;
    range: number;
    mask?: number;
}
export interface HearingEvent {
    x: number;
    y: number;
    z: number;
    loudness: number;
    time: number;
}
/**
 * Reusable sight & hearing perception helper built on SpatialWorld.lineOfSight.
 */
export declare class Senses {
    readonly world: SpatialWorld;
    lastHeard: HearingEvent | null;
    constructor(world: SpatialWorld);
    canSee(from: Vec3Like, forwardYaw: number, target: Vec3Like, opts: SightCheckOptions): boolean;
    hear(listener: Vec3Like, source: Vec3Like, openRange: number, wallRange: number, now: number, mask?: number): boolean;
}
