export interface LoopOptions {
    maxDt?: number;
    fixedStep?: number;
    onFrame: (dt: number, elapsed: number, rawDtMs: number) => void;
}
export declare class Loop {
    private readonly maxDt;
    private readonly fixedStep;
    private readonly onFrame;
    private rafId;
    private running;
    private lastTs;
    private elapsed;
    private acc;
    constructor(opts: LoopOptions);
    get isRunning(): boolean;
    get time(): number;
    start(): void;
    stop(): void;
    /** Step deterministically (used in headless tests / simulation). */
    step(dt: number): void;
    private readonly tick;
}
