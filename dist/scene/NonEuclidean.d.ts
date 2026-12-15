import type { Vec3Like } from '../world/SpatialWorld';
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
