import * as THREE from 'three';
import type { HdrFormat } from '../../core/Caps';
export interface BloomOptions {
    levels?: number;
    start?: number;
    threshold?: number;
    knee?: number;
    format?: HdrFormat;
}
export declare class BloomPass {
    private mips;
    private readonly down;
    private readonly up;
    private readonly downU;
    private readonly upU;
    private levels;
    private start;
    private format;
    constructor(opts?: BloomOptions);
    get texture(): THREE.Texture;
    get strength(): number;
    configure(levels: number, start: number, width: number, height: number, format?: HdrFormat): void;
    private rebuildTargets;
    resize(width: number, height: number): void;
    render(renderer: THREE.WebGLRenderer, source: THREE.WebGLRenderTarget): void;
    dispose(): void;
}
