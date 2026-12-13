/// <reference types="@webgpu/types" preserve="true" />
import { LightGrid } from './lighting';
import type { FloorAtlas } from './occlusion';
export interface GpuCaps {
    vendor: string;
    architecture: string;
    device: string;
    description: string;
    features: string[];
    timestamps: boolean;
    fallback: boolean | null;
    storageLimit: number;
}
export declare function openDevice(gpu: GPU, timestamp?: boolean): Promise<{
    device: GPUDevice;
    caps: GpuCaps;
}>;
type Data = Float32Array | Uint32Array | Uint16Array | Uint8Array;
export declare class Resources {
    readonly device: GPUDevice;
    readonly buffers: GPUBuffer[];
    readonly textures: GPUTexture[];
    bufferBytes: number;
    textureBytes: number;
    constructor(device: GPUDevice);
    buffer(label: string, usage: GPUBufferUsageFlags, input: Data | number): GPUBuffer;
    texture(label: string, format: GPUTextureFormat, width: number, height: number, mips?: number, depth?: number, use?: number): GPUTexture;
    atlas(label: string, width: number, height: number, rgba: Uint8Array<ArrayBuffer>, encoder: GPUCommandEncoder, mipmap: GPURenderPipeline, sampler: GPUSampler): GPUTextureView;
    /** Bake diffuse irradiance samples once from the actual point/spot array, not the active light budget. */
    bake(grid: LightGrid): GPUTextureView;
    grounding({ width, height, layers, pixels }: FloorAtlas): GPUTextureView;
    dispose(): void;
}
export declare function clear(view: GPUTextureView, value?: GPUColor): GPURenderPassColorAttachment;
export declare function clearZ(view: GPUTextureView): GPURenderPassDepthStencilAttachment;
export declare function moduleFor(device: GPUDevice, label: string, code: string): Promise<GPUShaderModule>;
export declare const mipShader = "\n@group(0) @binding(0) var src: texture_2d<f32>;\n@group(0) @binding(1) var bilinear: sampler;\nstruct Output {\n  @builtin(position) pos: vec4f,\n  @location(0) uv: vec2f,\n}\n@vertex fn vs(@builtin(vertex_index) i:u32)->Output {\n  let uv=vec2f(f32((i<<1u) & 2u),f32(i & 2u));\n  return Output(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),uv);\n}\n@fragment fn fs(i:Output)->@location(0) vec4f {\n  return textureSample(src,bilinear,i.uv);\n}";
export {};
