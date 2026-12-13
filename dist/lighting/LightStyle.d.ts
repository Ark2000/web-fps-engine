/**
 * WFE rhythmic light modulation patterns: a compact letter-encoded intensity track sampled at `hz`.
 * `'a'` = 0.0 (dark), `'m'` = 1.0 (normal), `'z'` = 2.0 (overbright) — piecewise linear between.
 */
export declare const LIGHTSTYLE_PRESETS: {
    /** 0 — steady. */
    readonly normal: "m";
    /** 1 — FLICKER (first variety). */
    readonly flicker_a: "mmnmmommommnonmmonqnmmo";
    /** 6 — FLICKER (second variety). */
    readonly flicker_b: "nmonqnmomnmomomno";
    /** 11 — SLOW PULSE NOT FADE TO BLACK. */
    readonly slow_pulse: "abcdefghijklmnopqrrqponmlkjihgfedcba";
    /** 2 — SLOW STRONG PULSE. */
    readonly strong_pulse: "abcdefghijklmnopqrstuvwxyzyxwvutsrqponmlkjihgfedcba";
    /** 5 — GENTLE PULSE. */
    readonly gentle_pulse: "jklmnopqrstuvwxyzyxwvutsrqponmlkj";
    /** 3 — CANDLE (first variety). */
    readonly candle: "mmmmmaaaaammmmmaaaaaabcdefgabcdefg";
    /** 7 — CANDLE (second variety). */
    readonly candle_b: "mmmaaaabcdefgmmmmaaaammmaamm";
    /** 10 — FLUORESCENT FLICKER. */
    readonly fluorescent_bad: "mmamammmmammamamaaamammma";
    /** A tube on its last legs: long stable stretches, stutters, and dead gaps. */
    readonly fluorescent_dying: "mmmmmmmmmmmmmmamaaaaaaaaaabmamaammmmmmmmmmmaaaaaaaaaaaaaaaaammamaaaaaaaabm";
    /** 4 — FAST STROBE. */
    readonly strobe: "mamamamamama";
    /** 9 — SLOW STROBE. */
    readonly slow_strobe: "aaaaaaaazzzzzzzz";
    /** Rotating emergency beacon sweep (best with `smooth: true`). */
    readonly emergency_beacon: "aaaaaaaabdhmrwzzwrmhdbaaaaaaaaaa";
    /** Brown-out, overload spike, dropout, recovery. */
    readonly power_surge: "mmmmmmmmmmmmmmmmnopqrstuvwxyzzzzyxwtqmhcaaaaaaaaabcdefghijklmmmmm";
    readonly off: "a";
};
export type LightStylePreset = keyof typeof LIGHTSTYLE_PRESETS;
export interface LightStyleOptions {
    /** Letters per second (default 10, like Source). */
    hz?: number;
    /** Interpolate between letters instead of stepping (default false). */
    smooth?: boolean;
    /** Output multiplier (default 1). */
    intensity?: number;
    /** Time offset in seconds, to desync identical fixtures. */
    phase?: number;
}
/** Map one lightstyle letter to brightness: a=0, m=1, z=2. */
export declare function lightStyleLetter(c: string | number): number;
/** Parse (and cache) a pattern into brightness values. */
export declare function parseLightStyle(pattern: string): Float32Array;
/** Resolve a preset name or a raw pattern string. */
export declare function resolveLightStyle(p: string): string;
/** Pure sampler: brightness of `pattern` at `time` seconds. */
export declare function sampleLightStyle(pattern: string | Float32Array, time: number, hz?: number, smooth?: boolean): number;
export declare class LightStyle {
    hz: number;
    smooth: boolean;
    intensity: number;
    phase: number;
    private _pattern;
    private _name;
    private values;
    constructor(pattern?: LightStylePreset | string, o?: LightStyleOptions);
    /** Preset name, or the raw pattern for custom styles. */
    get name(): string;
    get pattern(): string;
    /** Switch to a preset name or custom pattern string (validated). */
    set(p: LightStylePreset | string): this;
    /** Brightness at `time` seconds, including `intensity` and `phase`. Zero allocations. */
    sample(time: number): number;
    /** Loop period in seconds. */
    get period(): number;
    static presets(): LightStylePreset[];
}
