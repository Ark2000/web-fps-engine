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

export type Dict = Record<string, Record<string, string>>

export interface I18nOptions {
  /** Supported languages in `pick()` order, e.g. `['zh', 'en']`. First is the default fallback. */
  langs: string[]
  /** Per-language tables: `{ [lang]: { [key]: text } }`. */
  dict?: Dict
  /** Initial language (overrides detection). */
  lang?: string
  /** Detect from `navigator.languages` (default true when `lang` is not given). */
  detect?: boolean
  /** Fallback language for missing keys (default `langs[0]`). */
  fallback?: string
  /** Map of detected tags to langs, e.g. `{ 'zh-TW': 'zh', 'zh-HK': 'zh' }`. */
  aliases?: Record<string, string>
  /** Track `pick()` strings for `corpus()` (default true; costs one Set insert per new string). */
  trackCorpus?: boolean
}

export type Vars = Record<string, string | number>

export class I18n {
  readonly langs: readonly string[]
  readonly fallback: string
  private dict: Dict
  private _lang: string
  private readonly listeners: ((lang: string) => void)[] = []
  private readonly misses = new Set<string>()
  private readonly seen = new Set<string>()
  private readonly extra: string[] = []
  private readonly track: boolean

  constructor(o: I18nOptions) {
    if (!o.langs.length) throw new Error('wfe: I18n needs at least one language')
    this.langs = o.langs.slice()
    this.fallback = o.fallback && o.langs.includes(o.fallback) ? o.fallback : o.langs[0]
    this.dict = o.dict ?? {}
    this.track = o.trackCorpus !== false
    let lang = o.lang && this.langs.includes(o.lang) ? o.lang : null
    if (!lang && o.detect !== false) lang = I18n.detect(this.langs, o.aliases)
    this._lang = lang ?? this.fallback
  }

  /** Best supported language for the environment (`navigator.languages`), or null. */
  static detect(langs: readonly string[], aliases: Record<string, string> = {}, prefs?: readonly string[]): string | null {
    const nav = (globalThis as { navigator?: { languages?: readonly string[]; language?: string } }).navigator
    const list = prefs ?? (nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : [])
    const lower = langs.map((l) => l.toLowerCase())
    for (const raw of list) {
      const tag = raw.toLowerCase()
      const alias = aliases[raw] ?? aliases[tag]
      if (alias && langs.includes(alias)) return alias
      let i = lower.indexOf(tag)
      if (i >= 0) return langs[i]
      const primary = tag.split('-')[0]
      i = lower.indexOf(primary)
      if (i >= 0) return langs[i]
      i = lower.findIndex((l) => l.split('-')[0] === primary)
      if (i >= 0) return langs[i]
    }
    return null
  }

  get lang(): string {
    return this._lang
  }

  set lang(v: string) {
    if (!this.langs.includes(v) || v === this._lang) return
    this._lang = v
    for (const cb of this.listeners.slice()) cb(v)
  }

  /** Index of the current language in `langs` (handy for tables). */
  get index(): number {
    return this.langs.indexOf(this._lang)
  }

  /** Cycle to the next language. */
  next(): string {
    this.lang = this.langs[(this.index + 1) % this.langs.length]
    return this._lang
  }

  /** Subscribe to language changes. Returns an unsubscribe function. */
  on(cb: (lang: string) => void): () => void {
    this.listeners.push(cb)
    return () => {
      const i = this.listeners.indexOf(cb)
      if (i >= 0) this.listeners.splice(i, 1)
    }
  }

  /** Merge more dictionary entries (per-chapter loading). */
  extend(dict: Dict): void {
    for (const lang of Object.keys(dict)) this.dict[lang] = { ...(this.dict[lang] ?? {}), ...dict[lang] }
  }

  has(key: string, lang = this._lang): boolean {
    return this.dict[lang]?.[key] !== undefined
  }

  /** Dictionary lookup with `{name}` interpolation. Falls back to `fallback`, then to the key itself. */
  t(key: string, vars?: Vars): string {
    let s = this.dict[this._lang]?.[key]
    if (s === undefined) {
      this.misses.add(`${this._lang}:${key}`)
      s = this.dict[this.fallback]?.[key]
      if (s === undefined) return key
    }
    return vars ? interpolate(s, vars) : s
  }

  /** Inline multi-language text, positional in `langs` order. Missing positions fall back to the first. */
  pick(...byLang: string[]): string {
    if (this.track) for (const s of byLang) if (s && !this.seen.has(s)) this.seen.add(s)
    const i = this.langs.indexOf(this._lang)
    const s = byLang[i]
    return s !== undefined && s !== '' ? s : (byLang[this.langs.indexOf(this.fallback)] ?? byLang[0] ?? '')
  }

  /** Keys defined in some language but missing in another (`lang:key`), plus runtime misses. Sorted. */
  missing(): string[] {
    const out = new Set<string>(this.misses)
    const all = new Set<string>()
    for (const l of this.langs) for (const k of Object.keys(this.dict[l] ?? {})) all.add(k)
    for (const l of this.langs) {
      const table = this.dict[l] ?? {}
      for (const k of all) if (table[k] === undefined) out.add(`${l}:${k}`)
    }
    return [...out].sort()
  }

  /** Register text that will be displayed but never passes through `t`/`pick` (story files, canvases). */
  addCorpus(...text: string[]): void {
    for (const t of text) if (t) this.extra.push(t)
  }

  /** Every distinct character the game can display, sorted by code point. */
  corpus(): string {
    const chars = new Set<string>()
    const add = (s: string): void => {
      for (const ch of s) chars.add(ch)
    }
    for (const l of Object.keys(this.dict)) for (const v of Object.values(this.dict[l])) add(v)
    for (const s of this.seen) add(s)
    for (const s of this.extra) add(s)
    return [...chars].sort((a, b) => (a.codePointAt(0) as number) - (b.codePointAt(0) as number)).join('')
  }
}

function interpolate(s: string, vars: Vars): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] !== undefined ? String(vars[k]) : m))
}
