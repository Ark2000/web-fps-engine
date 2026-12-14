import * as THREE from 'three/webgpu';
export interface LiveMonitorOptions {
    /** Render target width in pixels (default 320). */
    width?: number;
    /** Render target height in pixels (default 180). */
    height?: number;
    /** Camera vertical FOV in degrees (default 58). */
    fov?: number;
    /** Camera near plane (default 0.1). */
    near?: number;
    /** Camera far plane (default 60). */
    far?: number;
    /** Target refresh rate in Hz (default 15 for CCTV, 30 for cinema). */
    fps?: number;
    /** Objects to hide while rendering this feed (prevents feedback loops when the monitor sees itself). */
    excludeObjects?: THREE.Object3D[];
}
export interface PoseSample {
    time: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
}
/**
 * Secondary camera feed rendered into an offscreen RenderTarget for security monitors,
 * CCTV banks, and live cinema projection screens. Supports staggered update rates and
 * a zero-allocation delayed pose ring buffer for uncanny delayed/predictive playback.
 */
export declare class LiveMonitor {
    readonly target: THREE.RenderTarget;
    readonly camera: THREE.PerspectiveCamera;
    readonly excludeObjects: THREE.Object3D[];
    enabled: boolean;
    fps: number;
    private accum;
    private readonly savedVis;
    constructor(opts?: LiveMonitorOptions);
    get texture(): THREE.Texture;
    setPose(pos: [number, number, number], lookAt: [number, number, number]): this;
    exclude(...objects: THREE.Object3D[]): this;
    /** Render if the monitor's refresh interval has elapsed. Returns true when updated. */
    update(renderer: THREE.WebGPURenderer, scene: THREE.Scene, dt: number, force?: boolean): boolean;
    dispose(): void;
}
/**
 * Fixed-size ring buffer recording player transforms for delayed CCTV / cinema replay.
 */
export declare class PoseHistory {
    private readonly buf;
    private head;
    private count;
    constructor(capacity?: number);
    push(time: number, x: number, y: number, z: number, yaw: number, pitch: number): void;
    /** Sample the recorded pose `delaySec` seconds ago (clamped to oldest sample). */
    sample(now: number, delaySec: number, out?: PoseSample): PoseSample | null;
    clear(): void;
}
export interface MonitorMaterialOptions {
    /** Horizontal scanline strength (0..1, default 0.16). */
    scanlines?: number;
    /** Scanline density (default 140). */
    scanlineCount?: number;
    /** Static snow noise strength (0..1, default 0.06). */
    staticAmount?: number;
    /** Screen color tint (e.g. cold CCTV green-blue `[0.84, 0.96, 0.92]` or neutral `[1,1,1]`). */
    tint?: [number, number, number];
    /** Emissive brightness gain (default 1.25). */
    brightness?: number;
    /** Shared time uniform node (optional). */
    time?: any;
}
/**
 * Creates a WebGPU-native TSL `MeshBasicNodeMaterial` for CRT/LCD security monitors or cinema screens.
 */
export declare function createMonitorMaterial(monitor: LiveMonitor, opts?: MonitorMaterialOptions): {
    material: THREE.MeshBasicNodeMaterial;
    time: any;
    staticAmount: any;
    brightness: any;
};
