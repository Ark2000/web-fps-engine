import * as THREE from 'three';
/**
 * Depth prepass helper for alpha-tested cutout foliage layers.
 * Renders the cutout layer twice with the exact same material/program (no shader recompile):
 *   1. colorWrite=false, depthWrite=true  -> populates Z-buffer with exact alpha-tested silhouette
 *   2. colorWrite=true, depthWrite=false, depthFunc=EqualDepth -> shades only visible frontmost pixels
 */
export declare class AlphaPrepass {
    readonly layer: number;
    private readonly materials;
    private readonly savedColorWrite;
    private readonly savedDepthWrite;
    private readonly savedDepthFunc;
    constructor(layer?: number);
    /** Register materials used by meshes on `this.layer` (call once after scene build). */
    register(material: THREE.Material): void;
    /** Auto-discover materials from scene objects placed on `this.layer`. */
    collectFromScene(scene: THREE.Scene): void;
    render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void;
}
