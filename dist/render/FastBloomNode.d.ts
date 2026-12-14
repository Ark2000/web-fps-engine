import * as THREE from 'three/webgpu';
export interface FastBloomOptions {
    /** Number of pyramid levels (1 = 3 passes, 2 = 4 passes, 3 = 6 passes). Default 2. */
    levels?: number;
    /** Starting resolution scale relative to drawing buffer (default 0.25 = quarter-res). */
    resolutionScale?: number;
    /** Final composite strength multiplier (default 1.0). */
    strength?: number;
    /** Blur spread radius in texels (default 0.65). */
    radius?: number;
    /** Luminance extraction threshold (default 0.75). */
    threshold?: number;
    /** Smooth ramp width above threshold (default 0.15). */
    smoothWidth?: number;
    /** Average four bilinear taps after soft extraction to stabilize small, moving emitters. */
    prefilter?: boolean;
}
/**
 * High-performance Dual-Kawase TSL Bloom node built natively for WebGPU + WebGL2.
 * Replaces Three.js's 12-pass 5-mip UnrealBloom with 3..6 quarter-res bilinear Kawase passes,
 * cutting post-processing render passes and GPU queue submits by 50–75%.
 */
export declare class FastBloomNode extends THREE.Node {
    static get type(): string;
    inputNode: any;
    strength: any;
    radius: any;
    threshold: any;
    smoothWidth: any;
    readonly exposure: THREE.UniformNode<"float", number>;
    enabled: boolean;
    private ready;
    private readonly prefilter;
    private readonly quarterTexel;
    private readonly _levels;
    private _resolutionScale;
    private _targets;
    private _upTargets;
    private _highPassMat;
    private _downMats;
    private _upMats;
    private _downTexels;
    private _upTexels;
    private _blurMat;
    private _blurTexel;
    private _textureOutput;
    constructor(inputNode: any, opts?: FastBloomOptions);
    get levels(): number;
    getTextureNode(): any;
    setResolutionScale(scale: number): this;
    setSize(width: number, height: number): void;
    updateBefore(frame: any): boolean | undefined;
    setup(builder: any): any;
    dispose(): void;
}
export declare const fastBloom: (inputNode: any, opts?: FastBloomOptions) => any;
