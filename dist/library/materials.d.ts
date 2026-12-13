/**
 * WFE material library — 18 procedural PBR materials with the engine's "analog-tactile" signature.
 *
 * Every material shares two TSL layers on top of its procedural albedo / roughness-metalness / normal maps:
 *
 *  1. World-space micro-grain: fine 3D value noise in world meters modulates albedo and roughness, so surfaces
 *     never read as perfectly clean CG, and the grain stays continuous across separate meshes and brushes.
 *  2. Floor-height damp & grime: below `weathering.height` (default 0.45 m) above `weathering.floorLevel`,
 *     patchy moisture/dust darkens albedo and shifts roughness (wet → glossier, dust → chalkier). Upward-facing
 *     surfaces also collect faint low-frequency puddling. Every room picks up a grounded base line.
 *
 * Textures are generated from pure, deterministic pixel recipes (`generateMaterialPixels`). In a browser they
 * upload through a canvas (`CanvasTexture`); in headless Node they fall back to `THREE.DataTexture`.
 *
 * UV convention: one UV unit = one meter (matches `SceneBuilder` / `applyWorldUVs`). Each texture covers
 * `tileMeters` and is repeated accordingly through `texture.repeat`.
 */
import * as THREE from 'three/webgpu';
export type MaterialName = 'concrete' | 'concrete_grime' | 'plaster_aged' | 'ceramic_tile' | 'rusted_steel' | 'brushed_metal' | 'hazard_stripe' | 'aged_wood' | 'asphalt_wet' | 'industrial_glass' | 'emissive_tube' | 'cardboard_paper' | 'polished_marble' | 'terrazzo_floor' | 'shutter_metal' | 'mall_wood' | 'cinema_carpet' | 'parking_concrete';
/** Acoustic surface tags carried in `material.userData.surface` (see `footstepPresetFor` in `sfx.ts`). */
export type SurfaceTag = 'concrete' | 'plaster' | 'tile' | 'metal' | 'wood' | 'asphalt' | 'glass' | 'cardboard' | 'gravel' | 'water' | 'carpet';
export declare const MATERIAL_NAMES: readonly MaterialName[];
export interface PixelOut {
    r: number;
    g: number;
    b: number;
    rough: number;
    metal: number;
    height: number;
    alpha: number;
}
/** Deterministic tileable 2D value noise / fBm over the unit square (periodic at every integer frequency). */
export declare class TileNoise {
    private readonly perm;
    private readonly vals;
    constructor(seed: number);
    private lattice;
    /** Value noise in [0,1], periodic with period `freq` lattice cells across the unit square. */
    value(u: number, v: number, freq: number, fx?: number, ox?: number, oy?: number): number;
    /** Tileable fBm in [0,1] (integer base frequency, lacunarity 2). */
    fbm(u: number, v: number, freq: number, octaves?: number, gain?: number, stretchX?: number): number;
    /** Ridged fBm in [0,1] (crack / vein lines near 1). */
    ridge(u: number, v: number, freq: number, octaves?: number): number;
    /** Hash of an integer cell, in [0,1). */
    cell(ix: number, iy: number): number;
}
/** Recipe metadata for a material (surface tag, tile size, weathering susceptibility). */
export declare function materialInfo(name: MaterialName): {
    surface: SurfaceTag;
    tileMeters: number;
    weather: number;
    grain: number;
};
export interface MaterialPixels {
    size: number;
    /** RGBA8, sRGB-encoded albedo + alpha. */
    albedo: Uint8Array;
    /** RGBA8 linear: G = roughness, B = metalness (three.js ORM convention). */
    orm: Uint8Array;
    /** RGBA8 linear tangent-space normal map. */
    normal: Uint8Array;
}
/** Pure, deterministic pixel generation for one material (used for textures and for headless tests). */
export declare function generateMaterialPixels(name: MaterialName, size?: number, seed?: number): MaterialPixels;
export interface WeatheringSettings {
    /** World Y of the floor the damp band is measured from (default 0). */
    floorLevel?: number;
    /** Height of the damp/grime band above the floor (m, default 0.45). */
    height?: number;
    /** Global weathering strength 0..1+ (default 1). */
    strength?: number;
    /** Global world micro-grain strength 0..1+ (default 1). */
    grain?: number;
}
/** Shared TSL uniforms; change `.value` at runtime to retune every library material at once. */
export interface WeatheringUniforms {
    floorLevel: THREE.UniformNode<'float', number>;
    height: THREE.UniformNode<'float', number>;
    strength: THREE.UniformNode<'float', number>;
    grain: THREE.UniformNode<'float', number>;
}
export declare function createWeatheringUniforms(s?: WeatheringSettings): WeatheringUniforms;
/**
 * Apply WFE's signature TSL layers (world micro-grain + floor-height damp/grime) to any node material.
 * Keeps `material.map` / `roughnessMap` / `color` / `roughness` behaviour (built on `materialColor` /
 * `materialRoughness`), so texture swaps and tint changes keep working.
 */
export declare function applyWfeSignature(material: THREE.MeshStandardNodeMaterial, u: WeatheringUniforms, weather?: number, grain?: number): THREE.MeshStandardNodeMaterial;
export interface MaterialLibraryOptions {
    /** Texture resolution (default 256 in a browser, 64 headless). */
    size?: number;
    weathering?: WeatheringSettings;
}
export interface MaterialLibrary {
    readonly seed: number;
    readonly names: readonly MaterialName[];
    readonly materials: Readonly<Record<MaterialName, THREE.MeshStandardNodeMaterial>>;
    readonly weathering: WeatheringUniforms;
    /** Shared material by name (throws on unknown names; satisfies `SceneBuilder`'s `MaterialSource`). */
    get(name: string): THREE.MeshStandardNodeMaterial;
    has(name: string): name is MaterialName;
    /** A fresh material instance sharing this library's textures and uniforms (per-fixture emissive, tints…). */
    instance(name: MaterialName, overrides?: {
        color?: THREE.ColorRepresentation;
        emissiveIntensity?: number;
    }): THREE.MeshStandardNodeMaterial;
    /** Acoustic surface tag for a material name or material. */
    surfaceOf(m: string | THREE.Material): string;
    dispose(): void;
}
/**
 * Build the 18 WFE procedural PBR materials. Deterministic for a given `seed`.
 * Works in browsers (canvas upload) and headless Node (`DataTexture`).
 */
export declare function createMaterialLibrary(seed?: number, o?: MaterialLibraryOptions): MaterialLibrary;
