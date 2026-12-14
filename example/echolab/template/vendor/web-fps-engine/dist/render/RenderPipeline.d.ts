import * as THREE from 'three/webgpu';
import type { Engine, System } from '../core/Engine';
import type { QualityTier } from '../core/Quality';
import { DynamicResolution, type DynamicResolutionOptions } from './DynamicResolution';
import { AutoExposure, type AutoExposureOptions } from './AutoExposure';
export interface BloomConfig {
    strength?: number;
    radius?: number;
    threshold?: number;
    smoothWidth?: number;
    /** Evaluate the highlight threshold after exposure, keeping the bloom signal scene-linear. */
    exposureAware?: boolean;
    /**
     * `'fast'` (default): quarter-res Dual-Kawase TSL bloom (3..6 passes matching `tier.bloomLevels`).
     * `'cinema'`: Three.js 5-mip separable Gaussian bloom (12 passes).
     */
    mode?: 'fast' | 'cinema';
    /** Override mip level count in `'fast'` mode (1..4). Defaults to `tier.bloomLevels`. */
    levels?: number;
    /** Override starting resolution scale in `'fast'` mode (default 0.25). */
    resolutionScale?: number;
}
export interface AOConfig {
    radius?: number;
    distanceExponent?: number;
    thickness?: number;
    scale?: number;
    samples?: number;
    resolutionScale?: number;
}
export interface GradeContext {
    /** Linear HDR scene color (`vec4` texture node). */
    color: any;
    /** Hardware depth texture node (`float` in [0, 1]). */
    depth: any;
    /** Linear view-space distance from camera in world units (`float` > 0). */
    viewDistance: any;
    /** Normalized linear depth in [0, 1]. */
    linearDepth: any;
    /** Bloom contribution (`vec4`, or `vec4(0)` when bloom is disabled). */
    bloom: any;
    /** Ambient occlusion visibility (`float` in [0, 1], or `1.0` when AO is disabled). */
    ao: any;
    /** Screen UV (`vec2` in [0, 1]). */
    uv: any;
    /** 1 / renderSize (`uniform(vec2)`). */
    pixel: any;
    /** Elapsed time in seconds (`uniform(float)`). */
    time: any;
    /** Camera near plane (`uniform(float)`). */
    near: any;
    /** Camera far plane (`uniform(float)`). */
    far: any;
    /** Bloom strength uniform (`uniform(float)`). */
    bloomStrength: any;
    /** AO strength uniform (`uniform(float)`). */
    aoStrength: any;
    /** Effective exposure uniform (manual gain × adaptation). Apply once before tone mapping. */
    exposure: any;
    /** Vignette strength uniform (`uniform(float)`). */
    vignetteStrength: any;
    /** Film grain strength uniform (`uniform(float)`). */
    grainStrength: any;
    /** Source color grade warmth uniform (`uniform(float)`). */
    warmth: any;
    /** Source color grade micro-contrast uniform (`uniform(float)`). */
    contrast: any;
    /** Sample the same perspective ray across colour, depth, bloom and AO.
     * For optical distortion, use this before the display-space grade. */
    sampleAt: (uv: any) => {
        color: any;
        depth: any;
        viewDistance: any;
        bloom: any;
        ao: any;
    };
    /** Direct access to the underlying TSL scene pass node. */
    scenePass: any;
}
export type GradeNodeBuilder = (ctx: GradeContext) => any;
export interface RenderPipelineOptions {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    /**
     * Custom TSL grading function returning a final sRGB `vec4` node.
     * Omit to use the engine's built-in Source-inspired ACES filmic grade.
     */
    gradeNode?: GradeNodeBuilder;
    bloom?: BloomConfig | false;
    ao?: AOConfig | false;
    dynamicResolution?: DynamicResolutionOptions | false;
    /** Manual linear gain. The public exposure uniform retains this value during adaptation. */
    exposure?: number;
    /** Disabled by default. true uses the built-in meter settings. */
    autoExposure?: boolean | AutoExposureOptions;
    vignette?: number;
    grain?: number;
    warmth?: number;
    contrast?: number;
}
/**
 * WebGPU-first TSL RenderPipeline built on `THREE.RenderPipeline` (`three/webgpu`).
 * Compiles natively to WGSL on WebGPU and falls back transparently to WebGL2.
 * Provides HDR scene pass, Bloom, half-res GTAO, customizable TSL grading, FXAA,
 * quality-tier live switching, and quantized dynamic resolution.
 */
export declare class RenderPipeline implements System {
    readonly engine: Engine;
    readonly scene: THREE.Scene;
    readonly camera: THREE.PerspectiveCamera;
    readonly pipeline: THREE.RenderPipeline;
    readonly dynRes: DynamicResolution | null;
    readonly autoExposure: AutoExposure;
    readonly uniforms: {
        pixel: {
            value: THREE.Vector2;
        };
        time: {
            value: number;
        };
        near: {
            value: number;
        };
        far: {
            value: number;
        };
        bloomStrength: {
            value: number;
        };
        aoStrength: {
            value: number;
        };
        exposure: {
            value: number;
        };
        vignetteStrength: {
            value: number;
        };
        grainStrength: {
            value: number;
        };
        warmth: {
            value: number;
        };
        contrast: {
            value: number;
        };
    };
    private readonly gradeBuilder;
    private readonly bloomCfg;
    private readonly aoCfg;
    private readonly gradeExposure;
    private readonly exposureAwareBloom;
    private meter;
    private lastElapsed?;
    private scenePass;
    private bloomNode;
    private aoNode;
    private width;
    private height;
    private cssWidth;
    private cssHeight;
    private userScale;
    constructor(engine: Engine, opts: RenderPipelineOptions);
    get renderWidth(): number;
    get effectiveExposure(): number;
    get renderHeight(): number;
    setUserScale(scale: number): void;
    /** Rebuild the TSL post-processing node graph for a given quality tier. */
    rebuildGraph(tier: QualityTier): void;
    onTier(tier: QualityTier): void;
    resize(cssWidth: number, cssHeight: number): void;
    render(dt: number, elapsed?: number): void;
    private releaseGraph;
    dispose(): void;
}
