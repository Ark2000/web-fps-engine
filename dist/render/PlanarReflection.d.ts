import * as THREE from 'three/webgpu';
export interface PlanarReflectionOptions {
    /** World Y coordinate of the horizontal reflective plane (default 0). */
    planeY?: number;
    /** Render target resolution scale relative to main canvas (default 0.35). */
    resolutionScale?: number;
    /** Update cadence in frames (1 = every frame, 2 = half-rate; default 1). */
    updateEvery?: number;
    /** Optional layer mask bit to hide during reflection render (avoids WebGPU read/write texture hazard). */
    excludeObjects?: THREE.Object3D[];
    /** Optional background color override while rendering reflection. */
    clearColor?: THREE.ColorRepresentation;
}
/**
 * WebGPU-safe horizontal planar floor reflection renderer (e.g. polished stone floors).
 * Automatically hides floor receiver meshes during the reflection pass so the reflection
 * texture is never bound as both color attachment and sampled texture simultaneously.
 */
export declare class PlanarReflection {
    readonly target: THREE.RenderTarget;
    readonly camera: THREE.PerspectiveCamera;
    readonly planeY: any;
    readonly resolutionScale: number;
    readonly updateEvery: number;
    readonly excludeObjects: THREE.Object3D[];
    enabled: boolean;
    private _planeY;
    private _frame;
    private _width;
    private _height;
    private readonly _savedVis;
    constructor(opts?: PlanarReflectionOptions);
    get texture(): THREE.Texture;
    setPlaneY(y: number): void;
    exclude(...objects: THREE.Object3D[]): this;
    resize(mainWidth: number, mainHeight: number): void;
    /**
     * Render the mirrored scene into `this.target` before the main scene pass.
     * Safe for WebGPU because excluded floor meshes are hidden during the render pass.
     */
    render(renderer: THREE.WebGPURenderer, scene: THREE.Scene, mainCamera: THREE.PerspectiveCamera): boolean;
    dispose(): void;
}
export interface ReflectionNodeOptions {
    /** Base reflection intensity (default 0.42). */
    strength?: number;
    /** Schlick Fresnel exponent (default 3.2). */
    fresnelPower?: number;
    /** Subtle UV distortion amount from surface normal/position (default 0.004). */
    distortion?: number;
    /** Tint multiplier (default warm neutral ivory). */
    tint?: [number, number, number];
}
/**
 * TSL emissive/reflection helper for polished horizontal floors (`MeshStandardNodeMaterial`).
 * Samples the reflected screen-space render target with Fresnel grazing-angle falloff.
 */
export declare function planarReflectionNode(reflection: PlanarReflection, opts?: ReflectionNodeOptions): any;
