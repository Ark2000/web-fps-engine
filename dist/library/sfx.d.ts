/**
 * WFE analog-mechanical foley — deterministic procedural sound synthesis + a thin playback library.
 *
 * Two layers:
 *  - `generateSfxSamples(preset, sampleRate, variant)` — pure DSP. No Web Audio, no `Math.random`: the same
 *    arguments always produce the same `Float32Array` (mono, peak-normalized into [-1, 1]). Runs in Node tests.
 *  - `SoundLibrary` — lazily turns samples into `AudioBuffer`s and plays them through an `AudioEngine`
 *    (buses, spatial voices, named loops) or a bare `AudioContext`.
 *
 * The WFE acoustic signature: warm, mechanical, physical. UI sounds are relays, detents, toggles and rockers
 * rather than synthetic beeps; footsteps carry a low heel "weight" layer under every surface texture; the
 * world hums at 50 Hz mains (100 Hz magnetostriction) over an architectural room tone.
 */
import type { AudioEngine, ChannelBus, Vec3Like, VoiceHandle } from '../audio/AudioEngine';
export type FootstepSurface = 'concrete' | 'metal' | 'wood' | 'tile' | 'gravel' | 'water';
export type SfxPreset = 'footstep_concrete' | 'footstep_metal' | 'footstep_wood' | 'footstep_tile' | 'footstep_gravel' | 'footstep_water' | 'land_thud' | 'ui_interact' | 'ui_locked' | 'ui_pickup' | 'ui_flashlight' | 'ui_switch' | 'ui_keypad' | 'door_metal_open' | 'door_metal_slam' | 'door_wood_creak' | 'transformer_hum' | 'spark_arc' | 'room_tone' | 'distant_groan' | 'pa_chime' | 'mall_muzak' | 'escalator_hum' | 'hvac_drone' | 'shutter_slam' | 'ride_melody';
export interface SfxInfo {
    /** Nominal duration in seconds (loops: exact loop length). */
    duration: number;
    /** Seamless loop. */
    loop: boolean;
    /** Number of distinct deterministic variants. */
    variants: number;
    /** Default playback bus. */
    bus: ChannelBus;
    /** Default gain. */
    gain: number;
    /** Random pitch spread (± fraction) applied by `SoundLibrary.play`. */
    pitchJitter: number;
}
export declare const SFX_INFO: Readonly<Record<SfxPreset, SfxInfo>>;
export declare const SFX_PRESETS: readonly SfxPreset[];
export declare const FOOTSTEP_SURFACES: readonly FootstepSurface[];
/** Map any acoustic surface tag (material `userData.surface`) onto a footstep preset. */
export declare function footstepPresetFor(surface: string | undefined | null): SfxPreset;
/**
 * Pure deterministic synthesis of one preset variant. Mono, peak-normalized into [-1, 1], finite, non-silent.
 * Loops (`transformer_hum`, `room_tone`, `mall_muzak`, `escalator_hum`, `hvac_drone`, `ride_melody`) are
 * exactly `duration × sampleRate` samples and wrap seamlessly.
 */
export declare function generateSfxSamples(preset: SfxPreset, sampleRate?: number, variant?: number): Float32Array<ArrayBuffer>;
export interface SfxPlayOptions {
    /** Specific variant (default: rotate without immediate repeats). */
    variant?: number;
    gain?: number;
    /** Playback rate multiplier (applied on top of the preset's pitch jitter). */
    rate?: number;
    at?: Vec3Like;
    bus?: ChannelBus;
    reverb?: number;
    lowpass?: number;
    /** Context time to start at. */
    when?: number;
}
/** Anything that can play named SFX (prefabs & interaction feedback accept this). */
export interface SfxSink {
    play(name: SfxPreset, o?: SfxPlayOptions): unknown;
}
export interface SoundLibraryOptions {
    /** Sample rate for synthesis (default: the context's). */
    sampleRate?: number;
    /** Seed for variant rotation / pitch jitter (default 1). */
    seed?: number;
    /** Synthesize every preset immediately instead of lazily. */
    preload?: boolean;
}
interface SimpleVoice {
    stop(fade?: number): void;
}
/**
 * `AudioContext` / `AudioEngine` wrapper over the procedural presets: lazy buffer cache, variant rotation,
 * subtle pitch jitter, surface-aware footsteps and named seamless loops.
 */
export declare class SoundLibrary implements SfxSink {
    readonly ctx: AudioContext;
    readonly engine: AudioEngine | null;
    readonly sampleRate: number;
    private readonly buffers;
    private readonly last;
    private readonly rnd;
    private readonly simpleLoops;
    private out;
    constructor(target: AudioEngine | AudioContext, o?: SoundLibraryOptions);
    /** Synthesize and cache every preset variant (call during a loading screen). */
    preload(presets?: readonly SfxPreset[]): void;
    /** Cached `AudioBuffer` for a preset variant. */
    buffer(preset: SfxPreset, variant?: number): AudioBuffer;
    private pickVariant;
    /** One-shot. Returns the engine voice handle (or a minimal stop handle without an engine). */
    play(preset: SfxPreset, o?: SfxPlayOptions): VoiceHandle | SimpleVoice | null;
    /** Footstep for an acoustic surface tag (`SceneBuilder.querySurface`, `material.userData.surface`). */
    footstep(surface: string | null | undefined, o?: SfxPlayOptions & {
        weight?: number;
    }): VoiceHandle | SimpleVoice | null;
    /** Start (or update) a named seamless loop such as `transformer_hum` or `room_tone`. */
    loop(id: string, preset: SfxPreset, o?: Omit<SfxPlayOptions, 'when'> & {
        fadeIn?: number;
    }): VoiceHandle | SimpleVoice | null;
    stopLoop(id: string, fade?: number): void;
    /** Drop cached buffers (they are rebuilt lazily). */
    clear(): void;
    private playSimple;
}
export {};
