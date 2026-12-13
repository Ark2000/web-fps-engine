import * as THREE from 'three';
export type AOMode = 'off' | 'half' | 'full';
export interface AOOptions {
    mode?: AOMode;
    radius?: number;
    strength?: number;
    maxDist?: number;
}
/**
 * Paired-sample horizon-aware SSAO with depth-aware bilateral filter.
 * Runs at half resolution on medium/high tiers for ~4x lower fragment cost.
 */
export declare class AOPass {
    private mode;
    private readonly rtRaw;
    private readonly rtBlurA;
    private readonly rtBlurB;
    private readonly whiteTex;
    private readonly aoPass;
    private readonly blurPass;
    private readonly aoU;
    private readonly blurU;
    constructor(opts?: AOOptions);
    get texture(): THREE.Texture;
    setMode(mode: AOMode, width: number, height: number): void;
    resize(width: number, height: number): void;
    render(renderer: THREE.WebGLRenderer, depthTex: THREE.DepthTexture, near: number, far: number): void;
    dispose(): void;
}
