export interface Footprint {
    x: number;
    y: number;
    z: number;
    halfWidth: number;
    halfDepth: number;
    height: number;
    yaw: number;
}
export interface FloorAtlas {
    width: number;
    height: number;
    layers: number;
    pixels: Uint8Array<ArrayBuffer>;
}
/** Bake a distance falloff around oriented walls, planters, vehicle underbodies and display bases.
 * One slice per storey avoids bleeding across ceilings. CPU-only and deterministic. */
export declare function bakeGrounding(items: Footprint[], min: number[], max: number[], stride: number, texels?: number): FloorAtlas;
