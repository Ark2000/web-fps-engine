/**
 * Deterministic procedural stereo impulse responses for `ConvolverNode` reverbs.
 * Same seed, length, decay and sample rate → bit-identical buffer.
 */
export interface EarlyReflections {
    /** Number of discrete taps (default 8). */
    count?: number;
    /** Window the taps fall in, seconds (default 0.08). */
    time?: number;
    /** Peak tap gain relative to the tail (default 0.6). */
    gain?: number;
}
export interface ImpulseOptions {
    /** Tail length in seconds. */
    seconds: number;
    /** Exponent of the `(1 - t)^decay` envelope; higher = shorter perceived tail. */
    decay: number;
    /** RNG seed (any 32-bit integer). */
    seed?: number;
    /** Discrete early reflections (`true` = defaults). */
    early?: boolean | EarlyReflections;
    /** Pre-delay before the tail, seconds (default 0). */
    preDelay?: number;
    /** One-pole lowpass amount 0..1 over the tail, darkening late energy (default 0). */
    damping?: number;
    /** Inter-channel decorrelation 0..1 (default 1: fully independent noise per channel). */
    width?: number;
}
/** mulberry32: tiny, fast, deterministic. Returns floats in [0, 1). */
export declare function mulberry32(seed: number): () => number;
/** Fill two channels with the impulse (exposed for Node tests without an AudioContext). */
export declare function fillImpulse(left: Float32Array, right: Float32Array, sampleRate: number, o: ImpulseOptions): void;
/** Create a stereo IR buffer on `ctx`. */
export declare function createImpulse(ctx: BaseAudioContext, o: ImpulseOptions): AudioBuffer;
