/**
 * `wfe subset`: font subsetting.
 *
 * - Default engine: `subset-font` (HarfBuzz hb-subset compiled to WASM, no Python).
 * - Variable-axis instancing (`axes: { wght: 540 }`): Python `fontTools` (varLib.instancer + subset) when it is
 *   installed, since it pins axes most faithfully; otherwise `subset-font`'s `variationAxes`.
 * - Results are cached by SHA-256 of (font bytes, text, options) under `node_modules/.cache/wfe/subset`.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  type Args,
  type FontRule,
  type WfeConfig,
  ensureDir,
  flagStr,
  fmtBytes,
  glob,
  importPeer,
  loadConfig,
  log,
  sha256,
  warn,
} from './util'

export type FontFormat = 'woff2' | 'woff' | 'truetype'

export interface SubsetOptions {
  format?: FontFormat
  axes?: Record<string, number>
  /** Cache directory (default `node_modules/.cache/wfe/subset` under cwd). */
  cacheDir?: string
  /** Force an engine. */
  engine?: 'harfbuzz' | 'fonttools'
}

/** Always-included characters: ASCII printable, common CJK punctuation, typographic quotes. */
export const BASE_CHARSET =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~' +
  ' ·—–…‘’“”　、。《》「」『』！，：；？（）'

let pythonCmd: string | null | undefined

function findPython(): string | null {
  if (pythonCmd !== undefined) return pythonCmd
  for (const c of process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python']) {
    const r = spawnSync(c, ['-c', 'import fontTools; print(fontTools.version)'], { encoding: 'utf8' })
    if (r.status === 0) return (pythonCmd = c)
  }
  return (pythonCmd = null)
}

function hasBrotli(py: string): boolean {
  return spawnSync(py, ['-c', 'import brotli'], { encoding: 'utf8' }).status === 0
}

function uniqueChars(text: string): string {
  const s = new Set<string>()
  for (const ch of text) if (ch !== '\n' && ch !== '\r' && ch !== '\t') s.add(ch)
  return [...s].sort().join('')
}

/** Subset `font` to `text`. Returns the subset bytes (cached). */
export async function subsetFont(font: Uint8Array, text: string, o: SubsetOptions = {}): Promise<Buffer> {
  const format = o.format ?? 'woff2'
  const chars = uniqueChars(BASE_CHARSET + text)
  const cacheDir = o.cacheDir ?? path.resolve('node_modules/.cache/wfe/subset')
  const key = sha256(sha256(font) + '\0' + chars + '\0' + JSON.stringify({ format, axes: o.axes ?? null, engine: o.engine ?? null }))
  const cached = path.join(cacheDir, key + '.' + (format === 'truetype' ? 'ttf' : format))
  if (fs.existsSync(cached)) return fs.readFileSync(cached)

  let out: Buffer
  const wantFontTools = o.engine === 'fonttools' || (o.engine !== 'harfbuzz' && o.axes && Object.keys(o.axes).length > 0)
  const py = wantFontTools ? findPython() : null
  if (wantFontTools && py) out = subsetWithFontTools(py, font, chars, format, o.axes)
  else {
    try {
      out = await subsetWithHarfbuzz(font, chars, format, o.axes)
    } catch (err) {
      const fallback = findPython()
      if (!fallback) throw err
      warn(`subset-font failed (${(err as Error).message}); falling back to fontTools`)
      out = subsetWithFontTools(fallback, font, chars, format, o.axes)
    }
  }
  ensureDir(cached)
  fs.writeFileSync(cached, out)
  return out
}

async function subsetWithHarfbuzz(
  font: Uint8Array,
  chars: string,
  format: FontFormat,
  axes?: Record<string, number>,
): Promise<Buffer> {
  const mod = await importPeer<{ default?: unknown }>('subset-font', 'HarfBuzz font subsetting')
  const fn = (typeof mod.default === 'function' ? mod.default : mod) as (
    b: Buffer,
    t: string,
    o: Record<string, unknown>,
  ) => Promise<Buffer>
  const opts: Record<string, unknown> = { targetFormat: format }
  if (axes && Object.keys(axes).length) opts.variationAxes = axes
  return fn(Buffer.from(font), chars, opts)
}

function subsetWithFontTools(
  py: string,
  font: Uint8Array,
  chars: string,
  format: FontFormat,
  axes?: Record<string, number>,
): Buffer {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wfe-subset-'))
  try {
    let src = path.join(tmp, 'in.ttf')
    fs.writeFileSync(src, font)
    if (axes && Object.keys(axes).length) {
      const inst = path.join(tmp, 'inst.ttf')
      const pins = Object.entries(axes).map(([k, v]) => `${k}=${v}`)
      execFileSync(py, ['-m', 'fontTools.varLib.instancer', src, ...pins, '-o', inst, '-q'], { stdio: 'pipe' })
      src = inst
    }
    const textFile = path.join(tmp, 'text.txt')
    fs.writeFileSync(textFile, chars, 'utf8')
    let flavor: string | null = format === 'truetype' ? null : format
    if (flavor === 'woff2' && !hasBrotli(py)) {
      warn('python "brotli" missing: fontTools emits WOFF instead of WOFF2 (pip install brotli)')
      flavor = 'woff'
    }
    const out = path.join(tmp, 'out.bin')
    const args = [
      '-m',
      'fontTools.subset',
      src,
      `--text-file=${textFile}`,
      `--output-file=${out}`,
      '--layout-features=*',
      '--no-hinting',
      '--desubroutinize',
      '--name-IDs=*',
    ]
    if (flavor) args.push(`--flavor=${flavor}`)
    execFileSync(py, args, { stdio: 'pipe' })
    return fs.readFileSync(out)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

/** Text the game can display: corpus globs + `subsetExtra` + per-font extras. */
export function collectCorpus(cfg: WfeConfig, font?: FontRule): string {
  const root = cfg.root ?? process.cwd()
  const files = glob(cfg.subsetCorpus ?? [], root)
  let text = cfg.subsetExtra ?? ''
  for (const f of files) {
    try {
      text += fs.readFileSync(f, 'utf8')
    } catch {
      /* binary or unreadable */
    }
  }
  if (font?.extra) text += font.extra
  return uniqueChars(text)
}

/** Subset one configured font. Returns bytes and the format used. */
export async function subsetConfigFont(cfg: WfeConfig, f: FontRule, corpus?: string): Promise<{ bytes: Buffer; mime: string }> {
  const root = cfg.root ?? process.cwd()
  const src = path.isAbsolute(f.src) ? f.src : path.join(root, f.src)
  const raw = fs.readFileSync(src)
  if (f.subset === false && !f.axes) {
    const ext = path.extname(src).toLowerCase()
    return { bytes: raw, mime: ext === '.woff2' ? 'font/woff2' : ext === '.woff' ? 'font/woff' : ext === '.otf' ? 'font/otf' : 'font/ttf' }
  }
  const text = corpus ?? collectCorpus(cfg, f)
  const bytes = await subsetFont(raw, f.subset === false ? BASE_CHARSET + text : text + (f.extra ?? ''), {
    format: 'woff2',
    axes: f.axes,
    cacheDir: path.join(root, 'node_modules/.cache/wfe/subset'),
  })
  // fontTools without brotli yields WOFF; sniff the signature.
  const sig = bytes.subarray(0, 4).toString('latin1')
  return { bytes, mime: sig === 'wOF2' ? 'font/woff2' : sig === 'wOFF' ? 'font/woff' : 'font/ttf' }
}

/**
 * CLI: `wfe subset` (all config fonts → report) or
 * `wfe subset --in font.ttf --out font.woff2 [--text "…"] [--text-file f] [--axes wght=540,wdth=100] [--format woff2]`.
 */
export async function runSubset(a: Args): Promise<void> {
  const input = flagStr(a, 'in')
  if (input) {
    const out = flagStr(a, 'out') ?? input.replace(/\.[^.]+$/, '') + '.subset.woff2'
    let text = flagStr(a, 'text') ?? ''
    const tf = flagStr(a, 'text-file')
    if (tf) text += fs.readFileSync(tf, 'utf8')
    const axesStr = flagStr(a, 'axes')
    const axes = axesStr
      ? Object.fromEntries(
          axesStr.split(',').map((kv) => {
            const [k, v] = kv.split('=')
            return [k.trim(), Number(v)]
          }),
        )
      : undefined
    const format = (flagStr(a, 'format') ?? 'woff2') as FontFormat
    const raw = fs.readFileSync(input)
    const t0 = Date.now()
    const bytes = await subsetFont(raw, text, { format, axes })
    ensureDir(out)
    fs.writeFileSync(out, bytes)
    log(`${path.basename(input)} ${fmtBytes(raw.length)} → ${out} ${fmtBytes(bytes.length)} (${Date.now() - t0} ms)`)
    return
  }
  const cfg = await loadConfig(flagStr(a, 'config'))
  if (!cfg.fonts?.length) {
    log('no fonts configured')
    return
  }
  const corpus = collectCorpus(cfg)
  log(`corpus: ${[...corpus].length} distinct characters`)
  const outDir = flagStr(a, 'out-dir')
  for (const f of cfg.fonts) {
    const t0 = Date.now()
    const { bytes, mime } = await subsetConfigFont(cfg, f, corpus)
    const srcSize = fs.statSync(path.resolve(cfg.root ?? '.', f.src)).size
    log(`  ${f.family.padEnd(16)} ${fmtBytes(srcSize).padStart(10)} → ${fmtBytes(bytes.length).padStart(10)}  ${mime}  ${Date.now() - t0} ms`)
    if (outDir) {
      const ext = mime === 'font/woff2' ? 'woff2' : mime === 'font/woff' ? 'woff' : 'ttf'
      const file = path.join(outDir, `${f.family.replace(/[^\w-]+/g, '_')}.${ext}`)
      ensureDir(file)
      fs.writeFileSync(file, bytes)
    }
  }
}
