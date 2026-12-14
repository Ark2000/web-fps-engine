/** Shared CLI helpers: config loading, optional peers, globbing, hashing, formatting. */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

// ---------------------------------------------------------------------------
// Config

export interface AssetRule {
  /** Directory scanned (relative to the config). */
  dir: string
  /** Filename filter. */
  match?: RegExp
  /** Explicit filenames (relative to `dir`). */
  files?: string[]
  /** Only files whose basename starts with this prefix. */
  prefix?: string
  /** Prepended to generated ids. */
  idPrefix?: string
  /** Custom id from the path relative to `dir`. Default: that path without extension, `/`-separated. */
  id?: (rel: string) => string
  /** 0 = before the bundle (title art); 1..n after it, in order. Default 1. */
  prio?: number
  /** MIME override. */
  mime?: string
  /** Recurse into subdirectories (default false). */
  recursive?: boolean
}

export interface FontRule {
  family: string
  /** TTF / OTF / WOFF2 path. */
  src: string
  /** Subset against the corpus (default true). */
  subset?: boolean
  /** Variable font instancing, e.g. `{ wght: 540 }`. */
  axes?: Record<string, number>
  /** Emitted as an inline `@font-face` (available for the title screen) rather than a lazy asset. */
  critical?: boolean
  /** `@font-face` descriptors (critical fonts). */
  weight?: string
  style?: string
  display?: string
  /** Asset id for non-critical fonts (default `font-<family>`). */
  id?: string
  /** Extra characters for this font only. */
  extra?: string
}

export interface PackSurface {
  /** Source image (file) or a Poly Haven texture id (`haven`). */
  src?: string
  haven?: string
  /** Poly Haven map kind (default 'diff'). */
  map?: string
  /** Poly Haven resolution (default '1k'). */
  res?: string
  out: string
  size?: number
  quality?: number
  credit?: string
}

export interface PackProp {
  /** GLB/GLTF source or a Poly Haven model id (`haven`). */
  src?: string
  haven?: string
  res?: string
  out: string
  /** Simplify ratio 0..1 (meshoptimizer), omit to keep topology. */
  simplify?: number
  simplifyError?: number
  /** Max texture size. */
  textureSize?: number
  quality?: number
  credit?: string
}

export interface PackConfig {
  props?: PackProp[]
  surfaces?: PackSurface[]
  art?: PackSurface[]
  /** Where raw downloads are cached (default `work/haven`). */
  cache?: string
  /** Credits file written after packing. */
  credits?: string
  /** KTX2 experiment (requires toktx on PATH): 'etc1s' | 'uastc'. */
  ktx2?: 'etc1s' | 'uastc' | false
}

export interface WfeConfig {
  id: string
  entry: string
  html: string
  css?: string[]
  out: string
  testOut?: string
  target?: string[]
  bakeEntry?: string
  assets?: AssetRule[]
  fonts?: FontRule[]
  subsetCorpus?: string[]
  subsetExtra?: string
  licenses?: string[]
  csp?: boolean | string
  budgets?: { html?: number; js?: number; assetsPrio0?: number; bake?: number }
  verify?: { noTestHooks?: RegExp | false; noExternalUrls?: boolean; allowUrls?: (string | RegExp)[]; roundTrip?: boolean }
  /** Extra esbuild `define`s. */
  define?: Record<string, string>
  /** Extra esbuild options merged into the main bundle. */
  esbuild?: Record<string, unknown>
  pack?: PackConfig
  /** Base directory (set by the loader: the config's folder). */
  root?: string
}

export async function loadConfig(file?: string): Promise<WfeConfig> {
  const candidates = file ? [file] : ['wfe.config.mjs', 'wfe.config.js']
  for (const c of candidates) {
    const abs = path.resolve(c)
    if (!fs.existsSync(abs)) continue
    const mod = (await import(pathToFileURL(abs).href)) as { default?: WfeConfig }
    const cfg = mod.default
    if (!cfg || typeof cfg !== 'object') throw new Error(`${c}: expected "export default { … }"`)
    cfg.root = path.dirname(abs)
    for (const k of ['id', 'entry', 'html', 'out'] as const) {
      if (!cfg[k]) throw new Error(`${c}: missing required field "${k}"`)
    }
    return cfg
  }
  throw new Error(`no ${file ?? 'wfe.config.mjs'} found in ${process.cwd()}`)
}

// ---------------------------------------------------------------------------
// Optional peers, resolved from the game's project first, then from the engine.

export async function importPeer<T = any>(name: string, hint?: string): Promise<T> {
  const bases = [path.join(process.cwd(), 'package.json'), import.meta.url]
  for (const b of bases) {
    try {
      const req = createRequire(b)
      const resolved = req.resolve(name)
      return (await import(pathToFileURL(resolved).href)) as T
    } catch {
      /* try the next base */
    }
  }
  try {
    const spec: string = name
    return (await import(spec)) as T
  } catch {
    throw new Error(`optional dependency "${name}" is not installed${hint ? ` (${hint})` : ''}: npm i -D ${name}`)
  }
}

export async function hasPeer(name: string): Promise<boolean> {
  try {
    await importPeer(name)
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Args

export interface Args {
  _: string[]
  flags: Record<string, string | boolean>
}

export function parseArgs(argv: string[]): Args {
  const out: Args = { _: [], flags: {} }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') {
      out._.push(...argv.slice(i + 1))
      break
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq > 0) out.flags[a.slice(2, eq)] = a.slice(eq + 1)
      else {
        const k = a.slice(2)
        const nx = argv[i + 1]
        if (nx !== undefined && !nx.startsWith('-')) {
          out.flags[k] = nx
          i++
        } else out.flags[k] = true
      }
    } else if (a.startsWith('-') && a.length > 1) {
      out.flags[a.slice(1)] = true
    } else out._.push(a)
  }
  return out
}

export function flagStr(a: Args, k: string, def?: string): string | undefined {
  const v = a.flags[k]
  return typeof v === 'string' ? v : def
}

export function flagNum(a: Args, k: string, def: number): number {
  const v = a.flags[k]
  const n = typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : def
}

export function flagBool(a: Args, k: string): boolean {
  const v = a.flags[k]
  return v === true || v === 'true' || v === '1'
}

// ---------------------------------------------------------------------------
// Files

/** Minimal glob → RegExp: `**`, `*`, `?`, `{a,b}`. Paths are `/`-separated. */
export function globToRegExp(glob: string): RegExp {
  let re = ''
  let inBrace = 0
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const slash = glob[i + 2] === '/'
        re += slash ? '(?:.*/)?' : '.*'
        i += slash ? 2 : 1
      } else re += '[^/]*'
    } else if (c === '?') re += '[^/]'
    else if (c === '{') {
      inBrace++
      re += '(?:'
    } else if (c === '}' && inBrace) {
      inBrace--
      re += ')'
    } else if (c === ',' && inBrace) re += '|'
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&')
  }
  return new RegExp('^' + re + '$')
}

/** Expand globs relative to `root`. Returns absolute paths, sorted, deduplicated. */
export function glob(patterns: string[], root: string): string[] {
  const out = new Set<string>()
  for (const p of patterns) {
    const norm = p.replace(/\\/g, '/')
    const absPattern = path.isAbsolute(norm)
    const first = norm.search(/[*?{]/)
    if (first < 0) {
      const f = absPattern ? norm : path.join(root, norm)
      if (fs.existsSync(f) && fs.statSync(f).isFile()) out.add(path.resolve(f))
      continue
    }
    const baseRel = norm.slice(0, norm.lastIndexOf('/', first) + 1)
    const base = absPattern ? baseRel : path.join(root, baseRel)
    const re = globToRegExp(norm.slice(baseRel.length))
    for (const f of walk(base)) {
      const rel = path.relative(base, f).replace(/\\/g, '/')
      if (re.test(rel)) out.add(path.resolve(f))
    }
  }
  return [...out].sort()
}

export function walk(dir: string, recursive = true): string[] {
  const out: string[] = []
  if (!fs.existsSync(dir)) return out
  const stack = [dir]
  while (stack.length) {
    const d = stack.pop() as string
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) {
        if (recursive) stack.push(p)
      } else if (e.isFile()) out.push(p)
    }
  }
  return out.sort()
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

export function ensureDir(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
}

export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.wasm': 'application/wasm',
}

export function mimeOf(file: string): string {
  return (MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream').split(';')[0]
}

export function log(msg: string): void {
  process.stdout.write(msg + '\n')
}

export function warn(msg: string): void {
  process.stderr.write(`\x1b[33mwarn\x1b[0m ${msg}\n`)
}

export function fail(msg: string): never {
  throw new CliError(msg)
}

export class CliError extends Error {
  constructor(msg: string) {
    super(msg)
    this.name = 'CliError'
  }
}
