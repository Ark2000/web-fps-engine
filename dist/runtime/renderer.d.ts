import { Resources } from './device';
import { type GpuSample } from './counters';
import { LightGrid } from './lighting';
import { SceneWriter, type Point } from './scene';
import { Residency } from './stream';
export interface RendererOptions {
    width: number;
    height: number;
    output: GPUTextureFormat;
    shadowSize: number;
    lodPixels: number;
    reflectionSteps: number;
    pageLimit: number;
    lightsPerCluster: number;
    occlusion?: boolean;
    grid: {
        min: Point;
        max: Point;
        step: Point;
    };
}
export interface Artwork {
    signs: Uint8Array<ArrayBuffer>;
    products: Uint8Array<ArrayBuffer>;
}
export interface Camera {
    eye: Point;
    look: Point;
    fov: number;
    seconds: number;
    /** Indirect, fixture, emergency and flashlight scales. */
    power: [number, number, number, number];
    fog: [number, number, number, number];
    forecast?: Point;
}
export interface Submission {
    ready: Promise<GpuSample>;
    draws: number;
    switches: number;
    passes: number;
    computePasses: number;
    prepMs: number;
    stream: ReturnType<Residency['update']>;
}
/** The host owns the device and destination (native swapchain, browser, or offscreen throughput target).
 * The render graph, shading contract and object identities are shared. */
export declare class SceneRenderer {
    readonly device: GPUDevice;
    readonly scene: SceneWriter;
    readonly options: RendererOptions;
    readonly resources: Resources;
    readonly residency: Residency;
    readonly grid: LightGrid;
    private readonly counts;
    private readonly uniform;
    private readonly initial;
    private readonly view;
    private readonly instances;
    private readonly pages;
    private readonly indices;
    private readonly indirect;
    private readonly glyphs;
    private readonly depth;
    private readonly opaque;
    private readonly optical;
    private readonly bright;
    private readonly shadowMap;
    private readonly coarseDepth;
    private readonly levels;
    private readonly hierarchy;
    private pyramidPasses;
    private occlusion;
    private readonly depthMask;
    private earlyDepth;
    private color;
    private masked;
    private transparency;
    private cast;
    private extract;
    private grade;
    private overlay;
    private culler;
    private cullGroup;
    private lastShadow;
    private shadowAt;
    private constructor();
    static create(device: GPUDevice, scene: SceneWriter, options: RendererOptions, art: Artwork): Promise<SceneRenderer>;
    private setup;
    private camera;
    render(input: Camera, output: GPUTextureView, overlay?: Float32Array<ArrayBuffer>): Submission;
    dispose(): void;
}
