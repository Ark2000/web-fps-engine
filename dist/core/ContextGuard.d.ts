export interface ContextHandlers {
    lost?: () => void;
    restored?: () => Promise<void> | void;
}
export declare class ContextGuard {
    private readonly canvas;
    private readonly handlers;
    private readonly onLostInternal;
    private readonly onRestoredInternal;
    private lost;
    constructor(canvas: HTMLCanvasElement, onLostInternal: () => void, onRestoredInternal: () => Promise<void>);
    get isLost(): boolean;
    add(h: ContextHandlers): () => void;
    private readonly handleLost;
    private readonly handleRestored;
    private restoreFlow;
    dispose(): void;
}
