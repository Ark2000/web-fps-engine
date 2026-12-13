/**
 * AudioEngine: buses, master dynamics, convolution reverb send, pooled spatial voices, listener, occlusion,
 * and the dialogue queue.
 *
 * Graph:
 *   voice chain: source → gain → lowpass → [panner] → bus ─┐
 *                               └→ send ─→ convolver → reverbReturn → master
 *   bus (music|sfx|voice|ambience): gain → [duck gain (music, ambience)] → master
 *   master: gain → compressor → limiter → destination
 *
 * Hot-path writes (listener, panner positions, occlusion) assign `AudioParam.value` directly, so no automation
 * events accumulate frame after frame. Chains (gain + filter + panner + send) are pooled and fully reset on
 * reuse; source nodes are one-shot and disconnected as soon as they end.
 */
import { type ImpulseOptions } from './impulse';
import { VoiceQueue } from './VoiceQueue';
export type BusName = 'master' | 'music' | 'sfx' | 'voice' | 'ambience';
export type ChannelBus = Exclude<BusName, 'master'>;
export interface Vec3Like {
    x: number;
    y: number;
    z: number;
}
export interface AudioEngineOptions {
    /** Existing context (default: a new `AudioContext`, created suspended until `unlock()`). */
    ctx?: AudioContext;
    /** Buses to create besides master (default all four). */
    buses?: BusName[];
    /** Reverb IR; omit for no reverb send. */
    reverb?: ImpulseOptions;
    /** Wet return level (default 1). */
    reverbLevel?: number;
    /** Spatial panning model (default 'HRTF'; 'equalpower' is cheaper on mobile). */
    panning?: PanningModelType;
    /** Concurrent one-shot cap; the oldest non-loop voice is stolen beyond it (default 32). */
    maxVoices?: number;
    /** Ducking level applied to music & ambience while dialogue plays (default 0.35; 1 disables). */
    duck?: number;
    /** Suspend while the page is hidden (default true). */
    pauseOnHidden?: boolean;
    /** Distance model defaults for spatial voices. */
    distance?: {
        model?: DistanceModelType;
        ref?: number;
        max?: number;
        rolloff?: number;
    };
}
export interface PlayOptions {
    bus?: ChannelBus;
    /** Linear gain (default 1). */
    gain?: number;
    /** Playback rate (default 1). */
    rate?: number;
    detune?: number;
    /** World position → spatial voice through a pooled PannerNode. */
    at?: Vec3Like;
    loop?: boolean;
    /** Reverb send level 0..1 (default 0; spatial voices default 0.25 when a reverb exists). */
    reverb?: number;
    /** Lowpass cutoff in Hz (default open). */
    lowpass?: number;
    /** Start offset into the buffer, seconds. */
    offset?: number;
    /** Context time to start at (default now). */
    when?: number;
    /** Fade-in seconds. */
    fadeIn?: number;
    refDistance?: number;
    maxDistance?: number;
    rolloff?: number;
    onEnded?: () => void;
}
export interface VoiceHandle {
    readonly id: number;
    readonly playing: boolean;
    readonly ended: Promise<void>;
    stop(fade?: number): void;
    setPosition(p: Vec3Like): void;
    setGain(v: number, ramp?: number): void;
    setRate(v: number): void;
    setLowpass(hz: number): void;
    setReverb(v: number): void;
}
export type LoopHandle = VoiceHandle;
export declare class AudioEngine {
    readonly ctx: AudioContext;
    readonly master: GainNode;
    readonly buses: Partial<Record<ChannelBus, GainNode>>;
    readonly compressor: DynamicsCompressorNode;
    readonly limiter: DynamicsCompressorNode;
    readonly voice: VoiceQueue;
    convolver: ConvolverNode | null;
    private readonly reverbReturn;
    private readonly ducks;
    private readonly duckLevel;
    private readonly panning;
    private readonly maxVoices;
    private readonly dist;
    private readonly poolSpatial;
    private readonly poolFlat;
    private readonly active;
    private readonly loops;
    private readonly noiseCache;
    private seq;
    private unlocked;
    private userSuspended;
    private hidden;
    private readonly volumes;
    private unlockCleanup;
    private visCleanup;
    constructor(o?: AudioEngineOptions);
    /** True once a gesture has resumed the context. */
    get isUnlocked(): boolean;
    /** Context time. */
    get now(): number;
    /** Resume the context from a user gesture (also primes iOS with a silent buffer). */
    unlock(): Promise<void>;
    /** Install one-shot gesture listeners that call `unlock()` (pointerdown, keydown, touchend). */
    autoUnlock(target?: EventTarget): void;
    /** User-level pause (menus, context loss). */
    suspend(): void;
    resume(): void;
    /** Bus volume, smoothed over ~15 ms. */
    setVolume(bus: BusName, v: number): void;
    getVolume(bus: BusName): number;
    /** Replace the reverb impulse (e.g. per zone). */
    setReverb(o: ImpulseOptions | AudioBuffer | null): void;
    setReverbLevel(v: number): void;
    /** Shared cached white noise (mono, deterministic per seed). */
    noise(seconds?: number, seed?: number): AudioBuffer;
    /** Bus input node (for game-side synthesis: oscillators, procedural sfx). */
    bus(name: BusName): AudioNode;
    /** Play a buffer. Returns a handle; one-shots clean themselves up when they end. */
    play(buf: AudioBuffer, o?: PlayOptions): VoiceHandle;
    /**
     * Named loop (ambience beds, machinery hum). Calling again with the same id and buffer updates gain and
     * position in place; a different buffer crossfades to it.
     */
    loop(id: string, buf: AudioBuffer, o?: Omit<PlayOptions, 'loop'> & {
        crossfade?: number;
    }): LoopHandle;
    stopLoop(id: string, fade?: number): void;
    getLoop(id: string): LoopHandle | null;
    /** Stop everything (optionally only one bus). */
    stopAll(bus?: ChannelBus, fade?: number): void;
    /** Listener pose. Direct `.value` writes: zero automation events per frame. */
    setListener(pos: Vec3Like, fwd: Vec3Like, up?: Vec3Like): void;
    /** Occlusion 0..1: lowpass (22 kHz → ~500 Hz, exponential) plus up to −8 dB. */
    occlude(h: VoiceHandle, amount: number): void;
    dispose(): void;
    private syncRunning;
    private duck;
    private applyFilter;
    private enforceCap;
    private takeChain;
    private releaseChain;
    private finish;
    private makeHandle;
}
