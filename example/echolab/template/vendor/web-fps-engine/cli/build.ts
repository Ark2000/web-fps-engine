/**
 * `wfe build [--test] [--fast] [--config f] [--out f] [--report f.json]`
 *
 * Produces the single offline HTML file:
 *
 *   <head> [CSP meta] <style> game css + critical @font-face </style> </head>
 *   <body> game DOM
 *     <script type="application/wfe-manifest">{…}</script>
 *     <script type="application/wfe-asset" id="a:…">  prio 0 (title art)  </script>
 *     <script type="application/wfe-bake" id="wfe-bake"> bake worker source </script>   (optional)
 *     <script> bundle </script>
 *     <script type="application/wfe-asset" id="a:…">  prio 1..n          </script>
 *     <!-- licenses -->
 *   </body>
 *
 * Then: budgets, verification (no test hooks, no external resource URLs, Base64 round-trip of the final
 * document against the sources) and a size / SHA-256 summary. Output is deterministic (no timestamps).
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { BAKE_SCRIPT_ID, BAKE_SCRIPT_TYPE, BAKE_WORKER_RUNTIME } from '../src/assets/bakeProtocol'
import { collectCorpus, subsetConfigFont } from './subset'
import {
  type Args,
  type AssetRule,
  type WfeConfig,
  CliError,
  ensureDir,
  flagBool,
  flagStr,
  fmtBytes,
  loadConfig,
  log,
  mimeOf,
  sha256,
  walk,
  warn,
} from './util'

const DEFAULT_TARGET = ['chrome113', 'safari17', 'firefox121']

/** Redirect `'three'` -> `'three/webgpu'` and pin all `three/*` imports to the game root so symlinked engines share one Three.js instance. */
function threeWebGpuPlugin(root: string): import('esbuild').Plugin {
  return {
    name: 'wfe-three-webgpu',
    setup(build) {
      build.onResolve({ filter: /^three$/ }, (args) =>
        build.resolve('three/webgpu', { resolveDir: root, kind: args.kind }),
      )
      build.onResolve({ filter: /^three\/.+$/ }, (args) => {
        if (args.pluginData?.pinned) return null
        return build.resolve(args.path, { resolveDir: root, kind: args.kind, pluginData: { pinned: true } })
      })
    },
  }
}

interface AssetItem {
  id: string
  file: string
  mime: string
  prio: number
  bytes: Buffer
  sha: string
  b64: string
  /** Bytes are the source file verbatim (round-trip compares against the file on disk). */
  fromFile: boolean
}

export interface BuildReport {
  id: string
  out: string
  test: boolean
  build: string
  sha256: string
  sizes: { html: number; js: number; bake: number; css: number; assets: number; assetsPrio0: number; licenses: number }
  assets: { id: string; mime: string; prio: number; bytes: number; sha: string }[]
  fonts: { family: string; bytes: number; critical: boolean }[]
  warnings: string[]
  errors: string[]
}

export async function runBuild(a: Args): Promise<BuildReport> {
  const test = flagBool(a, 'test')
  const fast = flagBool(a, 'fast')
  const cfg = await loadConfig(flagStr(a, 'config'))
  const report = await build(cfg, { test, fast, out: flagStr(a, 'out') })
  const rep = flagStr(a, 'report')
  if (rep) {
    ensureDir(path.resolve(rep))
    fs.writeFileSync(rep, JSON.stringify(report, null, 2))
  }
  if (report.errors.length) throw new CliError(`build failed:\n  - ${report.errors.join('\n  - ')}`)
  return report
}

export async function build(cfg: WfeConfig, o: { test: boolean; fast: boolean; out?: string }): Promise<BuildReport> {
  const t0 = Date.now()
  const root = cfg.root ?? process.cwd()
  const r = (p: string): string => (path.isAbsolute(p) ? p : path.join(root, p))
  const warnings: string[] = []
  const errors: string[] = []
  const w = (m: string): void => {
    warnings.push(m)
    warn(m)
  }
  const esbuild = await import('esbuild')
  const target = cfg.target ?? DEFAULT_TARGET
  const minify = !o.test && !o.fast
  const define: Record<string, string> = {
    __TEST__: String(o.test),
    'process.env.NODE_ENV': JSON.stringify(o.test ? 'development' : 'production'),
    ...(cfg.define ?? {}),
  }

  // 1. Main bundle -----------------------------------------------------------
  const main = await esbuild.build({
    entryPoints: [r(cfg.entry)],
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target,
    minify,
    legalComments: 'none',
    charset: 'utf8',
    define,
    logLevel: 'warning',
    plugins: [threeWebGpuPlugin(root), ...((cfg.esbuild?.plugins as import('esbuild').Plugin[] | undefined) ?? [])],
    ...(cfg.esbuild ? { ...cfg.esbuild, plugins: undefined } : {}),
  })
  const js = escapeScript(main.outputFiles[0].text)

  // 2. Bake worker bundle (optional) ---------------------------------------
  let bakeJs = ''
  if (cfg.bakeEntry) {
    const entry = r(cfg.bakeEntry)
    const res = await esbuild.build({
      stdin: {
        contents:
          `import * as m from ${JSON.stringify('./' + path.basename(entry))};\n` +
          `const d = m['default'];\n` +
          `self.__wfeBakeJobs = (d && typeof d === 'object') ? d : m;\n`,
        resolveDir: path.dirname(entry),
        sourcefile: 'wfe-bake-entry.js',
        loader: 'js',
      },
      absWorkingDir: root,
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      target,
      minify,
      legalComments: 'none',
      charset: 'utf8',
      define,
      logLevel: 'warning',
      logOverride: { 'import-is-undefined': 'silent' },
    })
    bakeJs = escapeScript(res.outputFiles[0].text + BAKE_WORKER_RUNTIME)
  }

  // 3. Assets ----------------------------------------------------------------
  const assets = collectAssets(cfg.assets ?? [], root, errors)

  // 4. Fonts -----------------------------------------------------------------
  let fontCss = ''
  const fontsReport: BuildReport['fonts'] = []
  if (cfg.fonts?.length) {
    const corpus = collectCorpus(cfg)
    for (const f of cfg.fonts) {
      try {
        const { bytes, mime } = await subsetConfigFont(cfg, f, corpus)
        fontsReport.push({ family: f.family, bytes: bytes.length, critical: !!f.critical })
        if (f.critical) {
          const fmt = mime === 'font/woff2' ? 'woff2' : mime === 'font/woff' ? 'woff' : 'truetype'
          fontCss +=
            `@font-face{font-family:${JSON.stringify(f.family)};src:url(data:${mime};base64,${bytes.toString('base64')}) format("${fmt}");` +
            `font-weight:${f.weight ?? (f.axes?.wght ?? 'normal')};font-style:${f.style ?? 'normal'};font-display:${f.display ?? 'block'}}\n`
        } else {
          const id = f.id ?? 'font-' + f.family.toLowerCase().replace(/[^\w-]+/g, '-')
          if (assets.some((x) => x.id === id)) errors.push(`font asset id "${id}" collides with an asset`)
          assets.push(makeAsset(id, r(f.src), mime, 1, bytes, false))
        }
      } catch (err) {
        errors.push(`font ${f.family}: ${(err as Error).message}`)
      }
    }
  }
  assets.sort((x, y) => x.prio - y.prio || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))

  // 5. CSS -------------------------------------------------------------------
  let css = ''
  for (const c of cfg.css ?? []) {
    const file = r(c)
    css += inlineCssUrls(fs.readFileSync(file, 'utf8'), path.dirname(file)) + '\n'
  }
  const style = (fontCss + css).replace(/<\/style/gi, '<\\/style')

  // 6. Build hash & manifest ------------------------------------------------
  const h = createHash('sha256')
  h.update(js).update('\0').update(bakeJs).update('\0').update(style)
  for (const x of assets) h.update('\0' + x.id + ':' + x.sha)
  const buildHash = h.digest('hex').slice(0, 12)
  const manifestAssets: Record<string, { mime: string; bytes: number; sha: string; prio: number }> = {}
  for (const x of assets) manifestAssets[x.id] = { mime: x.mime, bytes: x.bytes.length, sha: x.sha.slice(0, 16), prio: x.prio }
  const manifest = JSON.stringify({ v: 1, id: cfg.id, build: buildHash, assets: manifestAssets }).replace(/</g, '\\u003c')

  // 7. Licenses --------------------------------------------------------------
  let licenses = ''
  for (const l of cfg.licenses ?? []) {
    const file = r(l)
    if (!fs.existsSync(file)) {
      w(`license file not found: ${l}`)
      continue
    }
    licenses += `\n=== ${path.relative(root, file).replace(/\\/g, '/')} ===\n${fs.readFileSync(file, 'utf8').trim()}\n`
  }
  const licenseBlock = licenses ? `<!--\nTHIRD-PARTY NOTICES AND LICENSES\n${licenses.replace(/--/g, '- -')}\n-->\n` : ''

  // 8. Assemble --------------------------------------------------------------
  let html = fs.readFileSync(r(cfg.html), 'utf8')
  html = html.replace(/<!--\s*wfe:strip\s*-->[\s\S]*?<!--\s*\/wfe:strip\s*-->/gi, '')
  html = html.replace(/<script\b[^>]*\bsrc\s*=\s*["']?(?!https?:)[^"'\s>]+["']?[^>]*>\s*<\/script>/gi, '')
  html = html.replace(/<link\b[^>]*\brel\s*=\s*["']?(?:stylesheet|modulepreload|preload)["']?[^>]*>/gi, (m) =>
    /\bhref\s*=\s*["']?https?:/i.test(m) ? m : '',
  )
  if (/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy/i.test(html) && cfg.csp) {
    w('template already has a CSP <meta>; it is replaced by the generated one')
    html = html.replace(/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, '')
  }

  const assetTag = (x: AssetItem): string =>
    `<script type="application/wfe-asset" id="a:${escAttr(x.id)}" data-mime="${escAttr(x.mime)}">${x.b64}</script>\n`
  const prio0 = assets.filter((x) => x.prio <= 0)
  const rest = assets.filter((x) => x.prio > 0)
  const bundleTag = `<script>${js}</script>\n`
  let body = `<script type="application/wfe-manifest">${manifest}</script>\n`
  for (const x of prio0) body += assetTag(x)
  if (bakeJs) body += `<script type="${BAKE_SCRIPT_TYPE}" id="${BAKE_SCRIPT_ID}">${bakeJs}</script>\n`
  body += bundleTag
  for (const x of rest) body += assetTag(x)
  body += licenseBlock

  html = inject(html, body, 'body')
  let head = ''
  if (cfg.csp) {
    // Hash every executable inline script in the final document (bundle + any the template keeps).
    const policy = typeof cfg.csp === 'string' ? cfg.csp : defaultCsp(inlineScripts(html))
    if (/\son[a-z]+\s*=\s*["']/i.test(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''))) {
      w('template has inline event handler attributes (onclick=…); the CSP blocks them')
    }
    head += `<meta http-equiv="Content-Security-Policy" content="${escAttr(policy)}">\n`
  }
  if (style) head += `<style>${style}</style>\n`
  html = inject(html, head, 'head')

  // 9. Verify ----------------------------------------------------------------
  const v = cfg.verify ?? {}
  if (!o.test) {
    const hook = v.noTestHooks === undefined ? /window\.(qa|QA|game)\s*=/ : v.noTestHooks
    if (hook && hook.test(js)) errors.push(`test hook found in release bundle (${hook})`)
    if (/__wfe\s*=/.test(js)) errors.push('QA probe (window.__wfe) found in release bundle: __TEST__ define not applied?')
  }
  if (v.noExternalUrls !== false) checkUrls(html, js, style, v.allowUrls ?? [], errors, w)
  if (v.roundTrip !== false && !o.fast) roundTrip(html, assets, errors)

  // 10. Budgets ----------------------------------------------------------------
  const htmlBytes = Buffer.byteLength(html, 'utf8')
  const jsBytes = Buffer.byteLength(js, 'utf8')
  const bakeBytes = Buffer.byteLength(bakeJs, 'utf8')
  const prio0Bytes = prio0.reduce((s, x) => s + x.bytes.length, 0)
  const assetBytes = assets.reduce((s, x) => s + x.bytes.length, 0)
  const b = cfg.budgets ?? {}
  const over = (name: string, val: number, max?: number): void => {
    if (max !== undefined && val > max) {
      const m = `budget "${name}" exceeded: ${fmtBytes(val)} > ${fmtBytes(max)}`
      if (o.test || o.fast) w(m)
      else errors.push(m)
    }
  }
  over('html', htmlBytes, b.html)
  over('js', jsBytes, b.js)
  over('assetsPrio0', prio0Bytes, b.assetsPrio0)
  over('bake', bakeBytes, b.bake)

  // 11. Write & summarize ----------------------------------------------------
  const outFile = r(o.out ?? (o.test ? (cfg.testOut ?? 'work/test.html') : cfg.out))
  const digest = sha256(html)
  if (!errors.length || o.test) {
    ensureDir(outFile)
    fs.writeFileSync(outFile, html)
  }

  log(`\nwfe build ${cfg.id} ${o.test ? '(test)' : ''}${o.fast ? '(fast)' : ''} → ${path.relative(process.cwd(), outFile)}`)
  log(`  html        ${fmtBytes(htmlBytes).padStart(10)}`)
  log(`  js          ${fmtBytes(jsBytes).padStart(10)}${b.js ? `  / ${fmtBytes(b.js)}` : ''}`)
  if (bakeJs) log(`  bake        ${fmtBytes(bakeBytes).padStart(10)}`)
  log(`  css+fonts   ${fmtBytes(Buffer.byteLength(style)).padStart(10)}`)
  log(`  assets      ${fmtBytes(assetBytes).padStart(10)}  (${assets.length} files, prio0 ${fmtBytes(prio0Bytes)})`)
  const top = [...assets].sort((x, y) => y.bytes.length - x.bytes.length).slice(0, 8)
  for (const x of top) log(`    ${x.id.padEnd(28)} ${fmtBytes(x.bytes.length).padStart(10)}  p${x.prio}  ${x.mime}`)
  for (const f of fontsReport) log(`  font ${f.family.padEnd(18)} ${fmtBytes(f.bytes).padStart(10)}${f.critical ? '  (critical, inline)' : ''}`)
  log(`  build ${buildHash}  sha256 ${digest}`)
  log(`  ${Date.now() - t0} ms, ${warnings.length} warning(s), ${errors.length} error(s)`)

  return {
    id: cfg.id,
    out: outFile,
    test: o.test,
    build: buildHash,
    sha256: digest,
    sizes: {
      html: htmlBytes,
      js: jsBytes,
      bake: bakeBytes,
      css: Buffer.byteLength(style),
      assets: assetBytes,
      assetsPrio0: prio0Bytes,
      licenses: Buffer.byteLength(licenseBlock),
    },
    assets: assets.map((x) => ({ id: x.id, mime: x.mime, prio: x.prio, bytes: x.bytes.length, sha: x.sha })),
    fonts: fontsReport,
    warnings,
    errors,
  }
}

// ---------------------------------------------------------------------------

function makeAsset(id: string, file: string, mime: string, prio: number, bytes: Buffer, fromFile = true): AssetItem {
  return { id, file, mime, prio, bytes, sha: sha256(bytes), b64: bytes.toString('base64'), fromFile }
}

function collectAssets(rules: AssetRule[], root: string, errors: string[]): AssetItem[] {
  // Later rules override earlier ones for the same file (e.g. promote title art to prio 0).
  const byFile = new Map<string, { id: string; rule: AssetRule }>()
  for (const rule of rules) {
    const dir = path.isAbsolute(rule.dir) ? rule.dir : path.join(root, rule.dir)
    if (!fs.existsSync(dir)) {
      errors.push(`asset dir not found: ${rule.dir}`)
      continue
    }
    let files: string[]
    if (rule.files) {
      files = []
      for (const f of rule.files) {
        const abs = path.join(dir, f)
        if (fs.existsSync(abs)) files.push(abs)
        else errors.push(`asset not found: ${path.join(rule.dir, f)}`)
      }
    } else files = walk(dir, !!rule.recursive)
    for (const abs of files) {
      const rel = path.relative(dir, abs).replace(/\\/g, '/')
      const base = path.basename(abs)
      if (rule.match && !rule.match.test(rel)) continue
      if (rule.prefix && !base.startsWith(rule.prefix)) continue
      const id = rule.id ? rule.id(rel) : (rule.idPrefix ?? '') + rel.replace(/\.[^./]+$/, '')
      byFile.set(path.resolve(abs), { id, rule })
    }
  }
  const out: AssetItem[] = []
  const ids = new Map<string, string>()
  for (const [file, { id, rule }] of byFile) {
    const prev = ids.get(id)
    if (prev) {
      errors.push(`duplicate asset id "${id}": ${prev} and ${file}`)
      continue
    }
    if (!/^[\w\-./:@]+$/.test(id)) {
      errors.push(`asset id "${id}" has unsupported characters (use [A-Za-z0-9_-./:@])`)
      continue
    }
    ids.set(id, file)
    out.push(makeAsset(id, file, rule.mime ?? mimeOf(file), rule.prio ?? 1, fs.readFileSync(file)))
  }
  return out
}

/** Make text safe inside a classic <script> element. `\x3C` is '<' in strings, templates and regexes alike. */
function escapeScript(s: string): string {
  return s.replace(/<\/(script)/gi, '\\x3C/$1').replace(/<!--/g, '\\x3C!--')
}

function escAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

function inject(html: string, chunk: string, where: 'head' | 'body'): string {
  if (!chunk) return html
  const marker = new RegExp(`<!--\\s*wfe:${where}\\s*-->`, 'i')
  if (marker.test(html)) return html.replace(marker, () => chunk)
  const close = new RegExp(`</${where}\\s*>`, 'i')
  const m = close.exec(html)
  if (where === 'body') {
    // Use the LAST </body> in case the template mentions it in a comment.
    const i = html.toLowerCase().lastIndexOf('</body')
    if (i >= 0) return html.slice(0, i) + chunk + html.slice(i)
    return html + chunk
  }
  if (m) return html.slice(0, m.index) + chunk + html.slice(m.index)
  const body = /<body\b/i.exec(html)
  if (body) return html.slice(0, body.index) + `<head>${chunk}</head>` + html.slice(body.index)
  return chunk + html
}

/** Contents of classic/module inline scripts (data blocks such as wfe-asset are not executable). */
function inlineScripts(html: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1]
    if (/\bsrc\s*=/i.test(attrs)) continue
    const t = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase()
    if (t && t !== 'module' && t !== 'text/javascript' && t !== 'application/javascript') continue
    out.push(m[2])
  }
  return out
}

function defaultCsp(scripts: string[]): string {
  const hashes = [...new Set(scripts.map((s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`))]
  return [
    "default-src 'none'",
    `script-src ${hashes.join(' ')} 'wasm-unsafe-eval'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'media-src data: blob:',
    'font-src data: blob:',
    'connect-src data: blob:',
    'worker-src blob:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
}

/** Inline `url(relative)` references in CSS as data URIs. */
function inlineCssUrls(css: string, dir: string): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, _q: string, u: string) => {
    if (/^(data:|blob:|https?:|#)/i.test(u)) return m
    const file = path.resolve(dir, u.split(/[?#]/)[0])
    if (!fs.existsSync(file)) return m
    return `url(data:${mimeOf(file)};base64,${fs.readFileSync(file).toString('base64')})`
  })
}

const URL_ALLOW = [
  /^https?:\/\/www\.w3\.org\//,
  /^https?:\/\/ns\.adobe\.com\//,
  /^https?:\/\/purl\.org\//,
  /^https?:\/\/(www\.)?schemas\.(xmlsoap|microsoft)\./,
]

function checkUrls(html: string, js: string, css: string, allow: (string | RegExp)[], errors: string[], w: (m: string) => void): void {
  const allowed = (u: string): boolean =>
    URL_ALLOW.some((re) => re.test(u)) || allow.some((a) => (typeof a === 'string' ? u.startsWith(a) : a.test(u)))
  // Strip data blocks and comments so Base64 / licenses never match.
  const markup = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
  // Hard failures: resource-loading attributes and CSS.
  const attrRe = /<(script|link|img|iframe|source|audio|video|embed|object|track|image|use)\b[^>]*?\b(?:src|href|data|poster|srcset)\s*=\s*["']?(https?:\/\/[^"'\s>]+)/gi
  for (const m of markup.matchAll(attrRe)) if (!allowed(m[2])) errors.push(`external resource in HTML <${m[1]}>: ${m[2]}`)
  for (const m of css.matchAll(/(?:url\(\s*['"]?|@import\s+['"])(https?:\/\/[^'")\s]+)/gi)) {
    if (!allowed(m[1])) errors.push(`external resource in CSS: ${m[1]}`)
  }
  // JS: strings in loading positions are errors; any other URL is a warning (often error-message links).
  for (const m of js.matchAll(/\b(?:fetch|import|importScripts|new\s+(?:Worker|SharedWorker|EventSource|WebSocket))\s*\(\s*["'`](https?:\/\/[^"'`]+)/g)) {
    if (!allowed(m[1])) errors.push(`external fetch in bundle: ${m[1]}`)
  }
  const seen = new Set<string>()
  for (const m of js.matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) {
    const u = m[0]
    if (allowed(u) || seen.has(u)) continue
    seen.add(u)
  }
  if (seen.size) w(`bundle mentions ${seen.size} external URL(s) (not loaded at runtime?): ${[...seen].slice(0, 5).join(', ')}${seen.size > 5 ? ', …' : ''}`)
}

/** Re-extract every asset from the final document and compare against the source bytes. */
function roundTrip(html: string, assets: AssetItem[], errors: string[]): void {
  const found = new Map<string, string>()
  const re = /<script type="application\/wfe-asset" id="a:([^"]+)" data-mime="[^"]*">([^<]*)<\/script>/g
  for (const m of html.matchAll(re)) found.set(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&'), m[2])
  for (const x of assets) {
    const b64 = found.get(x.id)
    if (b64 === undefined) {
      errors.push(`round-trip: asset "${x.id}" missing from output`)
      continue
    }
    const src = x.fromFile ? sha256(fs.readFileSync(x.file)) : x.sha
    const got = sha256(Buffer.from(b64, 'base64'))
    if (got !== src) errors.push(`round-trip: asset "${x.id}" differs from its source`)
  }
  if (found.size !== assets.length) errors.push(`round-trip: ${found.size} asset blocks in output, expected ${assets.length}`)
  const man = /<script type="application\/wfe-manifest">([^<]*)<\/script>/.exec(html)
  if (!man) errors.push('round-trip: manifest missing')
  else {
    try {
      const m = JSON.parse(man[1]) as { assets: Record<string, unknown> }
      if (Object.keys(m.assets).length !== assets.length) errors.push('round-trip: manifest asset count mismatch')
    } catch {
      errors.push('round-trip: manifest is not valid JSON')
    }
  }
}
