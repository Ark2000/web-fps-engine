import * as THREE from 'three';
export type HdrFormat = 'R11F_G11F_B10F' | 'RGBA16F' | 'RGBA8';
export interface Caps {
    webgl2: boolean;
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
export declare function probeCaps(renderer: THREE.WebGLRenderer): Caps;
