import { BufferGeometry, Color, Group, Material, Matrix4 } from 'three/webgpu';
/**
 * Compile repeated, fixed scenery into independent frustum-cullable cells.
 * Input transforms are copied immediately and are local to the returned group.
 * Geometry and material stay owned by the caller. No scene mutations until finish().
 */
export declare class CellBatch {
    readonly span: number;
    readonly verticalSpan: number;
    private bins;
    private readonly tint;
    constructor(span?: number, verticalSpan?: number);
    add(geometry: BufferGeometry, material: Material, matrix: Matrix4, color?: number | Color): void;
    finish(): Group;
}
