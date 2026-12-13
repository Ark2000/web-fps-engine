export interface ContextLostInfo {
    api?: string;
    reason?: string | null;
    message?: string;
}
export interface ContextHandlers {
    lost?: (info?: ContextLostInfo) => void;
    restored?: () => Promise<void> | void;
}
/**
 * Unified GPU context/device loss guard supporting BOTH WebGPU (`renderer.onDeviceLost`)
 * and WebGL2 fallback (`webglcontextlost` / `webglcontextrestored`).
 */
export declare class ContextGuard {
    private readonly canvas;
    private readonly handlers;
    private readonly onLostInternal;
    private readonly onRestoredInternal;
    private lost;
    constructor(canvas: HTMLCanvasElement, onLostInternal: (info?: ContextLostInfo) => void, onRestoredInternal: () => Promise<void>);
    get isLost(): boolean;
    add(h: ContextHandlers): () => void;
    /** Programmatically signal a device/context loss (used by WebGPU `renderer.onDeviceLost` and QA). */
    notifyLost(info?: ContextLostInfo): void;
    /** Programmatically trigger recovery flow (after WebGPU re-init or WebGL restore). */
    notifyRestored(): Promise<void>;
    private readonly handleWebGLLost;
    private readonly handleWebGLRestored;
    private restoreFlow;
    dispose(): void;
}
