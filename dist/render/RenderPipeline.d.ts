import * as THREE from 'three';
import type { Engine, System } from '../core/Engine';
import type { QualityTier } from '../core/Quality';
import { DynamicResolution, type DynamicResolutionOptions } from './DynamicResolution';
import { BloomPass, type BloomOptions } from './passes/BloomPass';
import { AOPass, type AOOptions } from './passes/AOPass';
import { AlphaPrepass } from './passes/AlphaPrepass';
export interface CustomPass {
    name: string;
    before?: 'scene' | 'bloom' | 'ao' | 'grade';
    resize?(width: number, height: number): void;
    render(renderer: THREE.WebGLRenderer, dt: number, elapsed: number): void;
    dispose?(): void;
}
export interface RenderPipelineOptions {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    gradeFragment: string;
    gradeUniforms?: Record<string, THREE.IUniform>;
    bloom?: BloomOptions | false;
    ao?: AOOptions | false;
    alphaPrepassLayer?: number;
    dynamicResolution?: DynamicResolutionOptions | false;
    /** Override probed HDR format if a game strictly needs RGBA16F or RGBA8. */
    hdrFormat?: 'R11F_G11F_B10F' | 'RGBA16F' | 'RGBA8';
}
export declare class RenderPipeline implements System {
    readonly engine: Engine;
    readonly scene: THREE.Scene;
    readonly camera: THREE.PerspectiveCamera;
    readonly bloom: BloomPass | null;
    readonly ao: AOPass | null;
    readonly alphaPrepass: AlphaPrepass | null;
    readonly dynRes: DynamicResolution | null;
    readonly gradeUniforms: Record<string, THREE.IUniform>;
    alphaPrepassEnabled: boolean;
    private readonly bloomStart;
    private sceneTarget;
    private gradePass;
    private readonly customPasses;
    private width;
    private height;
    private cssWidth;
    private cssHeight;
    private userScale;
    private readonly hdrFormat;
    constructor(engine: Engine, opts: RenderPipelineOptions);
    get renderWidth(): number;
    get renderHeight(): number;
    get target(): THREE.WebGLRenderTarget;
    private effectiveSamples;
    setUserScale(scale: number): void;
    addPass(pass: CustomPass): void;
    onTier(tier: QualityTier): void;
    resize(cssWidth: number, cssHeight: number): void;
    render(dt: number, elapsed?: number): void;
    dispose(): void;
}
