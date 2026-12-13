import { type Light, type Point } from './scene';
/** Sparse world-space clusters, indexed by floor band. Lights are sorted by influence at the cell centre.
 * Unlike a forward loop over every lamp, the fragment shader only visits nearby sources. */
export declare class LightGrid {
    readonly lamps: Light[];
    readonly maxLights: number;
    readonly bounds: Float32Array;
    readonly entries: Uint32Array;
    readonly values: Float32Array;
    readonly lookup: number[][];
    constructor(lamps: Light[], min: Point, max: Point, size: Point, maxLights: number);
    strongest([x, y, z]: Point): number;
}
