/**
 * `wfe pack [--force] [--only props|surfaces|art] [--config f]`
 *
 * Config-driven asset packer (the `pack` block of wfe.config.mjs):
 * - `props`: GLB/GLTF (local or Poly Haven model id) → dedup, prune, weld, optional meshopt simplify,
 *   WebP textures via sharp, meshopt compression → GLB.
 * - `surfaces` / `art`: images (local or Poly Haven texture map) → resized WebP (or KTX2 via `toktx`).
 * - Writes a credits file listing sources and licenses.
 *
 * Heavy tools are optional peers loaded lazily: sharp, @gltf-transform/{core,functions,extensions}, meshoptimizer.
 * Outputs newer than their sources are skipped unless `--force`.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  type Args,
  type PackConfig,
  type PackProp,
  type PackSurface,
  ensureDir,
  flagBool,
  flagStr,
  fmtBytes,
  importPeer,
  loadConfig,
  log,
  warn,
} from './util'

const HAVEN_API = 'https://api.polyhaven.com'
const UA = 'wfe-pack/0.1'

interface Credit {
  out: string
  source: string
  license: string
}

export async function runPack(a: Args): Promise<void> {
  const cfg = await loadConfig(flagStr(a, 'config'))
  const pack = cfg.pack
  if (!pack) {
    log('no "pack" block in config')
    return
  }
  const root = cfg.root ?? process.cwd()
  const force = flagBool(a, 'force')
  const only = flagStr(a, 'only')
  const credits: Credit[] = []
  const ctx: PackCtx = { root, force, cache: path.resolve(root, pack.cache ?? 'work/haven'), credits, ktx2: pack.ktx2 || false }

  if (!only || only === 'surfaces') for (const s of pack.surfaces ?? []) await packImage(ctx, s, 1024)
  if (!only || only === 'art') for (const s of pack.art ?? []) await packImage(ctx, s, 2048)
  if (!only || only === 'props') for (const p of pack.props ?? []) await packProp(ctx, p)
  writeCredits(ctx, pack)
}

interface PackCtx {
  root: string
  force: boolean
  cache: string
  credits: Credit[]
  ktx2: PackConfig['ktx2']
}

function abs(ctx: PackCtx, p: string): string {
  return path.isAbsolute(p) ? p : path.join(ctx.root, p)
}

function upToDate(ctx: PackCtx, src: string, out: string): boolean {
  if (ctx.force || !fs.existsSync(out) || !fs.existsSync(src)) return false
  return fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs
}

// ---------------------------------------------------------------------------
// Poly Haven

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { 'user-agent': UA } })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.json()
}

async function download(url: string, file: string): Promise<void> {
  if (fs.existsSync(file)) return
  const res = await fetch(url, { headers: { 'user-agent': UA } })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  ensureDir(file)
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
}

/** Download a Poly Haven texture map; returns the local file. */
async function havenTexture(ctx: PackCtx, id: string, map = 'Diffuse', res = '1k'): Promise<string> {
  const dir = path.join(ctx.cache, id)
  const existing = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.startsWith(`${map}_${res}.`)) : undefined
  if (existing) return path.join(dir, existing)
  const files = await getJson(`${HAVEN_API}/files/${encodeURIComponent(id)}`)
  const entry = files[map]?.[res]
  if (!entry) throw new Error(`Poly Haven ${id}: no map "${map}" at ${res} (have: ${Object.keys(files).join(', ')})`)
  const fmt = entry.png ? 'png' : entry.jpg ? 'jpg' : Object.keys(entry)[0]
  const file = path.join(dir, `${map}_${res}.${fmt}`)
  await download(entry[fmt].url, file)
  return file
}

/** Download a Poly Haven model (glTF + includes); returns the .gltf path. */
async function havenModel(ctx: PackCtx, id: string, res = '1k'): Promise<string> {
  const dir = path.join(ctx.cache, id, res)
  const gltfFile = path.join(dir, `${id}.gltf`)
  if (fs.existsSync(gltfFile)) return gltfFile
  const files = await getJson(`${HAVEN_API}/files/${encodeURIComponent(id)}`)
  const entry = files.gltf?.[res]?.gltf
  if (!entry) throw new Error(`Poly Haven ${id}: no glTF at ${res}`)
  for (const [rel, inc] of Object.entries<{ url: string }>(entry.include ?? {})) await download(inc.url, path.join(dir, rel))
  await download(entry.url, gltfFile)
  return gltfFile
}

// ---------------------------------------------------------------------------

async function packImage(ctx: PackCtx, s: PackSurface, defSize: number): Promise<void> {
  const out = abs(ctx, s.out)
  let src: string
  let source: string
  let license: string
  if (s.haven) {
    src = await havenTexture(ctx, s.haven, s.map, s.res)
    source = `Poly Haven "${s.haven}" (${s.map ?? 'Diffuse'} ${s.res ?? '1k'}) polyhaven.com/a/${s.haven}`
    license = 'CC0'
  } else if (s.src) {
    src = abs(ctx, s.src)
    source = path.relative(ctx.root, src).replace(/\\/g, '/')
    license = s.credit ?? 'see source'
  } else throw new Error(`pack entry ${s.out}: needs "src" or "haven"`)
  ctx.credits.push({ out: s.out, source: s.credit && s.haven ? `${source} — ${s.credit}` : source, license })
  if (upToDate(ctx, src, out)) return
  const sharpMod = await importPeer<any>('sharp', 'image packing')
  const sharp = sharpMod.default ?? sharpMod
  const size = s.size ?? defSize
  const before = fs.statSync(src).size
  ensureDir(out)
  if (ctx.ktx2 && out.endsWith('.ktx2')) {
    const tmp = path.join(os.tmpdir(), `wfe-${process.pid}-${path.basename(out)}.png`)
    await sharp(src).resize(size, size, { fit: 'inside', withoutEnlargement: true }).png().toFile(tmp)
    try {
      execFileSync('toktx', ['--t2', '--encode', ctx.ktx2, '--genmipmap', out, tmp], { stdio: 'pipe' })
    } finally {
      fs.rmSync(tmp, { force: true })
    }
  } else {
    await sharp(src)
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: s.quality ?? 82, effort: 6 })
      .toFile(out)
  }
  log(`  image ${s.out.padEnd(36)} ${fmtBytes(before).padStart(10)} → ${fmtBytes(fs.statSync(out).size)}`)
}

async function packProp(ctx: PackCtx, p: PackProp): Promise<void> {
  const out = abs(ctx, p.out)
  let src: string
  if (p.haven) {
    src = await havenModel(ctx, p.haven, p.res)
    ctx.credits.push({ out: p.out, source: `Poly Haven "${p.haven}" polyhaven.com/a/${p.haven}`, license: 'CC0' })
  } else if (p.src) {
    src = abs(ctx, p.src)
    ctx.credits.push({ out: p.out, source: path.relative(ctx.root, src).replace(/\\/g, '/'), license: p.credit ?? 'see source' })
  } else throw new Error(`pack prop ${p.out}: needs "src" or "haven"`)
  if (upToDate(ctx, src, out)) return

  const [core, fns, exts, mo, sharpMod] = await Promise.all([
    importPeer<any>('@gltf-transform/core', 'GLB packing'),
    importPeer<any>('@gltf-transform/functions', 'GLB packing'),
    importPeer<any>('@gltf-transform/extensions', 'GLB packing'),
    importPeer<any>('meshoptimizer', 'meshopt compression'),
    importPeer<any>('sharp', 'texture compression').catch(() => null),
  ])
  await Promise.all([mo.MeshoptEncoder.ready, mo.MeshoptDecoder.ready, mo.MeshoptSimplifier?.ready])
  const io = new core.NodeIO()
    .registerExtensions(exts.ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': mo.MeshoptDecoder, 'meshopt.encoder': mo.MeshoptEncoder })
  const doc = await io.read(src)
  const steps: unknown[] = [fns.dedup(), fns.prune(), fns.weld()]
  if (p.simplify !== undefined && p.simplify < 1) {
    steps.push(fns.simplify({ simplifier: mo.MeshoptSimplifier, ratio: p.simplify, error: p.simplifyError ?? 0.001 }))
  }
  if (sharpMod) {
    const size = p.textureSize ?? 1024
    steps.push(
      fns.textureCompress({ encoder: sharpMod.default ?? sharpMod, targetFormat: 'webp', resize: [size, size], quality: p.quality ?? 82 }),
    )
  } else warn(`sharp not installed: ${p.out} keeps its original textures`)
  steps.push(fns.meshopt({ encoder: mo.MeshoptEncoder, level: 'medium' }))
  await doc.transform(...steps)
  ensureDir(out)
  await io.write(out, doc)
  log(`  glb   ${p.out.padEnd(36)} ${fmtBytes(dirSize(src)).padStart(10)} → ${fmtBytes(fs.statSync(out).size)}`)
}

function dirSize(file: string): number {
  if (file.endsWith('.gltf')) {
    const dir = path.dirname(file)
    let n = 0
    for (const f of fs.readdirSync(dir, { recursive: true }) as string[]) {
      const p = path.join(dir, f)
      if (fs.statSync(p).isFile()) n += fs.statSync(p).size
    }
    return n
  }
  return fs.statSync(file).size
}

function writeCredits(ctx: PackCtx, pack: PackConfig): void {
  if (!pack.credits || !ctx.credits.length) return
  const file = abs(ctx, pack.credits)
  const lines = ['# Asset credits', '', '| Output | Source | License |', '|---|---|---|']
  for (const c of [...ctx.credits].sort((x, y) => (x.out < y.out ? -1 : 1))) lines.push(`| ${c.out} | ${c.source} | ${c.license} |`)
  ensureDir(file)
  fs.writeFileSync(file, lines.join('\n') + '\n')
  log(`  credits → ${pack.credits} (${ctx.credits.length} entries)`)
}
