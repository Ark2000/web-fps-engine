/**
 * WFE interactive prefabs — doors, light fixtures, switches and props assembled from the material library.
 *
 *  - Geometry uses meter-scale UVs (1 UV = 1 m, like `SceneBuilder` brushes), so every prefab shares the
 *    library's texel density and its world-space grain / floor-damp signature lines up with the room.
 *  - Solid parts auto-register `SpatialWorld` colliders tagged with the material's acoustic surface.
 *  - Interactive parts register with `InteractionSystem` and expose Entity I/O on the `EntityBus`:
 *
 *      door      inputs  Open Close Toggle Lock Unlock          outputs OnOpen OnClose OnFullyOpen OnFullyClosed OnLockedUse
 *      light     inputs  TurnOn TurnOff Toggle SetStyle         outputs OnTurnOn OnTurnOff
 *      switch    inputs  Press TurnOn TurnOff Toggle Lock Unlock outputs OnPressed OnOn OnOff
 *      fusebox   inputs  Open Close Toggle                      outputs OnOpen OnClose (+ InteractionSystem outputs)
 *      pickups   inputs  Hide Show                              outputs OnPickup
 *
 * Motion is weighted: door leaves ride an under-damped spring (latch settle, heavy slam with camera-ready
 * `onSlam` strength), switches snap with a short overshoot. `update(dt)` is allocation-free.
 */
import * as THREE from 'three/webgpu';
import type { EntityBus } from '../scene/EntityBus';
import type { LightRig, RigLight } from '../lighting/LightRig';
import type { LightStylePreset } from '../lighting/LightStyle';
import type { InteractionSystem } from '../items/InteractionSystem';
import type { Inventory } from '../items/Inventory';
import { type SpatialWorld, type Vec3Like } from '../world/SpatialWorld';
import type { MaterialLibrary } from './materials';
import type { SfxSink } from './sfx';
export interface PrefabContext {
    materials: MaterialLibrary;
    /** Where prefab groups are added (usually the scene or a zone group). */
    parent: THREE.Object3D;
    world?: SpatialWorld;
    bus?: EntityBus;
    interactions?: InteractionSystem;
    inventory?: Inventory;
    lights?: LightRig;
    sounds?: SfxSink;
    /** Cast/receive shadows on prefab meshes (default false). */
    shadows?: boolean;
}
export interface PrefabHandle {
    readonly id: string;
    readonly group: THREE.Group;
    /** SpatialWorld collider ids owned by the prefab. */
    readonly colliders: number[];
    update(dt: number, elapsed?: number): void;
    dispose(): void;
}
/** Rewrite a geometry's UVs so 1 UV unit = 1 m (box-style planar projection in local space). */
export declare function meterUVs(geo: THREE.BufferGeometry): THREE.BufferGeometry;
/** Cylinder with meter UVs (side: arc length × height; caps: planar). */
export declare function cylinderGeometry(rTop: number, rBottom: number, h: number, seg?: number, open?: boolean): THREE.BufferGeometry;
export type DoorKind = 'metal' | 'wood';
export interface DoorSpec {
    id?: string;
    /** Bottom center of the doorway. */
    x: number;
    y?: number;
    z: number;
    /** Rotation of the doorway about Y (radians). The door closes along local X; opens toward local -Z. */
    yaw?: number;
    width?: number;
    height?: number;
    thickness?: number;
    kind?: DoorKind;
    /** 'swing' (hinged on local -X) or 'slide' (slides along local -X). */
    motion?: 'swing' | 'slide';
    /** Swing angle in degrees (default 100). */
    openAngle?: number;
    locked?: boolean;
    requiresItem?: string;
    consumeItem?: boolean;
    prompt?: string;
    lockedPrompt?: string;
    /** Seconds before swinging shut on its own (0 = never, default). */
    autoClose?: number;
    startOpen?: boolean;
    /** Frame (jambs + header) around the leaf (default true). */
    frame?: boolean;
    /** Heavy close: strength 0..1 (feed `CameraRig.jolt`/`addTrauma`). */
    onSlam?: (strength: number) => void;
}
export interface DoorHandle extends PrefabHandle {
    readonly kind: DoorKind;
    readonly leaf: THREE.Mesh;
    readonly pivot: THREE.Group;
    /** Leaf collider (disabled while open), -1 without a world. */
    readonly leafCollider: number;
    /** 0 closed … 1 open (spring value). */
    readonly openness: number;
    readonly isOpen: boolean;
    locked: boolean;
    open(): boolean;
    close(): void;
    toggle(): boolean;
    lock(): void;
    unlock(): void;
}
export declare function createDoor(ctx: PrefabContext, spec: DoorSpec): DoorHandle;
export type FixtureKind = 'tube' | 'cage' | 'pendant';
export interface LightFixtureSpec {
    id?: string;
    /** Mounting point (ceiling attachment). */
    x: number;
    y: number;
    z: number;
    yaw?: number;
    kind?: FixtureKind;
    color?: THREE.ColorRepresentation;
    intensity?: number;
    distance?: number;
    decay?: number;
    style?: LightStylePreset | string;
    on?: boolean;
    castShadow?: boolean;
    /** Pendant cable length (m, default 0.6). */
    drop?: number;
    /** Diffuser glow at full power (default 3.5). */
    glow?: number;
    /** LightRig options. */
    priority?: number;
    alwaysActive?: boolean;
}
export interface LightFixtureHandle extends PrefabHandle {
    readonly light: THREE.PointLight;
    readonly diffuser: THREE.MeshStandardNodeMaterial;
    readonly rigLight: RigLight | null;
    /** World position of the ballast (for a `transformer_hum` loop). */
    readonly humAt: Vec3Like;
    on: boolean;
    setStyle(style: LightStylePreset | string): void;
}
export declare function createLightFixture(ctx: PrefabContext, spec: LightFixtureSpec): LightFixtureHandle;
export type SwitchKind = 'rocker' | 'lever' | 'button';
export interface SwitchSpec {
    id?: string;
    /** Wall mounting point (plate center); the plate faces local +Z. */
    x: number;
    y?: number;
    z: number;
    yaw?: number;
    kind?: SwitchKind;
    on?: boolean;
    /** Entity selectors driven by this switch (e.g. `'@corridor_lights'`). */
    targets?: string | readonly string[];
    /** Inputs sent to targets (default rocker/lever: TurnOn/TurnOff; button: Toggle). */
    onAction?: string;
    offAction?: string;
    prompt?: string;
    locked?: boolean;
    requiresItem?: string;
    holdTime?: number;
    onChange?: (on: boolean) => void;
}
export interface SwitchHandle extends PrefabHandle {
    readonly kind: SwitchKind;
    readonly toggleMesh: THREE.Object3D;
    on: boolean;
    press(): void;
}
export declare function createSwitch(ctx: PrefabContext, spec: SwitchSpec): SwitchHandle;
export type PropKind = 'crate' | 'barrel' | 'cabinet' | 'table' | 'chair' | 'pipe' | 'vent' | 'fusebox' | 'keycard' | 'clipboard';
export declare const PROP_KINDS: readonly PropKind[];
export interface PropSpec {
    id?: string;
    /** Floor point under the prop (wall mount point for vent/fusebox; pipe center for pipes). */
    x: number;
    y?: number;
    z: number;
    yaw?: number;
    /** Register colliders (default true for furniture, false for pickups/vents). */
    collide?: boolean;
    /** Pipe length (m, default 3), pipe radius (default 0.08). */
    length?: number;
    radius?: number;
    /** Crate edge (default 0.8). */
    size?: number;
    /** Pickups: inventory item id (default 'keycard' / 'clipboard'). */
    item?: string;
    count?: number;
    /** Clipboard: document archived on pickup. */
    document?: {
        title: string;
        body: string;
    };
    /** Keycard / fusebox accent color. */
    color?: THREE.ColorRepresentation;
    prompt?: string;
    /** Fusebox: item needed to open (e.g. 'fuse'). */
    requiresItem?: string;
    onPickup?: (item: string) => void;
}
export interface PropHandle extends PrefabHandle {
    readonly kind: PropKind;
    /** Present for keycard / clipboard / fusebox. */
    readonly interactive: boolean;
    /** Fusebox panel open state; pickups: collected. */
    readonly state: {
        open: boolean;
        collected: boolean;
    };
}
export declare function createProp(ctx: PrefabContext, kind: PropKind, spec: PropSpec): PropHandle;
/** Convenience collection: shared context, one `update(dt)` for every prefab it created. */
export declare class PrefabKit {
    readonly ctx: PrefabContext;
    readonly items: PrefabHandle[];
    constructor(ctx: PrefabContext);
    door(spec: DoorSpec): DoorHandle;
    light(spec: LightFixtureSpec): LightFixtureHandle;
    switch(spec: SwitchSpec): SwitchHandle;
    prop(kind: PropKind, spec: PropSpec): PropHandle;
    get(id: string): PrefabHandle | undefined;
    update(dt: number, elapsed?: number): void;
    dispose(): void;
    private track;
}
