/** Exposure is a dimensionless gain applied to linear light, before tone mapping. */
export interface AutoExposureOptions {
    /** Scene luminance that leaves the manual exposure unchanged. */
    key?: number;
    /** Fraction of the measured change in stops to compensate (0..1). */
    response?: number;
    /** Bounds for adaptive gain, independent of player brightness. */
    minMultiplier?: number;
    maxMultiplier?: number;
    /** Seconds to cover half the remaining EV difference after lights go out / come on. */
    darkHalfLife?: number;
    brightHalfLife?: number;
    /** Upper-midtones above this scene-linear value limit additional gain. */
    highlightLimit?: number;
    /** Ignore small changes of the target, in stops. */
    deadBand?: number;
    /** Maximum frequency of asynchronous GPU measurements (1..30 Hz). */
    meterHz?: number;
    /** Concentrate samples around the optical axis while retaining the full field (0..0.6). */
    centerWeight?: number;
    /** Exclude near objects in the lower half of the image up to this view distance. */
    foregroundDistance?: number;
    reducedFlash?: boolean;
}
export interface ExposureReading {
    /** Trimmed geometric mean of positive scene-linear luminances. */
    luminance: number;
    /** Geometric mean of the 75th..95th percentiles. */
    highlights: number;
    p90: number;
    p99: number;
    peak: number;
    /** Fraction of the measurement area that contributed light. */
    coverage: number;
}
export interface AutoExposureSnapshot extends ExposureReading {
    enabled: boolean;
    paused: boolean;
    locked: boolean;
    reducedFlash: boolean;
    multiplier: number;
    target: number;
    /** log2(multiplier), relative to the manual exposure. */
    ev: number;
    /** Number of accepted measurements since reset. */
    samples: number;
    pending: boolean;
    error: string | null;
}
/**
 * Meter a small field of samples. Black masks and invalid pixels have no vote.
 * A handful of hot pixels in a black frame cannot stand in for the rest of the scene.
 */
export declare function measureLuminance(values: ArrayLike<number>): ExposureReading | null;
/** Frame-rate independent adaptation in stops. All time comes from rendered frames. */
export declare class AutoExposure {
    readonly options: Readonly<Required<AutoExposureOptions>>;
    private active;
    private paused;
    private locked;
    private reduced;
    private ev;
    private goal;
    private reading;
    private samples;
    private nextRead;
    private pending;
    private error;
    private generation;
    constructor(config?: boolean | AutoExposureOptions);
    get multiplier(): number;
    get enabled(): boolean;
    private get running();
    get needsSample(): boolean;
    /** Invalidate outstanding GPU work without jumping to another exposure. */
    invalidate(): void;
    /** Reset history, keeping the current on/off, lock and pause modes. */
    reset(multiplier?: number): void;
    private toEV;
    /** Switching off restores manual exposure immediately, including any player compensation. */
    setEnabled(enabled: boolean): void;
    setPaused(paused: boolean): void;
    setReducedFlash(reduced: boolean): void;
    /** Use lock(1) for equal-exposure A/B captures, or lock() to hold the current gain. */
    lock(multiplier?: number): void;
    unlock(): void;
    /** Feed linear luminances directly, e.g. from a custom meter or deterministic test. */
    meter(values: ArrayLike<number>): void;
    /** Advance once per rendered frame. Ignore discontinuities instead of integrating a pause. */
    update(dt: number): void;
    /** Issue at most one transfer at a time. Never wait on the rendering path. */
    capture(read: () => Promise<ArrayLike<number>>): Promise<void>;
    snapshot(): AutoExposureSnapshot;
}
