/** Shared triangle lists. An indirect draw groups meshes by index topology.
 * The instance selects a vertex block, so two bottle silhouettes still share a draw. */
export declare enum Shape {
    Box = 0,
    Glass = 1,
    Profile = 2,
    Ring = 3,
    Card = 4,
    Low = 5,
    Count = 6
}
export declare const SEGMENTS = 16;
export type Vertex = [number, number, number, number, number, number, number, number];
export interface Mesh {
    shape: Shape;
    first: number;
    triangles: number;
}
export interface Section {
    y: number;
    radius: number;
    /** Exponent of a superellipse. 1 is round, 0.2 is a softly bevelled rectangle. */
    curve?: number;
    shift?: number;
}
export declare const topologies: number[];
export declare class GeometryBank {
    readonly meshes: Mesh[];
    readonly vertices: number[];
    readonly indices: number[];
    readonly box: number;
    readonly glass: number;
    readonly card: number;
    constructor();
    private add;
    /** Keep an explicit seam for UVs. Normals come from the profile tangent and the ring gradient. */
    profile(rows: Section[]): number;
    ring(tube: number): number;
}
