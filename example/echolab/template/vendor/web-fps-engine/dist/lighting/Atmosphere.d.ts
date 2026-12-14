/**
 * Atmosphere — zone-blended fog + ambient/hemisphere fill, lightning flashes, and a procedural TSL sky dome.
 * Everything is node-material based (no GLSL), so it runs natively on WebGPU and on the WebGL2 fallback.
 */
import * as THREE from 'three/webgpu';
export interface AtmosphereTargets {
    fogColor?: THREE.ColorRepresentation;
    fogDensity?: number;
    fogNear?: number;
    fogFar?: number;
    ambientColor?: THREE.ColorRepresentation;
    ambientIntensity?: number;
    hemiSky?: THREE.ColorRepresentation;
    hemiGround?: THREE.ColorRepresentation;
    hemiIntensity?: number;
}
export interface AtmosphereOptions extends AtmosphereTargets {
    /** Required with the `new Atmosphere(options)` form; omitted with `new Atmosphere(scene, options)`. */
    scene?: THREE.Scene;
    fog?: 'exp2' | 'linear' | 'none';
    /** Create a HemisphereLight fill (default true). */
    hemisphere?: boolean;
    /** Blend rate toward targets (1/s, default 2). `blendRate` is accepted as an alias. */
    smoothing?: number;
    blendRate?: number;
    /** Drive `scene.background` with the fog color while no sky dome is attached (default true). */
    background?: boolean;
    /** Create and attach a sky dome (`true` = defaults). */
    sky?: SkyDomeOptions | boolean;
    /** Aliases for the hemisphere colors. */
    ambientSky?: THREE.ColorRepresentation;
    ambientGround?: THREE.ColorRepresentation;
}
/** Shape of `SceneBuilder.blend` (structural, so lighting does not depend on scene). */
export interface ZoneBlendLike {
    ambientColor: THREE.Color;
    ambientIntensity: number;
    fogColor: THREE.Color;
    fogDensity: number;
}
export declare class Atmosphere {
    readonly scene: THREE.Scene;
    readonly fog: THREE.FogExp2 | THREE.Fog | null;
    readonly ambient: THREE.AmbientLight;
    readonly hemi: THREE.HemisphereLight | null;
    smoothing: number;
    sky: SkyDome | null;
    /** Current lightning flash level (0..). */
    flashLevel: number;
    private readonly target;
    private readonly baseAmbient;
    private readonly flashColor;
    private flashDecay;
    private currentAmbientIntensity;
    private readonly setBackground;
    constructor(o: AtmosphereOptions);
    constructor(scene: THREE.Scene, o?: AtmosphereOptions);
    setTarget(t: AtmosphereTargets): void;
    /** Jump straight to the targets (level load, teleports). */
    snap(): void;
    /**
     * Copy an already-blended zone state (e.g. `sceneBuilder.blend`, smoothed by SceneBuilder) into the targets and
     * current values, so the two smoothing stages don't stack.
     */
    applyZoneBlend(z: ZoneBlendLike): void;
    /** Lightning / explosion flash; decays exponentially. Also drives the sky dome's flash uniform. */
    flash(amount?: number, decay?: number, color?: THREE.ColorRepresentation): void;
    /** Alias of `flash(strength, 7.5)`. */
    flashLightning(strength?: number): void;
    attachSky(sky: SkyDome): this;
    /** Per frame. Pass the camera (or its world position) so the sky dome stays centered on the viewer. */
    update(dt: number, elapsed: number, camera?: THREE.Camera | THREE.Vector3): void;
    private step;
    dispose(): void;
}
export interface SkyDomeOptions {
    radius?: number;
    zenith?: THREE.ColorRepresentation;
    horizon?: THREE.ColorRepresentation;
    ground?: THREE.ColorRepresentation;
    /** Direction toward the sun/moon (normalized internally). */
    sunDirection?: THREE.Vector3Like;
    sunColor?: THREE.ColorRepresentation;
    /** Angular disc radius in degrees (default 1.6 — a large night moon). */
    sunSize?: number;
    /** Glow halo strength around the disc (default 0.35). */
    sunGlow?: number;
    cloudColor?: THREE.ColorRepresentation;
    /** 0..1 coverage (default 0.45). */
    cloudCover?: number;
    /** Cloud drift speed (default 0.012). */
    cloudSpeed?: number;
    /** Cloud feature scale (default 1.6). */
    cloudScale?: number;
    /** 0..1 storm darkening (default 0). */
    storm?: number;
}
export interface SkyUniforms {
    zenith: {
        value: THREE.Color;
    };
    horizon: {
        value: THREE.Color;
    };
    ground: {
        value: THREE.Color;
    };
    sunDirection: {
        value: THREE.Vector3;
    };
    sunColor: {
        value: THREE.Color;
    };
    sunCos: {
        value: number;
    };
    sunGlow: {
        value: number;
    };
    cloudColor: {
        value: THREE.Color;
    };
    cloudCover: {
        value: number;
    };
    cloudSpeed: {
        value: number;
    };
    cloudScale: {
        value: number;
    };
    storm: {
        value: number;
    };
    flash: {
        value: number;
    };
    time: {
        value: number;
    };
}
export interface SkyDome {
    mesh: THREE.Mesh;
    material: THREE.MeshBasicNodeMaterial;
    uniforms: SkyUniforms;
    setStorm(v: number): void;
    flash(v: number): void;
    /** Advance cloud time and follow the camera (call each frame). */
    update(elapsed: number, camera?: THREE.Camera | THREE.Vector3): void;
    dispose(): void;
}
/** Alias kept for API compatibility. */
export type SkyDomeHandle = SkyDome;
/**
 * Procedural sky: zenith/horizon/ground gradient, sun/moon disc + halo, wispy fBm clouds, storm darkening and a
 * lightning flash uniform — authored entirely in TSL on a `MeshBasicNodeMaterial`.
 */
export declare function createSkyDome(o?: SkyDomeOptions): SkyDome;
