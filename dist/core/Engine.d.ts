import * as THREE from 'three/webgpu';
import { type Caps, type RenderBackend } from './Caps';
import { type QualityTier } from './Quality';
import { Stats } from './Stats';
import { ContextGuard, type ContextHandlers } from './ContextGuard';
import type { MeasuredFrame } from './FrameCapture';
export interface System {
    /** Once per submitted frame. The same sample object is reused. */
    measured?(sample: Readonly<MeasuredFrame>): void;
    update?(dt: number, elapsed: number): void;
    late?(dt: number, elapsed: number): void;
    render?(dt: number, elapsed: number): void;
    resize?(width: number, height: number): void;
    onTier?(tier: QualityTier): void;
    restore?(): Promise<void> | void;
    dispose?(): void;
}
export interface EngineOptions {
    canvas: HTMLCanvasElement;
    tiers?: Record<string, QualityTier>;
    pickTier?: (caps: Caps) => string;
    tier?: string;
    maxDt?: number;
    fixedStep?: number;
    pauseOnHidden?: boolean;
    powerPreference?: 'high-performance' | 'low-power';
    antialias?: boolean;
    /** Force WebGL2 fallback backend (default false: prefers WebGPU with automatic WebGL2 fallback). */
    forceWebGL?: boolean;
    /** Enable multisampled default canvas / scene targets where supported. */
    samples?: number;
}
export declare class Engine {
    readonly canvas: HTMLCanvasElement;
    readonly renderer: THREE.WebGPURenderer;
    readonly caps: Caps;
    readonly backend: RenderBackend;
    readonly tiers: Record<string, QualityTier>;
    readonly stats: Stats;
    readonly marks: Map<string, number>;
    readonly contextGuard: ContextGuard;
    private _tier;
    private readonly systems;
    private readonly tierListeners;
    private readonly loop;
    private readonly pauseReasons;
    private readonly pauseOnHidden;
    private disposed;
    private readonly sample;
    private constructor();
    static create(opts: EngineOptions): Promise<Engine>;
    get tier(): QualityTier;
    get isPaused(): boolean;
    add(sys: System): this;
    remove(sys: System): void;
    start(): void;
    stop(): void;
    pause(reason?: string): void;
    resume(reason?: string): void;
    step(dt: number): void;
    setTier(name: string): void;
    onTierChange(cb: (tier: QualityTier) => void): () => void;
    onContext(h: ContextHandlers): () => void;
    compile(scene: THREE.Scene, camera: THREE.Camera): Promise<void>;
    /**
     * Simulate or recover from a WebGPU device loss cleanly without page reload.
     * Used by `wfe qa contextloss` on WebGPU and by applications handling GPU resets.
     */
    simulateDeviceLoss(durationMs?: number): Promise<void>;
    mark(name: string): void;
    private readonly onFrame;
    private readonly handleResize;
    private readonly handleVisibility;
    dispose(): void;
}
