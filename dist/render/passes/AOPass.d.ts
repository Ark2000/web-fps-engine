import * as THREE from 'three';
export type AOMode = 'off' | 'half' | 'full';
export type AOBlur = 'none' | 'single' | 'separable';
export interface AOOptions {
    mode?: AOMode;
    blur?: AOBlur;
    radius?: number;
    strength?: number;
    maxDist?: number;
}
/**
 * Paired-sample horizon-aware SSAO with depth-aware bilateral filter.
 * Runs at half resolution on medium/high tiers for ~4x lower fragment cost.
 * Defaults to a single-pass cross+diagonal bilateral filter (2 FBO passes total).
 */
export declare class AOPass {
    private mode;
    private blur;
    private readonly rtRaw;
    private readonly rtBlurA;
    private readonly rtBlurB;
    private readonly whiteTex;
    private readonly aoPass;
    private readonly blurPass;
    private readonly singleBlurPass;
    private readonly aoU;
    private readonly blurU;
    private readonly singleBlurU;
    private curW;
    private curH;
    constructor(opts?: AOOptions);
    get texture(): THREE.Texture;
    setMode(mode: AOMode, width: number, height: number): void;
    setBlur(blur: AOBlur): void;
    resize(width: number, height: number): void;
    render(renderer: THREE.WebGLRenderer, depthTex: THREE.DepthTexture, near: number, far: number): void;
    dispose(): void;
}
