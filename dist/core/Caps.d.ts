import * as THREE from 'three/webgpu';
export type RenderBackend = 'webgpu' | 'webgl2';
export type HdrFormat = 'R11F_G11F_B10F' | 'RGBA16F' | 'RGBA8';
export interface Caps {
    backend: RenderBackend;
    webgpu: boolean;
    webgl2: boolean;
    compute: boolean;
    hdrFormat: HdrFormat;
    maxSamples: number;
    parallelCompile: boolean;
    multiDraw: boolean;
    timerQuery: boolean;
    software: boolean;
    integrated: boolean;
    touch: boolean;
    cores: number;
    memoryGB: number;
    maxTexture: number;
    rendererName: string;
}
export declare function probeCaps(renderer: THREE.WebGPURenderer): Caps;
