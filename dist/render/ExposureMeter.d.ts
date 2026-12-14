import * as THREE from 'three/webgpu';
/**
 * One small draw from the completed linear scene. The plain texture nodes here are
 * intentional: referencing the pass node would render the world again. Two staggered
 * log-luminance samples share each RGBA8 pixel. Code zero denotes an excluded sample.
 */
export declare class ExposureMeter {
    private readonly foregroundDistance;
    private readonly target;
    private readonly material;
    private readonly quad;
    private readonly depthCut;
    private readonly values;
    private state?;
    constructor(source: THREE.RenderTarget, foregroundDistance: number, centerWeight: number);
    read(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera): Promise<Float32Array>;
    dispose(): void;
}
