import { GeometryBank } from './geometry';
import type { Footprint } from './occlusion';
/** Four vec4s: sphere, scale and mesh, rotation xyzw, material / atlas / occlusion / detail distance.
 * Handles are indices in authoring order. The GPU page allocator never changes them. */
export declare const STRIDE = 16;
export type Point = [number, number, number];
export type Rotation = [number, number, number, number];
export type Tint = [number, number, number];
export declare enum Surface {
    Plain = 0,
    Stone = 1,
    Wood = 2,
    Tile = 3,
    Metal = 4,
    Textile = 5,
    Concrete = 6,
    Light = 7,
    Sign = 8,
    Glass = 9,
    Screen = 10,
    Leaf = 11,
    Water = 12,
    Mirror = 13,
    Mark = 14,
    Emergency = 15
}
export interface Material {
    color: number;
    roughness: number;
    metal?: number;
    emission?: number;
    surface?: Surface;
    alpha?: number;
}
export interface Light {
    position: Point;
    radius: number;
    color: number;
    intensity: number;
    cone?: number;
    circuit?: number;
}
export interface Skylight {
    center: Point;
    floor: number;
    halfSize: [number, number];
    spacing: [number, number];
    slope: [number, number];
}
export interface Projector {
    lens: Point;
    screen: Point;
    halfSize: [number, number];
}
export declare const linear: (c: number) => Tint;
export declare function orientation(yaw?: number, pitch?: number, roll?: number): Rotation;
export declare class SceneWriter {
    readonly bank: GeometryBank;
    readonly materials: Material[];
    readonly lights: Light[];
    skylight?: Skylight;
    readonly projectors: Projector[];
    readonly occluders: number[];
    readonly grounding: Footprint[];
    readonly mobile: number[];
    data: Float32Array<ArrayBuffer>;
    count: number;
    triangles: number;
    constructor(capacity?: number);
    material(m: Material): number;
    add(mesh: number, mat: number, x: number, y: number, z: number, w: number, h: number, d: number, rot?: number | Rotation, tile?: number, ao?: number, range?: number): number;
    /** Measured before culling. Count referenced definitions, including the actual indexed triangle lists. */
    inventory(): {
        instances: number;
        meshes: number;
        materials: number;
        textureRegions: number;
        triangles: number;
        lights: number;
        shapes: number[];
    };
    materialTable(): Float32Array<ArrayBuffer>;
    meshTable(): Uint32Array<ArrayBuffer>;
}
