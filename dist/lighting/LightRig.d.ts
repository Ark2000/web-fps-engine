/**
 * LightRig — WFE managed dynamic lights with rhythmic `LightStyle` modulation, linked emissive surfaces,
 * and a distance-sorted active-light budget. `FlashlightRig` provides a toggleable, inertially damped torch.
 *
 * Budget strategy: at most `maxActiveLights` lights are ever `visible`. A light entering the budget only becomes
 * visible once a leaving light has faded out and been hidden, so the visible light *count* stays constant in
 * steady state — the renderer keeps one compiled lighting program instead of recompiling when lights swap.
 */
import * as THREE from 'three/webgpu';
import { type ReflectorOptions } from './Reflector';
import type { Vec3Like } from '../world/SpatialWorld';
import { LightStyle, type LightStylePreset } from './LightStyle';
type Dynamic = THREE.PointLight | THREE.SpotLight;
interface EmissiveLike {
    emissiveIntensity: number;
}
export type EmissiveTarget = THREE.Object3D | THREE.Material | EmissiveLike;
export interface RigLightOptions {
    light: Dynamic;
    id?: string;
    style?: LightStyle | LightStylePreset | string;
    /** Base intensity (default: the light's current intensity). */
    intensity?: number;
    /** Meshes/materials whose `emissiveIntensity` follows the style and on/off state. */
    emissive?: EmissiveTarget | readonly EmissiveTarget[];
    /** Base emissive intensity (default: each material's current value). */
    emissiveIntensity?: number;
    on?: boolean;
    /** Always inside the budget (e.g. key story lights). */
    alwaysActive?: boolean;
    /** Higher priority wins budget slots before distance (default 0). */
    priority?: number;
    /** Distance multiplier for budget ranking (big lights rank closer; default 1). */
    rangeBias?: number;
}
export interface RigLight {
    readonly id: string;
    readonly light: Dynamic;
    style: LightStyle;
    baseIntensity: number;
    on: boolean;
    alwaysActive: boolean;
    priority: number;
    rangeBias: number;
    /** 0..1 smooth on/off. */
    power: number;
    /** 0..1 smooth budget fade. */
    fade: number;
    /** Inside the distance budget this frame. */
    desired: boolean;
    /** Last sampled style brightness. */
    level: number;
    distSq: number;
    emissive: {
        mat: EmissiveLike;
        base: number;
    }[];
}
export interface LightRigOptions {
    maxActiveLights?: number;
    /** Budget fade rate (1/s, default 5). */
    fadeSpeed?: number;
    /** On/off fade rate (1/s, default 18 — snappy, like a switch). */
    powerSpeed?: number;
    /** Hysteresis: lights already in the budget rank this much closer (default 0.8 = 20% bias). */
    hysteresis?: number;
    /** Lights farther than this never enter the budget (default Infinity). */
    cullDistance?: number;
}
export declare class LightRig {
    readonly lights: RigLight[];
    maxActiveLights: number;
    fadeSpeed: number;
    powerSpeed: number;
    hysteresis: number;
    cullDistance: number;
    /** Visible light count after the last update. */
    visibleCount: number;
    private readonly ranked;
    private readonly byId;
    constructor(o?: LightRigOptions);
    add(o: RigLightOptions): RigLight;
    get(id: string): RigLight | undefined;
    remove(rl: RigLight | string): void;
    setOn(rl: RigLight | string, on: boolean): void;
    toggle(rl: RigLight | string): void;
    setStyle(rl: RigLight | string, style: LightStylePreset | string): void;
    /** Per frame: rank by distance from `viewer`, fade budget, sample styles, drive lights & emissives. */
    update(dt: number, elapsed: number, viewer: Vec3Like): void;
    dispose(): void;
}
export interface FlashlightOptions {
    camera: THREE.Camera;
    color?: THREE.ColorRepresentation;
    intensity?: number;
    distance?: number;
    /** Cone half-angle in degrees (default 26). */
    angle?: number;
    penumbra?: number;
    decay?: number;
    castShadow?: boolean;
    /** Near plane shared by the cookie and shadow projection, in world units.
     * Must be finite, positive and below the projected range. Defaults to 0.1
     * with shadows, otherwise keeps Three's native cookie-only projection. */
    shadowNear?: number;
    /** Signed, finite depth bias. Default -0.0005 with shadows, otherwise 0. */
    shadowBias?: number;
    /** Finite non-negative offset along the surface normal, in world units. Default 0. */
    shadowNormalBias?: number;
    /** Generate and assign a soft procedural cookie (`SpotLight.map`; shadows required on WebGL2). */
    cookie?: boolean;
    /** Optional finite-throw reflector. Replaces the legacy cookie, defaults decay to 0. */
    reflector?: ReflectorOptions;
    /** Optional angular lag limit in radians, in [0, pi]. Applied before sway. */
    maxLagAngle?: number;
    /** Aim lag stiffness (1/s, default 14; lower = lazier). */
    lag?: number;
    /** Hand sway amount (default 1). */
    sway?: number;
    /** Offset from the eye in camera space (default right/down of the eye). */
    offset?: Vec3Like;
    on?: boolean;
    /** Battery 0..1 (default 1). Below `lowBatteryAt`, the beam dims and flickers. */
    battery?: number;
    lowBatteryAt?: number;
    /** Battery drain per second while on (default 0 = infinite). */
    drain?: number;
    onToggle?: (on: boolean) => void;
}
/** Radial falloff + hot core + faint reflector ring (RGBA8). Pure, deterministic. */
export declare function createFlashlightCookie(size?: number): THREE.DataTexture;
export declare class FlashlightRig {
    readonly spot: THREE.SpotLight;
    readonly object: THREE.Group<THREE.Object3DEventMap>;
    readonly camera: THREE.Camera;
    readonly cookie: THREE.DataTexture | null;
    intensity: number;
    lag: number;
    sway: number;
    battery: number;
    lowBatteryAt: number;
    drain: number;
    /** Force the low-battery flicker regardless of charge (horror beats). */
    forceFlicker: boolean;
    onToggle: FlashlightOptions['onToggle'];
    private _on;
    private power;
    private readonly offset;
    private readonly maxLagAngle?;
    private readonly aim;
    private readonly flicker;
    private initialized;
    constructor(o: FlashlightOptions);
    get on(): boolean;
    setOn(on: boolean): void;
    toggle(): boolean;
    /** Cut any aim lag across a camera cut, teleport or replay boundary. */
    resetAim(): void;
    /** Add the flashlight's world-space group to a scene. */
    addTo(scene: THREE.Object3D): this;
    /**
     * @param moving 0..1 locomotion amount (scales hand sway).
     * @param emitter Optional world-space origin on the animated light model.
     * @param convergence Aim at the centre ray this many metres from the eye,
     *   before adding reactive aim lag and sway. Zero keeps a parallel beam.
     */
    update(dt: number, elapsed: number, moving?: number, emitter?: Vec3Like, convergence?: number): void;
    dispose(): void;
}
export {};
