/** Local logical pixels. Right and bottom edges are exclusive, like canvas pixels. */
export interface UIRect {
    left: number;
    top: number;
    width: number;
    height: number;
}
export interface UIInsets {
    left?: number;
    right?: number;
    top?: number;
    bottom?: number;
}
export declare function containsPoint(r: UIRect, x: number, y: number): boolean;
/** Empty intersections have zero area, including at a shared edge. */
export declare function intersectRects(a: UIRect, b: UIRect): UIRect;
export declare function insetRect(r: UIRect, padding: UIInsets | number): UIRect;
export interface UIBoxStyle {
    fill?: CanvasRenderingContext2D['fillStyle'];
    stroke?: CanvasRenderingContext2D['strokeStyle'];
    lineWidth?: number;
    radius?: number;
}
/** Draw a panel or rule. Its stroke and corner radii always fit inside the supplied bounds. */
export declare function drawBox(ctx: CanvasRenderingContext2D, bounds: UIRect, style: UIBoxStyle): void;
