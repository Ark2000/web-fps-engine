/**
 * VoiceQueue: serialized dialogue / broadcast lines with captions, ducking, interrupt and replay.
 *
 * Audio-agnostic and DOM-free: the owner supplies `play(buffer, line)` (AudioEngine routes it to the
 * `voice` bus). Lines without audio are caption-only and last `duration` seconds (or a reading-time estimate).
 */
export interface VoiceLine {
    /** Optional identity (dedupe with `unique`, history lookups). */
    id?: string;
    /** Audio, or a lazy loader (e.g. `() => assets.audio('vo-01', ctx)`). */
    buffer?: AudioBuffer | (() => Promise<AudioBuffer>) | null;
    /** Caption text (already localized, or a function evaluated when the line starts). */
    caption?: string | (() => string);
    /** Speaker label passed through to the caption callback. */
    speaker?: string;
    /** Caption-only duration, or minimum duration with audio (seconds). */
    duration?: number;
    /** Silence after the line, seconds (default `gap` option). */
    gap?: number;
    /** Higher priority lines jump ahead of lower ones in the queue (default 0). */
    priority?: number;
    /** Skip if a line with the same id is playing or queued. */
    unique?: boolean;
    /** Do not record in history. */
    noHistory?: boolean;
    /** Arbitrary game data. */
    data?: unknown;
}
export interface VoicePlayback {
    stop(): void;
    /** Resolves when playback ends naturally or is stopped. */
    ended: Promise<void>;
}
export type CaptionCallback = (text: string | null, line: VoiceLine | null) => void;
export interface VoiceQueueOptions {
    play?: (buf: AudioBuffer, line: VoiceLine) => VoicePlayback;
    onCaption?: CaptionCallback;
    /** Called with `true` when speech starts after silence, `false` when the queue drains. */
    onDuck?: (active: boolean) => void;
    onLineStart?: (line: VoiceLine) => void;
    onLineEnd?: (line: VoiceLine, interrupted: boolean) => void;
    /** Default inter-line gap in seconds (default 0.25). */
    gap?: number;
    /** History length (default 50). */
    historySize?: number;
    /** Caption-only reading speed, characters per second (default 14; CJK counts double). */
    cps?: number;
}
export declare class VoiceQueue {
    play: ((buf: AudioBuffer, line: VoiceLine) => VoicePlayback) | null;
    onCaption: CaptionCallback | null;
    onDuck: ((active: boolean) => void) | null;
    onLineStart: ((line: VoiceLine) => void) | null;
    onLineEnd: ((line: VoiceLine, interrupted: boolean) => void) | null;
    gap: number;
    private readonly historySize;
    private readonly cps;
    private readonly queue;
    private readonly hist;
    private current;
    private playback;
    private cancelWait;
    private running;
    private ducked;
    private seq;
    private epoch;
    constructor(o?: VoiceQueueOptions);
    /** Whether a line is playing. */
    get speaking(): boolean;
    /** Currently playing line. */
    get now(): VoiceLine | null;
    /** Lines waiting. */
    get pending(): number;
    /** Lines played so far (oldest first). */
    get history(): readonly VoiceLine[];
    /** Enqueue a line. Resolves when it finishes, is interrupted, or is dropped. */
    say(line: VoiceLine): Promise<void>;
    /** Stop the current line, drop the queue, and optionally start `line` right away. */
    interrupt(line?: VoiceLine): Promise<void>;
    /** Drop queued lines (the current line keeps playing). */
    clear(): void;
    /** Stop the current line and drop the queue. */
    stop(): void;
    /** Replay a past line (default: the most recent). `back = 1` is the one before it. */
    replay(back?: number): Promise<void>;
    private isQueuedOrPlaying;
    private setDuck;
    private captionText;
    private readingTime;
    private pump;
    private run;
    /** Cancellable sleep (stop() cuts it short). */
    private sleep;
}
