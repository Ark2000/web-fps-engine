import * as THREE from 'three';
import type { HdrFormat } from '../core/Caps';
export interface HdrTargetOptions {
    depth?: boolean;
    samples?: number;
    format?: HdrFormat;
    minFilter?: THREE.MinificationTextureFilter;
    magFilter?: THREE.MagnificationTextureFilter;
}
export declare function createHdrTarget(width: number, height: number, opts?: HdrTargetOptions): THREE.WebGLRenderTarget;
