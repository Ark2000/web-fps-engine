/**
 * I18n: DOM-free localisation core.
 *
 * Two styles, freely mixed:
 * - Dictionary mode (Signal): `dict = { en: { 'door.locked': 'Locked' }, zh: { … } }`, `t('door.locked', vars?)`.
 * - Inline mode (Bell, Banquet): `pick('鎖住了', 'Locked')`, positional in `langs` order.
 *
 * `missing()` reports keys absent from some language plus keys looked up at runtime but never defined.
 * `corpus()` returns every distinct character the game can display (dictionary + every `pick` seen + extras),
 * which `wfe subset` feeds to the font subsetter.
 */
export type Dict = Record<string, Record<string, string>>;
export interface I18nOptions {
    /** Supported languages in `pick()` order, e.g. `['zh', 'en']`. First is the default fallback. */
    langs: string[];
    /** Per-language tables: `{ [lang]: { [key]: text } }`. */
    dict?: Dict;
    /** Initial language (overrides detection). */
    lang?: string;
    /** Detect from `navigator.languages` (default true when `lang` is not given). */
    detect?: boolean;
    /** Fallback language for missing keys (default `langs[0]`). */
    fallback?: string;
    /** Map of detected tags to langs, e.g. `{ 'zh-TW': 'zh', 'zh-HK': 'zh' }`. */
    aliases?: Record<string, string>;
    /** Track `pick()` strings for `corpus()` (default true; costs one Set insert per new string). */
    trackCorpus?: boolean;
}
export type Vars = Record<string, string | number>;
export declare class I18n {
    readonly langs: readonly string[];
    readonly fallback: string;
    private dict;
    private _lang;
    private readonly listeners;
    private readonly misses;
    private readonly seen;
    private readonly extra;
    private readonly track;
    constructor(o: I18nOptions);
    /** Best supported language for the environment (`navigator.languages`), or null. */
    static detect(langs: readonly string[], aliases?: Record<string, string>, prefs?: readonly string[]): string | null;
    get lang(): string;
    set lang(v: string);
    /** Index of the current language in `langs` (handy for tables). */
    get index(): number;
    /** Cycle to the next language. */
    next(): string;
    /** Subscribe to language changes. Returns an unsubscribe function. */
    on(cb: (lang: string) => void): () => void;
    /** Merge more dictionary entries (per-chapter loading). */
    extend(dict: Dict): void;
    has(key: string, lang?: string): boolean;
    /** Dictionary lookup with `{name}` interpolation. Falls back to `fallback`, then to the key itself. */
    t(key: string, vars?: Vars): string;
    /** Inline multi-language text, positional in `langs` order. Missing positions fall back to the first. */
    pick(...byLang: string[]): string;
    /** Keys defined in some language but missing in another (`lang:key`), plus runtime misses. Sorted. */
    missing(): string[];
    /** Register text that will be displayed but never passes through `t`/`pick` (story files, canvases). */
    addCorpus(...text: string[]): void;
    /** Every distinct character the game can display, sorted by code point. */
    corpus(): string;
}
