/**
 * SceneBuilder — declarative Hammer-style brushes, rooms, zones (PVS-lite visibility + atmosphere blending),
 * trigger volumes and `trigger_look`, all wired into `THREE.Scene`, `SpatialWorld` and the `EntityBus`.
 *
 * Brush UVs are generated in world meters (world-aligned, like Hammer's default texture alignment), so a
 * material tiles seamlessly across adjacent brushes and rooms regardless of their size.
 */
import * as THREE from 'three/webgpu';
import { type SpatialWorld, type Vec3Like } from '../world/SpatialWorld';
import type { EntityBus } from './EntityBus';
export type Vec3Tuple = readonly [number, number, number];
/** Anything that can hand out materials by name (e.g. `createMaterialLibrary()`). */
export interface MaterialSource {
    get(name: string): THREE.Material;
}
export interface BoxSpec {
    id?: string;
    /** Center. */
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    yaw?: number;
    material?: THREE.Material | string;
    /** Acoustic surface tag (defaults to `material.userData.surface`, then the builder default). */
    surface?: string;
    /** Register a SpatialWorld collider (default true). */
    collide?: boolean;
    mask?: number;
    /** Zone group to parent into (for zone visibility culling). */
    zone?: string;
    /** Texture meters per UV unit (default builder `uvScale`). */
    uvScale?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
    /** Visual only for a specific parent instead of the zone/root group. */
    parent?: THREE.Object3D;
}
export interface BrushHandle {
    id: string;
    mesh: THREE.Mesh;
    colliderId: number;
    surface: string;
    zone: string | null;
    min: THREE.Vector3;
    max: THREE.Vector3;
}
export type WallSide = 'north' | 'south' | 'east' | 'west';
export interface DoorwaySpec {
    wall: WallSide;
    /** Offset of the opening center along the wall from the wall center (meters). */
    offset?: number;
    width?: number;
    height?: number;
    /** Optional sill height (windows / pass-throughs), default 0. */
    sill?: number;
}
export interface RoomSpec {
    id: string;
    /** Floor center X/Z and floor height. */
    x: number;
    z: number;
    y?: number;
    /** Interior width (X), depth (Z), height (Y). */
    w: number;
    d: number;
    h: number;
    wall?: number;
    floor?: boolean;
    ceiling?: boolean;
    walls?: Partial<Record<WallSide, boolean>>;
    floorMaterial?: THREE.Material | string;
    wallMaterial?: THREE.Material | string;
    ceilingMaterial?: THREE.Material | string;
    floorSurface?: string;
    wallSurface?: string;
    ceilingSurface?: string;
    doors?: readonly DoorwaySpec[];
    /** Parent into this zone; `true` auto-creates a zone with the room id covering the interior. */
    zone?: string | true | Omit<ZoneSpec, 'id' | 'min' | 'max'>;
    uvScale?: number;
}
export interface RoomHandle {
    id: string;
    group: THREE.Group;
    brushes: BrushHandle[];
    min: THREE.Vector3;
    max: THREE.Vector3;
    /** World-space centers of door openings (bottom center). */
    openings: {
        wall: WallSide;
        x: number;
        y: number;
        z: number;
        width: number;
        height: number;
    }[];
}
export interface ZoneSpec {
    id: string;
    min: Vec3Tuple;
    max: Vec3Tuple;
    ambientColor?: THREE.ColorRepresentation;
    ambientIntensity?: number;
    fogColor?: THREE.ColorRepresentation;
    fogDensity?: number;
    /** Reverb send level 0..1 for audio. */
    reverbSend?: number;
    /** Zones visible from inside this one (PVS-lite). Omit = everything visible. */
    visibleZones?: readonly string[];
    /** Higher wins when zones overlap (default 0; ties → smaller volume). */
    priority?: number;
}
export interface Zone {
    id: string;
    min: THREE.Vector3;
    max: THREE.Vector3;
    group: THREE.Group;
    ambientColor: THREE.Color;
    ambientIntensity: number;
    fogColor: THREE.Color;
    fogDensity: number;
    reverbSend: number;
    visibleZones: Set<string> | null;
    priority: number;
    volume: number;
}
/** Smoothly blended zone parameters (read each frame by `Atmosphere.applyZoneBlend` / audio). */
export interface ZoneBlendState {
    ambientColor: THREE.Color;
    ambientIntensity: number;
    fogColor: THREE.Color;
    fogDensity: number;
    reverbSend: number;
}
export interface TriggerSpec {
    id: string;
    min: Vec3Tuple;
    max: Vec3Tuple;
    /** `once` = trigger_once (fires then removes itself), `multiple` = trigger_multiple. */
    mode?: 'once' | 'multiple';
    /** Re-arm delay for `multiple` after an OnEnter (default 0). */
    wait?: number;
    enabled?: boolean;
    tags?: readonly string[];
    onEnter?: () => void;
    onExit?: () => void;
}
export interface Trigger {
    id: string;
    min: THREE.Vector3;
    max: THREE.Vector3;
    mode: 'once' | 'multiple';
    wait: number;
    enabled: boolean;
    inside: boolean;
    cooldown: number;
    fired: number;
    onEnter?: () => void;
    onExit?: () => void;
}
export interface LookTriggerSpec {
    id: string;
    target: Vec3Like | Vec3Tuple;
    /** Max distance from eye (default 12). */
    range?: number;
    /** Cone half-angle in degrees (default 10). */
    angle?: number;
    /** Seconds the player must keep looking (default 0.5). */
    dwell?: number;
    /** Fire once (default true). */
    once?: boolean;
    /** Require an unobstructed sight line through the SpatialWorld (default true). */
    requireLOS?: boolean;
    enabled?: boolean;
    onTrigger?: () => void;
}
export interface LookTrigger {
    id: string;
    target: THREE.Vector3;
    range: number;
    cosAngle: number;
    dwell: number;
    once: boolean;
    requireLOS: boolean;
    enabled: boolean;
    timer: number;
    looking: boolean;
    fired: number;
    onTrigger?: () => void;
}
export interface SceneBuilderOptions {
    scene: THREE.Object3D;
    world?: SpatialWorld;
    bus?: EntityBus;
    materials?: MaterialSource;
    /** Meters per UV unit for generated brush UVs (default 1: 1 UV = 1 m). */
    uvScale?: number;
    defaultSurface?: string;
    defaultMaterial?: THREE.Material;
    /** Player height used for trigger overlap below the eye (default 1.6). */
    playerHeight?: number;
    /** Zone blend rate (1/s, default 2.5). */
    blendRate?: number;
    /** Defaults used for zones that omit a field (and when outside all zones). */
    zoneDefaults?: {
        ambientColor?: THREE.ColorRepresentation;
        ambientIntensity?: number;
        fogColor?: THREE.ColorRepresentation;
        fogDensity?: number;
        reverbSend?: number;
    };
    shadows?: boolean;
    onZoneChange?: (to: Zone | null, from: Zone | null) => void;
}
/**
 * Rewrite a geometry's UVs as world-aligned planar projections (dominant normal axis), in meters / `scale`.
 * `offset` is the geometry's world translation (for seamless tiling across separate meshes).
 */
export declare function applyWorldUVs(geo: THREE.BufferGeometry, scale?: number, offset?: Vec3Like, yaw?: number): THREE.BufferGeometry;
/** Box geometry with world-meter UVs. */
export declare function createBrushGeometry(w: number, h: number, d: number, scale?: number, offset?: Vec3Like, yaw?: number): THREE.BufferGeometry;
export declare class SceneBuilder {
    readonly root: THREE.Object3D;
    readonly world: SpatialWorld | null;
    readonly bus: EntityBus | null;
    readonly brushes: BrushHandle[];
    readonly rooms: Map<string, RoomHandle>;
    readonly zones: Map<string, Zone>;
    readonly triggers: Map<string, Trigger>;
    readonly lookTriggers: Map<string, LookTrigger>;
    readonly blend: ZoneBlendState;
    currentZone: Zone | null;
    onZoneChange: SceneBuilderOptions['onZoneChange'];
    private readonly materials;
    private readonly uvScale;
    private readonly defaultSurface;
    private readonly defaultMaterial;
    private readonly playerHeight;
    private readonly blendRate;
    private readonly shadows;
    private readonly fallback;
    private readonly surfaceByCollider;
    private readonly ownedGeometries;
    private readonly zoneList;
    private readonly triggerList;
    private readonly lookList;
    private autoId;
    constructor(o: SceneBuilderOptions);
    resolveMaterial(m: THREE.Material | string | undefined): THREE.Material;
    addBox(spec: BoxSpec): BrushHandle;
    /** Build floor, ceiling and four walls (with doorway cut-outs) around an interior volume. */
    addRoom(spec: RoomSpec): RoomHandle;
    addZone(spec: ZoneSpec): Zone;
    /** Get (creating lazily) the group that holds a zone's geometry. */
    zoneGroup(id: string): THREE.Group;
    /** Zone containing a point (highest priority, then smallest volume). */
    zoneAt(x: number, y: number, z: number): Zone | null;
    /** Apply PVS-lite visibility for a zone (null = show everything). */
    applyVisibility(zone: Zone | null): void;
    addTrigger(spec: TriggerSpec): Trigger;
    addLookTrigger(spec: LookTriggerSpec): LookTrigger;
    /**
     * Track the player: zone membership + visibility + atmosphere blending, volume triggers, look triggers.
     * `eye` is the camera position; `forward` (unit) enables `trigger_look`. Zero allocations.
     */
    update(dt: number, eye: Vec3Like, forward?: Vec3Like): void;
    private updateLook;
    /** Acoustic surface tag under a point (first brush within 2.5 m below), e.g. for footsteps & impacts. */
    querySurface(x: number, y: number, z: number, maxDrop?: number): string;
    dispose(): void;
}
