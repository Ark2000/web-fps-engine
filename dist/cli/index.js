#!/usr/bin/env node
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// cli/util.ts
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
async function loadConfig(file) {
  const candidates = file ? [file] : ["wfe.config.mjs", "wfe.config.js"];
  for (const c of candidates) {
    const abs2 = path.resolve(c);
    if (!fs.existsSync(abs2)) continue;
    const mod = await import(pathToFileURL(abs2).href);
    const cfg = mod.default;
    if (!cfg || typeof cfg !== "object") throw new Error(`${c}: expected "export default { \u2026 }"`);
    cfg.root = path.dirname(abs2);
    for (const k of ["id", "entry", "html", "out"]) {
      if (!cfg[k]) throw new Error(`${c}: missing required field "${k}"`);
    }
    return cfg;
  }
  throw new Error(`no ${file ?? "wfe.config.mjs"} found in ${process.cwd()}`);
}
async function importPeer(name, hint) {
  const bases = [path.join(process.cwd(), "package.json"), import.meta.url];
  for (const b of bases) {
    try {
      const req = createRequire(b);
      const resolved = req.resolve(name);
      return await import(pathToFileURL(resolved).href);
    } catch {
    }
  }
  try {
    const spec = name;
    return await import(spec);
  } catch {
    throw new Error(`optional dependency "${name}" is not installed${hint ? ` (${hint})` : ""}: npm i -D ${name}`);
  }
}
function parseArgs(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) out.flags[a.slice(2, eq)] = a.slice(eq + 1);
      else {
        const k = a.slice(2);
        const nx = argv[i + 1];
        if (nx !== void 0 && !nx.startsWith("-")) {
          out.flags[k] = nx;
          i++;
        } else out.flags[k] = true;
      }
    } else if (a.startsWith("-") && a.length > 1) {
      out.flags[a.slice(1)] = true;
    } else out._.push(a);
  }
  return out;
}
function flagStr(a, k, def) {
  const v = a.flags[k];
  return typeof v === "string" ? v : def;
}
function flagNum(a, k, def) {
  const v = a.flags[k];
  const n = typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : def;
}
function flagBool(a, k) {
  const v = a.flags[k];
  return v === true || v === "true" || v === "1";
}
function globToRegExp(glob2) {
  let re = "";
  let inBrace = 0;
  for (let i = 0; i < glob2.length; i++) {
    const c = glob2[i];
    if (c === "*") {
      if (glob2[i + 1] === "*") {
        const slash = glob2[i + 2] === "/";
        re += slash ? "(?:.*/)?" : ".*";
        i += slash ? 2 : 1;
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      inBrace++;
      re += "(?:";
    } else if (c === "}" && inBrace) {
      inBrace--;
      re += ")";
    } else if (c === "," && inBrace) re += "|";
    else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$");
}
function glob(patterns, root) {
  const out = /* @__PURE__ */ new Set();
  for (const p of patterns) {
    const norm = p.replace(/\\/g, "/");
    const absPattern = path.isAbsolute(norm);
    const first = norm.search(/[*?{]/);
    if (first < 0) {
      const f = absPattern ? norm : path.join(root, norm);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) out.add(path.resolve(f));
      continue;
    }
    const baseRel = norm.slice(0, norm.lastIndexOf("/", first) + 1);
    const base = absPattern ? baseRel : path.join(root, baseRel);
    const re = globToRegExp(norm.slice(baseRel.length));
    for (const f of walk(base)) {
      const rel = path.relative(base, f).replace(/\\/g, "/");
      if (re.test(rel)) out.add(path.resolve(f));
    }
  }
  return [...out].sort();
}
function walk(dir, recursive = true) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (recursive) stack.push(p);
      } else if (e.isFile()) out.push(p);
    }
  }
  return out.sort();
}
function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}
function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
function ensureDir(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
}
function mimeOf(file) {
  return (MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream").split(";")[0];
}
function log(msg) {
  process.stdout.write(msg + "\n");
}
function warn(msg) {
  process.stderr.write(`\x1B[33mwarn\x1B[0m ${msg}
`);
}
var MIME, CliError;
var init_util = __esm({
  "cli/util.ts"() {
    "use strict";
    MIME = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".mjs": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json",
      ".webp": "image/webp",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".avif": "image/avif",
      ".gif": "image/gif",
      ".svg": "image/svg+xml",
      ".ktx2": "image/ktx2",
      ".glb": "model/gltf-binary",
      ".gltf": "model/gltf+json",
      ".bin": "application/octet-stream",
      ".ogg": "audio/ogg",
      ".opus": "audio/ogg",
      ".mp3": "audio/mpeg",
      ".m4a": "audio/mp4",
      ".wav": "audio/wav",
      ".woff2": "font/woff2",
      ".woff": "font/woff",
      ".ttf": "font/ttf",
      ".otf": "font/otf",
      ".txt": "text/plain; charset=utf-8",
      ".md": "text/markdown; charset=utf-8",
      ".wasm": "application/wasm"
    };
    CliError = class extends Error {
      constructor(msg) {
        super(msg);
        this.name = "CliError";
      }
    };
  }
});

// src/assets/bakeProtocol.ts
var BAKE_SCRIPT_ID, BAKE_SCRIPT_TYPE, BAKE_WORKER_RUNTIME;
var init_bakeProtocol = __esm({
  "src/assets/bakeProtocol.ts"() {
    "use strict";
    BAKE_SCRIPT_ID = "wfe-bake";
    BAKE_SCRIPT_TYPE = "application/wfe-bake";
    BAKE_WORKER_RUNTIME = `;(function () {
  var jobs = self.__wfeBakeJobs || {};
  function transfers(r) {
    var out = [], seen = new Set();
    function add(b) { if (b && b instanceof ArrayBuffer && !seen.has(b)) { seen.add(b); out.push(b); } }
    function visit(v, depth) {
      if (!v || typeof v !== "object") return;
      if (v instanceof ArrayBuffer) return add(v);
      if (ArrayBuffer.isView(v)) return add(v.buffer);
      if (typeof ImageData !== "undefined" && v instanceof ImageData) return add(v.data.buffer);
      if (depth > 1) return;
      if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) visit(v[i], depth + 1); return; }
      for (var k in v) visit(v[k], depth + 1);
    }
    visit(r, 0);
    return out;
  }
  self.onmessage = function (e) {
    var d = e.data;
    Promise.resolve().then(function () {
      var fn = jobs[d.job];
      if (typeof fn !== "function") throw new Error("wfe: unknown bake job " + d.job);
      var r = fn(d.params);
      if (r && typeof r.next === "function" && typeof r[Symbol.iterator] === "function") {
        var s; do { s = r.next(); } while (!s.done); r = s.value;
      }
      return r;
    }).then(function (r) {
      self.postMessage({ id: d.id, ok: true, result: r }, transfers(r));
    }, function (err) {
      self.postMessage({ id: d.id, ok: false, error: String((err && err.stack) || err) });
    });
  };
  self.postMessage({ ready: true, jobs: Object.keys(jobs) });
})();`;
  }
});

// cli/subset.ts
var subset_exports = {};
__export(subset_exports, {
  BASE_CHARSET: () => BASE_CHARSET,
  collectCorpus: () => collectCorpus,
  runSubset: () => runSubset,
  subsetConfigFont: () => subsetConfigFont,
  subsetFont: () => subsetFont
});
import { execFileSync, spawnSync } from "node:child_process";
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";
function findPython() {
  if (pythonCmd !== void 0) return pythonCmd;
  for (const c of process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"]) {
    const r = spawnSync(c, ["-c", "import fontTools; print(fontTools.version)"], { encoding: "utf8" });
    if (r.status === 0) return pythonCmd = c;
  }
  return pythonCmd = null;
}
function hasBrotli(py) {
  return spawnSync(py, ["-c", "import brotli"], { encoding: "utf8" }).status === 0;
}
function uniqueChars(text) {
  const s = /* @__PURE__ */ new Set();
  for (const ch of text) if (ch !== "\n" && ch !== "\r" && ch !== "	") s.add(ch);
  return [...s].sort().join("");
}
async function subsetFont(font, text, o = {}) {
  const format = o.format ?? "woff2";
  const chars = uniqueChars(BASE_CHARSET + text);
  const cacheDir = o.cacheDir ?? path2.resolve("node_modules/.cache/wfe/subset");
  const key = sha256(sha256(font) + "\0" + chars + "\0" + JSON.stringify({ format, axes: o.axes ?? null, engine: o.engine ?? null }));
  const cached = path2.join(cacheDir, key + "." + (format === "truetype" ? "ttf" : format));
  if (fs2.existsSync(cached)) return fs2.readFileSync(cached);
  let out;
  const wantFontTools = o.engine === "fonttools" || o.engine !== "harfbuzz" && o.axes && Object.keys(o.axes).length > 0;
  const py = wantFontTools ? findPython() : null;
  if (wantFontTools && py) out = subsetWithFontTools(py, font, chars, format, o.axes);
  else {
    try {
      out = await subsetWithHarfbuzz(font, chars, format, o.axes);
    } catch (err) {
      const fallback = findPython();
      if (!fallback) throw err;
      warn(`subset-font failed (${err.message}); falling back to fontTools`);
      out = subsetWithFontTools(fallback, font, chars, format, o.axes);
    }
  }
  ensureDir(cached);
  fs2.writeFileSync(cached, out);
  return out;
}
async function subsetWithHarfbuzz(font, chars, format, axes) {
  const mod = await importPeer("subset-font", "HarfBuzz font subsetting");
  const fn = typeof mod.default === "function" ? mod.default : mod;
  const opts = { targetFormat: format };
  if (axes && Object.keys(axes).length) opts.variationAxes = axes;
  return fn(Buffer.from(font), chars, opts);
}
function subsetWithFontTools(py, font, chars, format, axes) {
  const tmp = fs2.mkdtempSync(path2.join(os.tmpdir(), "wfe-subset-"));
  try {
    let src = path2.join(tmp, "in.ttf");
    fs2.writeFileSync(src, font);
    if (axes && Object.keys(axes).length) {
      const inst = path2.join(tmp, "inst.ttf");
      const pins = Object.entries(axes).map(([k, v]) => `${k}=${v}`);
      execFileSync(py, ["-m", "fontTools.varLib.instancer", src, ...pins, "-o", inst, "-q"], { stdio: "pipe" });
      src = inst;
    }
    const textFile = path2.join(tmp, "text.txt");
    fs2.writeFileSync(textFile, chars, "utf8");
    let flavor = format === "truetype" ? null : format;
    if (flavor === "woff2" && !hasBrotli(py)) {
      warn('python "brotli" missing: fontTools emits WOFF instead of WOFF2 (pip install brotli)');
      flavor = "woff";
    }
    const out = path2.join(tmp, "out.bin");
    const args = [
      "-m",
      "fontTools.subset",
      src,
      `--text-file=${textFile}`,
      `--output-file=${out}`,
      "--layout-features=*",
      "--no-hinting",
      "--desubroutinize",
      "--name-IDs=*"
    ];
    if (flavor) args.push(`--flavor=${flavor}`);
    execFileSync(py, args, { stdio: "pipe" });
    return fs2.readFileSync(out);
  } finally {
    fs2.rmSync(tmp, { recursive: true, force: true });
  }
}
function collectCorpus(cfg, font) {
  const root = cfg.root ?? process.cwd();
  const files = glob(cfg.subsetCorpus ?? [], root);
  let text = cfg.subsetExtra ?? "";
  for (const f of files) {
    try {
      text += fs2.readFileSync(f, "utf8");
    } catch {
    }
  }
  if (font?.extra) text += font.extra;
  return uniqueChars(text);
}
async function subsetConfigFont(cfg, f, corpus) {
  const root = cfg.root ?? process.cwd();
  const src = path2.isAbsolute(f.src) ? f.src : path2.join(root, f.src);
  const raw2 = fs2.readFileSync(src);
  if (f.subset === false && !f.axes) {
    const ext = path2.extname(src).toLowerCase();
    return { bytes: raw2, mime: ext === ".woff2" ? "font/woff2" : ext === ".woff" ? "font/woff" : ext === ".otf" ? "font/otf" : "font/ttf" };
  }
  const text = corpus ?? collectCorpus(cfg, f);
  const bytes = await subsetFont(raw2, f.subset === false ? BASE_CHARSET + text : text + (f.extra ?? ""), {
    format: "woff2",
    axes: f.axes,
    cacheDir: path2.join(root, "node_modules/.cache/wfe/subset")
  });
  const sig = bytes.subarray(0, 4).toString("latin1");
  return { bytes, mime: sig === "wOF2" ? "font/woff2" : sig === "wOFF" ? "font/woff" : "font/ttf" };
}
async function runSubset(a) {
  const input = flagStr(a, "in");
  if (input) {
    const out = flagStr(a, "out") ?? input.replace(/\.[^.]+$/, "") + ".subset.woff2";
    let text = flagStr(a, "text") ?? "";
    const tf = flagStr(a, "text-file");
    if (tf) text += fs2.readFileSync(tf, "utf8");
    const axesStr = flagStr(a, "axes");
    const axes = axesStr ? Object.fromEntries(
      axesStr.split(",").map((kv) => {
        const [k, v] = kv.split("=");
        return [k.trim(), Number(v)];
      })
    ) : void 0;
    const format = flagStr(a, "format") ?? "woff2";
    const raw2 = fs2.readFileSync(input);
    const t0 = Date.now();
    const bytes = await subsetFont(raw2, text, { format, axes });
    ensureDir(out);
    fs2.writeFileSync(out, bytes);
    log(`${path2.basename(input)} ${fmtBytes(raw2.length)} \u2192 ${out} ${fmtBytes(bytes.length)} (${Date.now() - t0} ms)`);
    return;
  }
  const cfg = await loadConfig(flagStr(a, "config"));
  if (!cfg.fonts?.length) {
    log("no fonts configured");
    return;
  }
  const corpus = collectCorpus(cfg);
  log(`corpus: ${[...corpus].length} distinct characters`);
  const outDir = flagStr(a, "out-dir");
  for (const f of cfg.fonts) {
    const t0 = Date.now();
    const { bytes, mime } = await subsetConfigFont(cfg, f, corpus);
    const srcSize = fs2.statSync(path2.resolve(cfg.root ?? ".", f.src)).size;
    log(`  ${f.family.padEnd(16)} ${fmtBytes(srcSize).padStart(10)} \u2192 ${fmtBytes(bytes.length).padStart(10)}  ${mime}  ${Date.now() - t0} ms`);
    if (outDir) {
      const ext = mime === "font/woff2" ? "woff2" : mime === "font/woff" ? "woff" : "ttf";
      const file = path2.join(outDir, `${f.family.replace(/[^\w-]+/g, "_")}.${ext}`);
      ensureDir(file);
      fs2.writeFileSync(file, bytes);
    }
  }
}
var BASE_CHARSET, pythonCmd;
var init_subset = __esm({
  "cli/subset.ts"() {
    "use strict";
    init_util();
    BASE_CHARSET = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~\xA0\xB7\u2014\u2013\u2026\u2018\u2019\u201C\u201D\u3000\u3001\u3002\u300A\u300B\u300C\u300D\u300E\u300F\uFF01\uFF0C\uFF1A\uFF1B\uFF1F\uFF08\uFF09";
  }
});

// cli/build.ts
var build_exports = {};
__export(build_exports, {
  build: () => build,
  runBuild: () => runBuild
});
import fs3 from "node:fs";
import path3 from "node:path";
import { createHash as createHash2 } from "node:crypto";
function threeWebGpuPlugin(root) {
  return {
    name: "wfe-three-webgpu",
    setup(build2) {
      build2.onResolve(
        { filter: /^three$/ },
        (args) => build2.resolve("three/webgpu", { resolveDir: root, kind: args.kind })
      );
      build2.onResolve({ filter: /^three\/.+$/ }, (args) => {
        if (args.pluginData?.pinned) return null;
        return build2.resolve(args.path, { resolveDir: root, kind: args.kind, pluginData: { pinned: true } });
      });
    }
  };
}
async function runBuild(a) {
  const test = flagBool(a, "test");
  const fast = flagBool(a, "fast");
  const cfg = await loadConfig(flagStr(a, "config"));
  const report = await build(cfg, { test, fast, out: flagStr(a, "out") });
  const rep = flagStr(a, "report");
  if (rep) {
    ensureDir(path3.resolve(rep));
    fs3.writeFileSync(rep, JSON.stringify(report, null, 2));
  }
  if (report.errors.length) throw new CliError(`build failed:
  - ${report.errors.join("\n  - ")}`);
  return report;
}
async function build(cfg, o) {
  const t0 = Date.now();
  const root = cfg.root ?? process.cwd();
  const r = (p) => path3.isAbsolute(p) ? p : path3.join(root, p);
  const warnings = [];
  const errors = [];
  const w = (m) => {
    warnings.push(m);
    warn(m);
  };
  const esbuild = await import("esbuild");
  const target = cfg.target ?? DEFAULT_TARGET;
  const minify = !o.test && !o.fast;
  const define = {
    __TEST__: String(o.test),
    "process.env.NODE_ENV": JSON.stringify(o.test ? "development" : "production"),
    ...cfg.define ?? {}
  };
  const main2 = await esbuild.build({
    entryPoints: [r(cfg.entry)],
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    target,
    minify,
    legalComments: "none",
    charset: "utf8",
    define,
    logLevel: "warning",
    plugins: [threeWebGpuPlugin(root), ...cfg.esbuild?.plugins ?? []],
    ...cfg.esbuild ? { ...cfg.esbuild, plugins: void 0 } : {}
  });
  const js = escapeScript(main2.outputFiles[0].text);
  let bakeJs = "";
  if (cfg.bakeEntry) {
    const entry = r(cfg.bakeEntry);
    const res = await esbuild.build({
      stdin: {
        contents: `import * as m from ${JSON.stringify("./" + path3.basename(entry))};
const d = m['default'];
self.__wfeBakeJobs = (d && typeof d === 'object') ? d : m;
`,
        resolveDir: path3.dirname(entry),
        sourcefile: "wfe-bake-entry.js",
        loader: "js"
      },
      absWorkingDir: root,
      bundle: true,
      write: false,
      format: "iife",
      platform: "browser",
      target,
      minify,
      legalComments: "none",
      charset: "utf8",
      define,
      logLevel: "warning",
      logOverride: { "import-is-undefined": "silent" }
    });
    bakeJs = escapeScript(res.outputFiles[0].text + BAKE_WORKER_RUNTIME);
  }
  const assets = collectAssets(cfg.assets ?? [], root, errors);
  let fontCss = "";
  const fontsReport = [];
  if (cfg.fonts?.length) {
    const corpus = collectCorpus(cfg);
    for (const f of cfg.fonts) {
      try {
        const { bytes, mime } = await subsetConfigFont(cfg, f, corpus);
        fontsReport.push({ family: f.family, bytes: bytes.length, critical: !!f.critical });
        if (f.critical) {
          const fmt = mime === "font/woff2" ? "woff2" : mime === "font/woff" ? "woff" : "truetype";
          fontCss += `@font-face{font-family:${JSON.stringify(f.family)};src:url(data:${mime};base64,${bytes.toString("base64")}) format("${fmt}");font-weight:${f.weight ?? (f.axes?.wght ?? "normal")};font-style:${f.style ?? "normal"};font-display:${f.display ?? "block"}}
`;
        } else {
          const id = f.id ?? "font-" + f.family.toLowerCase().replace(/[^\w-]+/g, "-");
          if (assets.some((x) => x.id === id)) errors.push(`font asset id "${id}" collides with an asset`);
          assets.push(makeAsset(id, r(f.src), mime, 1, bytes, false));
        }
      } catch (err) {
        errors.push(`font ${f.family}: ${err.message}`);
      }
    }
  }
  assets.sort((x, y) => x.prio - y.prio || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  let css = "";
  for (const c of cfg.css ?? []) {
    const file = r(c);
    css += inlineCssUrls(fs3.readFileSync(file, "utf8"), path3.dirname(file)) + "\n";
  }
  const style = (fontCss + css).replace(/<\/style/gi, "<\\/style");
  const h = createHash2("sha256");
  h.update(js).update("\0").update(bakeJs).update("\0").update(style);
  for (const x of assets) h.update("\0" + x.id + ":" + x.sha);
  const buildHash = h.digest("hex").slice(0, 12);
  const manifestAssets = {};
  for (const x of assets) manifestAssets[x.id] = { mime: x.mime, bytes: x.bytes.length, sha: x.sha.slice(0, 16), prio: x.prio };
  const manifest = JSON.stringify({ v: 1, id: cfg.id, build: buildHash, assets: manifestAssets }).replace(/</g, "\\u003c");
  let licenses = "";
  for (const l of cfg.licenses ?? []) {
    const file = r(l);
    if (!fs3.existsSync(file)) {
      w(`license file not found: ${l}`);
      continue;
    }
    licenses += `
=== ${path3.relative(root, file).replace(/\\/g, "/")} ===
${fs3.readFileSync(file, "utf8").trim()}
`;
  }
  const licenseBlock = licenses ? `<!--
THIRD-PARTY NOTICES AND LICENSES
${licenses.replace(/--/g, "- -")}
-->
` : "";
  let html = fs3.readFileSync(r(cfg.html), "utf8");
  html = html.replace(/<!--\s*wfe:strip\s*-->[\s\S]*?<!--\s*\/wfe:strip\s*-->/gi, "");
  html = html.replace(/<script\b[^>]*\bsrc\s*=\s*["']?(?!https?:)[^"'\s>]+["']?[^>]*>\s*<\/script>/gi, "");
  html = html.replace(
    /<link\b[^>]*\brel\s*=\s*["']?(?:stylesheet|modulepreload|preload)["']?[^>]*>/gi,
    (m) => /\bhref\s*=\s*["']?https?:/i.test(m) ? m : ""
  );
  if (/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy/i.test(html) && cfg.csp) {
    w("template already has a CSP <meta>; it is replaced by the generated one");
    html = html.replace(/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, "");
  }
  const assetTag = (x) => `<script type="application/wfe-asset" id="a:${escAttr(x.id)}" data-mime="${escAttr(x.mime)}">${x.b64}</script>
`;
  const prio0 = assets.filter((x) => x.prio <= 0);
  const rest = assets.filter((x) => x.prio > 0);
  const bundleTag = `<script>${js}</script>
`;
  let body = `<script type="application/wfe-manifest">${manifest}</script>
`;
  for (const x of prio0) body += assetTag(x);
  if (bakeJs) body += `<script type="${BAKE_SCRIPT_TYPE}" id="${BAKE_SCRIPT_ID}">${bakeJs}</script>
`;
  body += bundleTag;
  for (const x of rest) body += assetTag(x);
  body += licenseBlock;
  html = inject(html, body, "body");
  let head = "";
  if (cfg.csp) {
    const policy = typeof cfg.csp === "string" ? cfg.csp : defaultCsp(inlineScripts(html));
    if (/\son[a-z]+\s*=\s*["']/i.test(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ""))) {
      w("template has inline event handler attributes (onclick=\u2026); the CSP blocks them");
    }
    head += `<meta http-equiv="Content-Security-Policy" content="${escAttr(policy)}">
`;
  }
  if (style) head += `<style>${style}</style>
`;
  html = inject(html, head, "head");
  const v = cfg.verify ?? {};
  if (!o.test) {
    const hook = v.noTestHooks === void 0 ? /window\.(qa|QA|game)\s*=/ : v.noTestHooks;
    if (hook && hook.test(js)) errors.push(`test hook found in release bundle (${hook})`);
    if (/__wfe\s*=/.test(js)) errors.push("QA probe (window.__wfe) found in release bundle: __TEST__ define not applied?");
  }
  if (v.noExternalUrls !== false) checkUrls(html, js, style, v.allowUrls ?? [], errors, w);
  if (v.roundTrip !== false && !o.fast) roundTrip(html, assets, errors);
  const htmlBytes = Buffer.byteLength(html, "utf8");
  const jsBytes = Buffer.byteLength(js, "utf8");
  const bakeBytes = Buffer.byteLength(bakeJs, "utf8");
  const prio0Bytes = prio0.reduce((s, x) => s + x.bytes.length, 0);
  const assetBytes = assets.reduce((s, x) => s + x.bytes.length, 0);
  const b = cfg.budgets ?? {};
  const over = (name, val, max) => {
    if (max !== void 0 && val > max) {
      const m = `budget "${name}" exceeded: ${fmtBytes(val)} > ${fmtBytes(max)}`;
      if (o.test || o.fast) w(m);
      else errors.push(m);
    }
  };
  over("html", htmlBytes, b.html);
  over("js", jsBytes, b.js);
  over("assetsPrio0", prio0Bytes, b.assetsPrio0);
  over("bake", bakeBytes, b.bake);
  const outFile = r(o.out ?? (o.test ? cfg.testOut ?? "work/test.html" : cfg.out));
  const digest = sha256(html);
  if (!errors.length || o.test) {
    ensureDir(outFile);
    fs3.writeFileSync(outFile, html);
  }
  log(`
wfe build ${cfg.id} ${o.test ? "(test)" : ""}${o.fast ? "(fast)" : ""} \u2192 ${path3.relative(process.cwd(), outFile)}`);
  log(`  html        ${fmtBytes(htmlBytes).padStart(10)}`);
  log(`  js          ${fmtBytes(jsBytes).padStart(10)}${b.js ? `  / ${fmtBytes(b.js)}` : ""}`);
  if (bakeJs) log(`  bake        ${fmtBytes(bakeBytes).padStart(10)}`);
  log(`  css+fonts   ${fmtBytes(Buffer.byteLength(style)).padStart(10)}`);
  log(`  assets      ${fmtBytes(assetBytes).padStart(10)}  (${assets.length} files, prio0 ${fmtBytes(prio0Bytes)})`);
  const top = [...assets].sort((x, y) => y.bytes.length - x.bytes.length).slice(0, 8);
  for (const x of top) log(`    ${x.id.padEnd(28)} ${fmtBytes(x.bytes.length).padStart(10)}  p${x.prio}  ${x.mime}`);
  for (const f of fontsReport) log(`  font ${f.family.padEnd(18)} ${fmtBytes(f.bytes).padStart(10)}${f.critical ? "  (critical, inline)" : ""}`);
  log(`  build ${buildHash}  sha256 ${digest}`);
  log(`  ${Date.now() - t0} ms, ${warnings.length} warning(s), ${errors.length} error(s)`);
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
      licenses: Buffer.byteLength(licenseBlock)
    },
    assets: assets.map((x) => ({ id: x.id, mime: x.mime, prio: x.prio, bytes: x.bytes.length, sha: x.sha })),
    fonts: fontsReport,
    warnings,
    errors
  };
}
function makeAsset(id, file, mime, prio, bytes, fromFile = true) {
  return { id, file, mime, prio, bytes, sha: sha256(bytes), b64: bytes.toString("base64"), fromFile };
}
function collectAssets(rules, root, errors) {
  const byFile = /* @__PURE__ */ new Map();
  for (const rule of rules) {
    const dir = path3.isAbsolute(rule.dir) ? rule.dir : path3.join(root, rule.dir);
    if (!fs3.existsSync(dir)) {
      errors.push(`asset dir not found: ${rule.dir}`);
      continue;
    }
    let files;
    if (rule.files) {
      files = [];
      for (const f of rule.files) {
        const abs2 = path3.join(dir, f);
        if (fs3.existsSync(abs2)) files.push(abs2);
        else errors.push(`asset not found: ${path3.join(rule.dir, f)}`);
      }
    } else files = walk(dir, !!rule.recursive);
    for (const abs2 of files) {
      const rel = path3.relative(dir, abs2).replace(/\\/g, "/");
      const base = path3.basename(abs2);
      if (rule.match && !rule.match.test(rel)) continue;
      if (rule.prefix && !base.startsWith(rule.prefix)) continue;
      const id = rule.id ? rule.id(rel) : (rule.idPrefix ?? "") + rel.replace(/\.[^./]+$/, "");
      byFile.set(path3.resolve(abs2), { id, rule });
    }
  }
  const out = [];
  const ids = /* @__PURE__ */ new Map();
  for (const [file, { id, rule }] of byFile) {
    const prev = ids.get(id);
    if (prev) {
      errors.push(`duplicate asset id "${id}": ${prev} and ${file}`);
      continue;
    }
    if (!/^[\w\-./:@]+$/.test(id)) {
      errors.push(`asset id "${id}" has unsupported characters (use [A-Za-z0-9_-./:@])`);
      continue;
    }
    ids.set(id, file);
    out.push(makeAsset(id, file, rule.mime ?? mimeOf(file), rule.prio ?? 1, fs3.readFileSync(file)));
  }
  return out;
}
function escapeScript(s) {
  return s.replace(/<\/(script)/gi, "\\x3C/$1").replace(/<!--/g, "\\x3C!--");
}
function escAttr(s) {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
function inject(html, chunk, where) {
  if (!chunk) return html;
  const marker = new RegExp(`<!--\\s*wfe:${where}\\s*-->`, "i");
  if (marker.test(html)) return html.replace(marker, () => chunk);
  const close = new RegExp(`</${where}\\s*>`, "i");
  const m = close.exec(html);
  if (where === "body") {
    const i = html.toLowerCase().lastIndexOf("</body");
    if (i >= 0) return html.slice(0, i) + chunk + html.slice(i);
    return html + chunk;
  }
  if (m) return html.slice(0, m.index) + chunk + html.slice(m.index);
  const body = /<body\b/i.exec(html);
  if (body) return html.slice(0, body.index) + `<head>${chunk}</head>` + html.slice(body.index);
  return chunk + html;
}
function inlineScripts(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1];
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const t = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
    if (t && t !== "module" && t !== "text/javascript" && t !== "application/javascript") continue;
    out.push(m[2]);
  }
  return out;
}
function defaultCsp(scripts) {
  const hashes = [...new Set(scripts.map((s) => `'sha256-${createHash2("sha256").update(s, "utf8").digest("base64")}'`))];
  return [
    "default-src 'none'",
    `script-src ${hashes.join(" ")} 'wasm-unsafe-eval'`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "media-src data: blob:",
    "font-src data: blob:",
    "connect-src data: blob:",
    "worker-src blob:",
    "base-uri 'none'",
    "form-action 'none'"
  ].join("; ");
}
function inlineCssUrls(css, dir) {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, _q, u) => {
    if (/^(data:|blob:|https?:|#)/i.test(u)) return m;
    const file = path3.resolve(dir, u.split(/[?#]/)[0]);
    if (!fs3.existsSync(file)) return m;
    return `url(data:${mimeOf(file)};base64,${fs3.readFileSync(file).toString("base64")})`;
  });
}
function checkUrls(html, js, css, allow, errors, w) {
  const allowed = (u) => URL_ALLOW.some((re) => re.test(u)) || allow.some((a) => typeof a === "string" ? u.startsWith(a) : a.test(u));
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  const attrRe = /<(script|link|img|iframe|source|audio|video|embed|object|track|image|use)\b[^>]*?\b(?:src|href|data|poster|srcset)\s*=\s*["']?(https?:\/\/[^"'\s>]+)/gi;
  for (const m of markup.matchAll(attrRe)) if (!allowed(m[2])) errors.push(`external resource in HTML <${m[1]}>: ${m[2]}`);
  for (const m of css.matchAll(/(?:url\(\s*['"]?|@import\s+['"])(https?:\/\/[^'")\s]+)/gi)) {
    if (!allowed(m[1])) errors.push(`external resource in CSS: ${m[1]}`);
  }
  for (const m of js.matchAll(/\b(?:fetch|import|importScripts|new\s+(?:Worker|SharedWorker|EventSource|WebSocket))\s*\(\s*["'`](https?:\/\/[^"'`]+)/g)) {
    if (!allowed(m[1])) errors.push(`external fetch in bundle: ${m[1]}`);
  }
  const seen = /* @__PURE__ */ new Set();
  for (const m of js.matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) {
    const u = m[0];
    if (allowed(u) || seen.has(u)) continue;
    seen.add(u);
  }
  if (seen.size) w(`bundle mentions ${seen.size} external URL(s) (not loaded at runtime?): ${[...seen].slice(0, 5).join(", ")}${seen.size > 5 ? ", \u2026" : ""}`);
}
function roundTrip(html, assets, errors) {
  const found = /* @__PURE__ */ new Map();
  const re = /<script type="application\/wfe-asset" id="a:([^"]+)" data-mime="[^"]*">([^<]*)<\/script>/g;
  for (const m of html.matchAll(re)) found.set(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&amp;/g, "&"), m[2]);
  for (const x of assets) {
    const b64 = found.get(x.id);
    if (b64 === void 0) {
      errors.push(`round-trip: asset "${x.id}" missing from output`);
      continue;
    }
    const src = x.fromFile ? sha256(fs3.readFileSync(x.file)) : x.sha;
    const got = sha256(Buffer.from(b64, "base64"));
    if (got !== src) errors.push(`round-trip: asset "${x.id}" differs from its source`);
  }
  if (found.size !== assets.length) errors.push(`round-trip: ${found.size} asset blocks in output, expected ${assets.length}`);
  const man = /<script type="application\/wfe-manifest">([^<]*)<\/script>/.exec(html);
  if (!man) errors.push("round-trip: manifest missing");
  else {
    try {
      const m = JSON.parse(man[1]);
      if (Object.keys(m.assets).length !== assets.length) errors.push("round-trip: manifest asset count mismatch");
    } catch {
      errors.push("round-trip: manifest is not valid JSON");
    }
  }
}
var DEFAULT_TARGET, URL_ALLOW;
var init_build = __esm({
  "cli/build.ts"() {
    "use strict";
    init_bakeProtocol();
    init_subset();
    init_util();
    DEFAULT_TARGET = ["chrome113", "safari17", "firefox121"];
    URL_ALLOW = [
      /^https?:\/\/www\.w3\.org\//,
      /^https?:\/\/ns\.adobe\.com\//,
      /^https?:\/\/purl\.org\//,
      /^https?:\/\/(www\.)?schemas\.(xmlsoap|microsoft)\./
    ];
  }
});

// cli/android.ts
var android_exports = {};
__export(android_exports, {
  runAndroid: () => runAndroid
});
import fs4 from "node:fs";
import os2 from "node:os";
import path4 from "node:path";
import { execFileSync as execFileSync2 } from "node:child_process";
function escapeXml(s) {
  return s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}
async function runAndroid(args) {
  const id = flagStr(args, "id");
  if (!id || !/^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)+$/.test(id)) throw new CliError("Expected --id com.example.game");
  for (const option of ["in", "out", "name", "version-code", "version", "icon", "config", "runtime"]) {
    if (args.flags[option] === true || args.flags[option] === "") throw new CliError("Expected a value for --" + option);
  }
  const runtime = flagStr(args, "runtime", "webview");
  if (runtime !== "webview" && runtime !== "chrome") throw new CliError("Expected --runtime webview or chrome");
  const chrome = runtime === "chrome";
  const code = flagStr(args, "version-code", "1");
  if (!/^[1-9]\d*$/.test(code) || Number(code) > 21e8) throw new CliError("Invalid --version-code");
  const label = flagStr(args, "name", id.split(".").pop());
  const version = flagStr(args, "version", "1.0");
  const output = path4.resolve(flagStr(args, "out", id + ".apk"));
  if (!/\.apk$/i.test(output)) throw new CliError("--out must end in .apk");
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) throw new CliError("Set ANDROID_HOME to the Android SDK directory");
  const platform = path4.resolve(sdk, "platforms", "android-" + api, "android.jar");
  const builds = path4.resolve(sdk, "build-tools");
  const rev = fs4.existsSync(builds) && fs4.readdirSync(builds).filter((x) => /^\d+\.\d+\.\d+$/.test(x) && parseInt(x) >= api).sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
  if (!rev || !fs4.existsSync(platform)) throw new CliError("Install SDK Platform 35 and Android Build Tools 35+");
  const tools = path4.join(builds, rev);
  const jdk = process.env.JAVA_HOME ? path4.resolve(process.env.JAVA_HOME, "bin") : "";
  const key = process.env.WFE_KEYSTORE;
  if (!key || !fs4.existsSync(key) || !process.env.WFE_STORE_PASSWORD) {
    throw new CliError("Set WFE_KEYSTORE and WFE_STORE_PASSWORD for APK signing");
  }
  const icon = flagStr(args, "icon");
  if (icon && !/\.(png|xml)$/i.test(icon)) throw new CliError("Expected a PNG or Android vector drawable");
  const input = flagStr(args, "in") ?? (await runBuild({ _: [], flags: { config: args.flags.config } })).out;
  if (!/\.html?$/i.test(input) || !fs4.existsSync(input)) throw new CliError("Expected an offline HTML file");
  const dir = fs4.mkdtempSync(path4.join(os2.tmpdir(), "wfe-android-"));
  const run = (bin, ...params) => {
    const exe = bin + (process.platform === "win32" ? ".exe" : "");
    execFileSync2(exe, params, { cwd: dir, stdio: "inherit", windowsHide: true });
  };
  const java = path4.join(jdk, "java");
  const signer = path4.join(tools, "lib", "apksigner.jar");
  try {
    fs4.mkdirSync(path4.join(dir, "assets"));
    fs4.copyFileSync(input, path4.join(dir, "assets/index.html"));
    fs4.copyFileSync(new URL("./GameActivity.java", import.meta.url), path4.join(dir, "GameActivity.java"));
    if (chrome) fs4.copyFileSync(new URL("./ChromeActivity.java", import.meta.url), path4.join(dir, "ChromeActivity.java"));
    if (icon) {
      fs4.mkdirSync(path4.join(dir, "res/drawable"), { recursive: true });
      fs4.copyFileSync(icon, path4.join(dir, "res/drawable/icon" + path4.extname(icon).toLowerCase()));
      run(path4.join(tools, "aapt2"), "compile", "--dir", "res", "-o", "resources.zip");
    }
    fs4.writeFileSync(path4.join(dir, "AndroidManifest.xml"), `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
      package="${id}" android:versionCode="${code}" android:versionName="${escapeXml(version)}">
      <uses-sdk android:minSdkVersion="${min}" android:targetSdkVersion="${api}"/>
      ${chrome ? '<uses-permission android:name="android.permission.INTERNET"/><uses-feature android:name="android.hardware.vulkan.level" android:required="false"/>' : ""}
      <uses-feature android:glEsVersion="0x00030000" android:required="true"/>
      <application android:label="${escapeXml(label)}" android:hardwareAccelerated="true" ${icon ? 'android:icon="@drawable/icon"' : ""}
        android:allowBackup="false" android:theme="@android:style/Theme.Material.NoActionBar.Fullscreen">
        ${chrome ? '<activity android:name="dev.wfe.GameActivity" android:screenOrientation="sensorLandscape" android:configChanges="orientation|screenSize|keyboardHidden|smallestScreenSize" android:exported="false"/>' : ""}
        <activity android:name="dev.wfe.${chrome ? "ChromeActivity" : "GameActivity"}" android:screenOrientation="sensorLandscape"
          android:exported="true" android:configChanges="orientation|screenSize|keyboardHidden|smallestScreenSize">
          <intent-filter>
            <action android:name="android.intent.action.MAIN"/>
            <category android:name="android.intent.category.LAUNCHER"/>
          </intent-filter>
        </activity>
      </application>
    </manifest>`);
    run(
      path4.join(tools, "aapt2"),
      "link",
      "-I",
      platform,
      "--manifest",
      "AndroidManifest.xml",
      "-A",
      "assets",
      "-o",
      "raw.apk",
      ...icon ? ["resources.zip"] : []
    );
    run(path4.join(jdk, "javac"), "-source", "8", "-target", "8", "-bootclasspath", platform, "-d", "classes", "GameActivity.java", ...chrome ? ["ChromeActivity.java"] : []);
    run(path4.join(jdk, "jar"), "cf", "activity.jar", "-C", "classes", ".");
    run(java, "-cp", path4.join(tools, "lib/d8.jar"), "com.android.tools.r8.D8", "--lib", platform, "--min-api", String(min), "activity.jar");
    run(path4.join(jdk, "jar"), "uf", "raw.apk", "classes.dex");
    run(path4.join(tools, "zipalign"), "-f", "4", "raw.apk", "aligned.apk");
    run(
      java,
      "-jar",
      signer,
      "sign",
      "--ks",
      path4.resolve(key),
      "--ks-pass",
      "env:WFE_STORE_PASSWORD",
      ...process.env.WFE_KEY_ALIAS ? ["--ks-key-alias", process.env.WFE_KEY_ALIAS] : [],
      ...process.env.WFE_KEY_PASSWORD ? ["--key-pass", "env:WFE_KEY_PASSWORD"] : [],
      "--out",
      "signed.apk",
      "aligned.apk"
    );
    run(java, "-jar", signer, "verify", "signed.apk");
    fs4.mkdirSync(path4.dirname(output), { recursive: true });
    fs4.copyFileSync(path4.join(dir, "signed.apk"), output);
    log("Signed and verified " + output);
  } finally {
    fs4.rmSync(dir, { recursive: true, force: true });
  }
}
var api, min;
var init_android = __esm({
  "cli/android.ts"() {
    "use strict";
    init_util();
    init_build();
    api = 35;
    min = 26;
  }
});

// cli/pack.ts
var pack_exports = {};
__export(pack_exports, {
  runPack: () => runPack
});
import { execFileSync as execFileSync3 } from "node:child_process";
import fs5 from "node:fs";
import os3 from "node:os";
import path5 from "node:path";
async function runPack(a) {
  const cfg = await loadConfig(flagStr(a, "config"));
  const pack = cfg.pack;
  if (!pack) {
    log('no "pack" block in config');
    return;
  }
  const root = cfg.root ?? process.cwd();
  const force = flagBool(a, "force");
  const only = flagStr(a, "only");
  const credits = [];
  const ctx = { root, force, cache: path5.resolve(root, pack.cache ?? "work/haven"), credits, ktx2: pack.ktx2 || false };
  if (!only || only === "surfaces") for (const s of pack.surfaces ?? []) await packImage(ctx, s, 1024);
  if (!only || only === "art") for (const s of pack.art ?? []) await packImage(ctx, s, 2048);
  if (!only || only === "props") for (const p of pack.props ?? []) await packProp(ctx, p);
  writeCredits(ctx, pack);
}
function abs(ctx, p) {
  return path5.isAbsolute(p) ? p : path5.join(ctx.root, p);
}
function upToDate(ctx, src, out) {
  if (ctx.force || !fs5.existsSync(out) || !fs5.existsSync(src)) return false;
  return fs5.statSync(out).mtimeMs >= fs5.statSync(src).mtimeMs;
}
async function getJson(url) {
  const res = await fetch(url, { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}
async function download(url, file) {
  if (fs5.existsSync(file)) return;
  const res = await fetch(url, { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  ensureDir(file);
  fs5.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}
async function havenTexture(ctx, id, map = "Diffuse", res = "1k") {
  const dir = path5.join(ctx.cache, id);
  const existing = fs5.existsSync(dir) ? fs5.readdirSync(dir).find((f) => f.startsWith(`${map}_${res}.`)) : void 0;
  if (existing) return path5.join(dir, existing);
  const files = await getJson(`${HAVEN_API}/files/${encodeURIComponent(id)}`);
  const entry = files[map]?.[res];
  if (!entry) throw new Error(`Poly Haven ${id}: no map "${map}" at ${res} (have: ${Object.keys(files).join(", ")})`);
  const fmt = entry.png ? "png" : entry.jpg ? "jpg" : Object.keys(entry)[0];
  const file = path5.join(dir, `${map}_${res}.${fmt}`);
  await download(entry[fmt].url, file);
  return file;
}
async function havenModel(ctx, id, res = "1k") {
  const dir = path5.join(ctx.cache, id, res);
  const gltfFile = path5.join(dir, `${id}.gltf`);
  if (fs5.existsSync(gltfFile)) return gltfFile;
  const files = await getJson(`${HAVEN_API}/files/${encodeURIComponent(id)}`);
  const entry = files.gltf?.[res]?.gltf;
  if (!entry) throw new Error(`Poly Haven ${id}: no glTF at ${res}`);
  for (const [rel, inc] of Object.entries(entry.include ?? {})) await download(inc.url, path5.join(dir, rel));
  await download(entry.url, gltfFile);
  return gltfFile;
}
async function packImage(ctx, s, defSize) {
  const out = abs(ctx, s.out);
  let src;
  let source;
  let license;
  if (s.haven) {
    src = await havenTexture(ctx, s.haven, s.map, s.res);
    source = `Poly Haven "${s.haven}" (${s.map ?? "Diffuse"} ${s.res ?? "1k"}) polyhaven.com/a/${s.haven}`;
    license = "CC0";
  } else if (s.src) {
    src = abs(ctx, s.src);
    source = path5.relative(ctx.root, src).replace(/\\/g, "/");
    license = s.credit ?? "see source";
  } else throw new Error(`pack entry ${s.out}: needs "src" or "haven"`);
  ctx.credits.push({ out: s.out, source: s.credit && s.haven ? `${source} \u2014 ${s.credit}` : source, license });
  if (upToDate(ctx, src, out)) return;
  const sharpMod = await importPeer("sharp", "image packing");
  const sharp = sharpMod.default ?? sharpMod;
  const size = s.size ?? defSize;
  const before = fs5.statSync(src).size;
  ensureDir(out);
  if (ctx.ktx2 && out.endsWith(".ktx2")) {
    const tmp = path5.join(os3.tmpdir(), `wfe-${process.pid}-${path5.basename(out)}.png`);
    await sharp(src).resize(size, size, { fit: "inside", withoutEnlargement: true }).png().toFile(tmp);
    try {
      execFileSync3("toktx", ["--t2", "--encode", ctx.ktx2, "--genmipmap", out, tmp], { stdio: "pipe" });
    } finally {
      fs5.rmSync(tmp, { force: true });
    }
  } else {
    await sharp(src).resize(size, size, { fit: "inside", withoutEnlargement: true }).webp({ quality: s.quality ?? 82, effort: 6 }).toFile(out);
  }
  log(`  image ${s.out.padEnd(36)} ${fmtBytes(before).padStart(10)} \u2192 ${fmtBytes(fs5.statSync(out).size)}`);
}
async function packProp(ctx, p) {
  const out = abs(ctx, p.out);
  let src;
  if (p.haven) {
    src = await havenModel(ctx, p.haven, p.res);
    ctx.credits.push({ out: p.out, source: `Poly Haven "${p.haven}" polyhaven.com/a/${p.haven}`, license: "CC0" });
  } else if (p.src) {
    src = abs(ctx, p.src);
    ctx.credits.push({ out: p.out, source: path5.relative(ctx.root, src).replace(/\\/g, "/"), license: p.credit ?? "see source" });
  } else throw new Error(`pack prop ${p.out}: needs "src" or "haven"`);
  if (upToDate(ctx, src, out)) return;
  const [core, fns, exts, mo, sharpMod] = await Promise.all([
    importPeer("@gltf-transform/core", "GLB packing"),
    importPeer("@gltf-transform/functions", "GLB packing"),
    importPeer("@gltf-transform/extensions", "GLB packing"),
    importPeer("meshoptimizer", "meshopt compression"),
    importPeer("sharp", "texture compression").catch(() => null)
  ]);
  await Promise.all([mo.MeshoptEncoder.ready, mo.MeshoptDecoder.ready, mo.MeshoptSimplifier?.ready]);
  const io = new core.NodeIO().registerExtensions(exts.ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": mo.MeshoptDecoder, "meshopt.encoder": mo.MeshoptEncoder });
  const doc = await io.read(src);
  const steps = [fns.dedup(), fns.prune(), fns.weld()];
  if (p.simplify !== void 0 && p.simplify < 1) {
    steps.push(fns.simplify({ simplifier: mo.MeshoptSimplifier, ratio: p.simplify, error: p.simplifyError ?? 1e-3 }));
  }
  if (sharpMod) {
    const size = p.textureSize ?? 1024;
    steps.push(
      fns.textureCompress({ encoder: sharpMod.default ?? sharpMod, targetFormat: "webp", resize: [size, size], quality: p.quality ?? 82 })
    );
  } else warn(`sharp not installed: ${p.out} keeps its original textures`);
  steps.push(fns.meshopt({ encoder: mo.MeshoptEncoder, level: "medium" }));
  await doc.transform(...steps);
  ensureDir(out);
  await io.write(out, doc);
  log(`  glb   ${p.out.padEnd(36)} ${fmtBytes(dirSize(src)).padStart(10)} \u2192 ${fmtBytes(fs5.statSync(out).size)}`);
}
function dirSize(file) {
  if (file.endsWith(".gltf")) {
    const dir = path5.dirname(file);
    let n = 0;
    for (const f of fs5.readdirSync(dir, { recursive: true })) {
      const p = path5.join(dir, f);
      if (fs5.statSync(p).isFile()) n += fs5.statSync(p).size;
    }
    return n;
  }
  return fs5.statSync(file).size;
}
function writeCredits(ctx, pack) {
  if (!pack.credits || !ctx.credits.length) return;
  const file = abs(ctx, pack.credits);
  const lines = ["# Asset credits", "", "| Output | Source | License |", "|---|---|---|"];
  for (const c of [...ctx.credits].sort((x, y) => x.out < y.out ? -1 : 1)) lines.push(`| ${c.out} | ${c.source} | ${c.license} |`);
  ensureDir(file);
  fs5.writeFileSync(file, lines.join("\n") + "\n");
  log(`  credits \u2192 ${pack.credits} (${ctx.credits.length} entries)`);
}
var HAVEN_API, UA;
var init_pack = __esm({
  "cli/pack.ts"() {
    "use strict";
    init_util();
    HAVEN_API = "https://api.polyhaven.com";
    UA = "wfe-pack/0.1";
  }
});

// cli/serve.ts
var serve_exports = {};
__export(serve_exports, {
  runServe: () => runServe,
  serve: () => serve
});
import fs6 from "node:fs";
import http from "node:http";
import path6 from "node:path";
function serve(o) {
  const root = path6.resolve(o.root);
  const index = o.index ?? "index.html";
  const server = http.createServer((req, res) => {
    let rel;
    try {
      rel = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    } catch {
      res.writeHead(400).end("bad request");
      return;
    }
    if (rel.endsWith("/")) rel += index;
    const file = path6.resolve(root, "." + rel);
    if (file !== root && !file.startsWith(root + path6.sep)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    fs6.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, { "content-type": "text/plain" }).end("not found");
        if (!o.quiet) log(`404 ${rel}`);
        return;
      }
      const headers = {
        "content-type": MIME[path6.extname(file).toLowerCase()] ?? "application/octet-stream",
        "content-length": st.size,
        "cache-control": "no-store"
      };
      if (o.isolate) {
        headers["cross-origin-opener-policy"] = "same-origin";
        headers["cross-origin-embedder-policy"] = "require-corp";
        headers["cross-origin-resource-policy"] = "same-origin";
      }
      res.writeHead(200, headers);
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      fs6.createReadStream(file).pipe(res);
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(o.port ?? 8080, o.host ?? "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : o.port ?? 8080;
      const url = `http://${o.host ?? "127.0.0.1"}:${port}/`;
      resolve({ server, url, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}
async function runServe(a) {
  let target = a._[0];
  if (!target) {
    try {
      const cfg = await loadConfig(flagStr(a, "config"));
      target = path6.resolve(cfg.root ?? ".", cfg.testOut ?? "work/test.html");
    } catch {
      target = ".";
    }
  }
  const abs2 = path6.resolve(target);
  const isFile = fs6.existsSync(abs2) && fs6.statSync(abs2).isFile();
  const root = isFile ? path6.dirname(abs2) : abs2;
  const index = isFile ? path6.basename(abs2) : "index.html";
  const { url } = await serve({
    root,
    index,
    port: flagNum(a, "port", 8080),
    host: flagStr(a, "host", "127.0.0.1"),
    isolate: flagBool(a, "isolate")
  });
  log(`serving ${root} at ${url}${isFile ? ` (/ \u2192 ${index})` : ""}  \u2014 Ctrl+C to stop`);
  await new Promise(() => void 0);
}
var init_serve = __esm({
  "cli/serve.ts"() {
    "use strict";
    init_util();
  }
});

// cli/qa/instrument.ts
function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i];
}
function frameStats(raw2) {
  const f = raw2.frames;
  const sorted = [...f].sort((a, b) => a - b);
  const sum = f.reduce((a, b) => a + b, 0);
  const mean = f.length ? sum / f.length : 0;
  const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const max = (a) => a.reduce((x, y) => y > x ? y : x, 0);
  return {
    frames: f.length,
    fps: round(mean ? 1e3 / mean : 0, 1),
    meanMs: round(mean),
    p50: round(quantile(sorted, 0.5)),
    p95: round(quantile(sorted, 0.95)),
    p99: round(quantile(sorted, 0.99)),
    maxMs: round(sorted[sorted.length - 1] ?? 0),
    hitches: f.filter((x) => x > 33.4).length,
    draws: { mean: round(avg(raw2.draws), 1), max: max(raw2.draws) },
    tris: { mean: Math.round(avg(raw2.tris)), max: max(raw2.tris) },
    longTasks: {
      count: raw2.longTasks.length,
      totalMs: round(raw2.longTasks.reduce((a, t) => a + t.duration, 0), 1),
      maxMs: round(max(raw2.longTasks.map((t) => t.duration)), 1)
    }
  };
}
var INSTRUMENT_SCRIPT, round;
var init_instrument = __esm({
  "cli/qa/instrument.ts"() {
    "use strict";
    INSTRUMENT_SCRIPT = String.raw`(() => {
  if (window.__wfeBench) return;
  var B = window.__wfeBench = {
    backend: 'unknown',
    fBuf: null, dBuf: null, tBuf: null, n: 0, longTasks: [], bootLongTasks: [],
    curDraws: 0, curTris: 0, drawFrames: 0, firstDrawAt: -1,
    lost: 0, restored: 0, contexts: [], gpuDevices: [], audioCtx: [], errors: [], csp: [], recording: false, max: 100000
  };
  function prims(mode, count, inst) {
    inst = inst || 1;
    if (mode === 4) return Math.floor(count / 3) * inst;
    if (mode === 5 || mode === 6) return Math.max(0, count - 2) * inst;
    return 0;
  }
  function wrap(obj, name, pre) {
    var orig = obj && obj[name];
    if (typeof orig !== 'function' || orig.__wfe) return;
    var w = function () { pre.apply(this, arguments); return orig.apply(this, arguments); };
    w.__wfe = true;
    obj[name] = w;
  }

  // 1. WebGPU draw & device instrumentation
  if (window.GPURenderPassEncoder) {
    var gp = window.GPURenderPassEncoder.prototype;
    wrap(gp, 'draw', function (vc, ic) {
      B.backend = 'webgpu';
      B.curDraws++;
      B.curTris += Math.floor((vc || 0) / 3) * (ic || 1);
    });
    wrap(gp, 'drawIndexed', function (ic, inst) {
      B.backend = 'webgpu';
      B.curDraws++;
      B.curTris += Math.floor((ic || 0) / 3) * (inst || 1);
    });
    wrap(gp, 'drawIndirect', function () { B.backend = 'webgpu'; B.curDraws++; });
    wrap(gp, 'drawIndexedIndirect', function () { B.backend = 'webgpu'; B.curDraws++; });
  }
  if (window.GPURenderBundleEncoder) {
    var gbp = window.GPURenderBundleEncoder.prototype;
    wrap(gbp, 'draw', function (vc, ic) {
      B.backend = 'webgpu';
      B.curDraws++;
      B.curTris += Math.floor((vc || 0) / 3) * (ic || 1);
    });
    wrap(gbp, 'drawIndexed', function (ic, inst) {
      B.backend = 'webgpu';
      B.curDraws++;
      B.curTris += Math.floor((ic || 0) / 3) * (inst || 1);
    });
  }
  if (window.GPUAdapter && window.GPUAdapter.prototype && window.GPUAdapter.prototype.requestDevice) {
    var origReqDev = window.GPUAdapter.prototype.requestDevice;
    window.GPUAdapter.prototype.requestDevice = function () {
      return origReqDev.apply(this, arguments).then(function (dev) {
        if (dev && B.gpuDevices.indexOf(dev) < 0) {
          B.gpuDevices.push(dev);
          B.backend = 'webgpu';
        }
        return dev;
      });
    };
  }

  // 2. WebGL2 fallback draw instrumentation
  [window.WebGL2RenderingContext, window.WebGLRenderingContext].forEach(function (C) {
    if (!C) return;
    var p = C.prototype;
    wrap(p, 'drawArrays', function (m, f, c) { if (B.backend === 'unknown') B.backend = 'webgl2'; B.curDraws++; B.curTris += prims(m, c); });
    wrap(p, 'drawElements', function (m, c) { if (B.backend === 'unknown') B.backend = 'webgl2'; B.curDraws++; B.curTris += prims(m, c); });
    wrap(p, 'drawArraysInstanced', function (m, f, c, i) { if (B.backend === 'unknown') B.backend = 'webgl2'; B.curDraws++; B.curTris += prims(m, c, i); });
    wrap(p, 'drawElementsInstanced', function (m, c, t, o, i) { if (B.backend === 'unknown') B.backend = 'webgl2'; B.curDraws++; B.curTris += prims(m, c, i); });
    wrap(p, 'drawRangeElements', function (m, s, e, c) { if (B.backend === 'unknown') B.backend = 'webgl2'; B.curDraws++; B.curTris += prims(m, c); });
    var ge = p.getExtension;
    p.getExtension = function (name) {
      var ext = ge.apply(this, arguments);
      if (ext && /multi_draw/i.test(String(name)) && !ext.__wfe) {
        ext.__wfe = true;
        wrap(ext, 'multiDrawArraysWEBGL', function (m, f, fo, c, co, n) {
          B.curDraws += n; for (var k = 0; k < n; k++) B.curTris += prims(m, c[co + k]);
        });
        wrap(ext, 'multiDrawElementsWEBGL', function (m, c, co, t, o, oo, n) {
          B.curDraws += n; for (var k = 0; k < n; k++) B.curTris += prims(m, c[co + k]);
        });
        wrap(ext, 'multiDrawArraysInstancedWEBGL', function (m, f, fo, c, co, ic, ico, n) {
          B.curDraws += n; for (var k = 0; k < n; k++) B.curTris += prims(m, c[co + k], ic[ico + k]);
        });
        wrap(ext, 'multiDrawElementsInstancedWEBGL', function (m, c, co, t, o, oo, ic, ico, n) {
          B.curDraws += n; for (var k = 0; k < n; k++) B.curTris += prims(m, c[co + k], ic[ico + k]);
        });
      }
      return ext;
    };
  });
  function capture(canvas, ctx, type) {
    if (!ctx) return;
    if (/webgpu/i.test(type)) {
      B.backend = 'webgpu';
      if (B.contexts.indexOf(ctx) < 0) B.contexts.push(ctx);
      return;
    }
    if (!/webgl/i.test(type) || B.contexts.indexOf(ctx) >= 0) return;
    if (B.backend === 'unknown') B.backend = 'webgl2';
    B.contexts.push(ctx);
    if (canvas.addEventListener) {
      canvas.addEventListener('webglcontextlost', function () { B.lost++; });
      canvas.addEventListener('webglcontextrestored', function () { B.restored++; });
    }
  }
  [window.HTMLCanvasElement, window.OffscreenCanvas].forEach(function (C) {
    if (!C) return;
    var gc = C.prototype.getContext;
    C.prototype.getContext = function (type) {
      var ctx = gc.apply(this, arguments);
      capture(this, ctx, String(type));
      return ctx;
    };
  });
  var raf = window.requestAnimationFrame.bind(window), last = 0;
  function tick(t) {
    if (B.curDraws > 0) {
      B.drawFrames++;
      if (B.firstDrawAt < 0) B.firstDrawAt = performance.now();
    }
    if (B.recording && last && B.n < B.fBuf.length) {
      B.fBuf[B.n] = t - last; B.dBuf[B.n] = B.curDraws; B.tBuf[B.n] = B.curTris; B.n++;
    }
    B.curDraws = 0; B.curTris = 0; last = t;
    raf(tick);
  }
  raf(tick);
  try {
    new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (e) {
        var rec = { start: e.startTime, duration: e.duration };
        (B.recording ? B.longTasks : B.bootLongTasks).push(rec);
      });
    }).observe({ type: 'longtask', buffered: true });
  } catch (e) {}
  ['AudioContext', 'webkitAudioContext'].forEach(function (n) {
    var AC = window[n];
    if (!AC) return;
    var Sub = function () { var c = new (Function.prototype.bind.apply(AC, [null].concat([].slice.call(arguments))))(); B.audioCtx.push(c); return c; };
    Sub.prototype = AC.prototype;
    try { Object.defineProperty(window, n, { value: Sub, configurable: true, writable: true }); } catch (e) {}
  });
  window.addEventListener('error', function (e) { B.errors.push(String(e.message || e.error || e)); });
  window.addEventListener('unhandledrejection', function (e) { B.errors.push('unhandledrejection: ' + String(e.reason && (e.reason.stack || e.reason.message) || e.reason)); });
  document.addEventListener('securitypolicyviolation', function (e) { B.csp.push(e.violatedDirective + ' ' + e.blockedURI); });
  B.start = function (cap) {
    cap = Math.max(1, Math.min(B.max, cap || 20000));
    B.fBuf = new Float64Array(cap); B.dBuf = new Uint32Array(cap); B.tBuf = new Float64Array(cap);
    B.n = 0; B.longTasks = []; last = 0; B.recording = true;
  };
  Object.defineProperty(B, 'recorded', { get: function () { return B.n; } });
  B.stop = function () { B.recording = false; return B.raw(); };
  B.raw = function () {
    var n = B.n, sl = function (a) { return a ? Array.prototype.slice.call(a.subarray(0, n)) : []; };
    return { backend: B.backend, frames: sl(B.fBuf), draws: sl(B.dBuf), tris: sl(B.tBuf), longTasks: B.longTasks, drawFrames: B.drawFrames,
      firstDrawAt: B.firstDrawAt, lost: B.lost, restored: B.restored,
      audio: B.audioCtx.map(function (c) { return c.state; }), errors: B.errors.slice(), csp: B.csp.slice(),
      contexts: B.contexts.length };
  };
  B.exts = [];
  B.lose = function () {
    if (B.backend === 'webgpu') {
      var cg = window.__wfe && window.__wfe.engine && window.__wfe.engine.contextGuard;
      if (cg && typeof cg.notifyLost === 'function') {
        B.lost++;
        cg.notifyLost({ api: 'WebGPU', reason: 'qa-simulated' });
        return 1;
      }
      return B.gpuDevices.length;
    }
    B.exts = B.contexts.map(function (c) { return c && c.getExtension ? c.getExtension('WEBGL_lose_context') : null; }).filter(Boolean);
    B.exts.forEach(function (e) { e.loseContext(); });
    return B.exts.length;
  };
  B.restore = function () {
    if (B.backend === 'webgpu') {
      var cg = window.__wfe && window.__wfe.engine && window.__wfe.engine.contextGuard;
      if (cg && typeof cg.notifyRestored === 'function') {
        B.restored++;
        cg.notifyRestored();
        return 1;
      }
      return 0;
    }
    B.exts.forEach(function (e) { e.restoreContext(); });
    return B.exts.length;
  };
})();`;
    round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
  }
});

// cli/qa/browser.ts
import fs7 from "node:fs";
import path7 from "node:path";
import { pathToFileURL as pathToFileURL2 } from "node:url";
async function launch(o = {}) {
  const mod = await importPeer("playwright-core", "wfe qa");
  const chromium = mod.chromium ?? mod.default?.chromium;
  const args = [...COMMON_ARGS, ...RIG_ARGS[o.rig ?? "gpu"], ...o.args ?? []];
  const headless = o.headless ?? true;
  const exe = o.executable ?? process.env.WFE_CHROME ?? process.env.CHROME_PATH;
  if (exe) return chromium.launch({ executablePath: exe, headless, args });
  const errors = [];
  for (const channel of ["chrome", "msedge", void 0]) {
    try {
      return await chromium.launch({ channel, headless, args });
    } catch (err) {
      errors.push(`${channel ?? "bundled"}: ${err.message.split("\n")[0]}`);
    }
  }
  throw new Error(`could not launch Chromium (pass --browser <path> or set WFE_CHROME):
  ${errors.join("\n  ")}`);
}
function launchFromArgs(a, extra = {}) {
  return launch({
    rig: flagStr(a, "rig") ?? "gpu",
    headless: !flagBool(a, "headful"),
    executable: flagStr(a, "browser"),
    ...extra
  });
}
async function resolveTarget(a) {
  let t = a._[0];
  if (!t) {
    const cfg = await loadConfig(flagStr(a, "config"));
    t = path7.resolve(cfg.root ?? ".", cfg.testOut ?? "work/test.html");
  }
  if (/^(https?|file):/i.test(t)) return t;
  const abs2 = path7.resolve(t);
  if (!fs7.existsSync(abs2)) throw new Error(`target not found: ${t}`);
  return pathToFileURL2(abs2).href;
}
async function newPage(browser, a) {
  const context = await browser.newContext({
    viewport: { width: flagNum(a, "width", 1280), height: flagNum(a, "height", 720) },
    deviceScaleFactor: flagNum(a, "dpr", 1)
  });
  await context.addInitScript({ content: NO_POINTER_LOCK_SCRIPT });
  await context.addInitScript({ content: INSTRUMENT_SCRIPT });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  return { context, page, consoleErrors };
}
async function waitReady(page, expr, timeoutMs) {
  const src = `(() => { try { return !!(${expr ?? DEFAULT_READY}) } catch (e) { return false } })()`;
  const deadline = Date.now() + timeoutMs;
  for (; ; ) {
    const ok = await page.evaluate(src).catch(() => false);
    if (ok) return;
    if (Date.now() > deadline) throw new Error(`timed out after ${timeoutMs} ms waiting for: ${expr ?? DEFAULT_READY}`);
    await sleep(100);
  }
}
async function runSetup(page, setup) {
  if (!setup) return;
  await page.evaluate(`(async () => { ${setup.includes("return") || setup.includes(";") ? setup : `return (${setup})`} })()`);
}
async function raw(page) {
  return page.evaluate(() => window.__wfeBench.raw());
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function writeJson(file, data) {
  fs7.mkdirSync(path7.dirname(path7.resolve(file)), { recursive: true });
  fs7.writeFileSync(file, JSON.stringify(data, null, 2));
}
var COMMON_ARGS, RIG_ARGS, NO_POINTER_LOCK_SCRIPT, DEFAULT_READY;
var init_browser = __esm({
  "cli/qa/browser.ts"() {
    "use strict";
    init_util();
    init_instrument();
    COMMON_ARGS = [
      "--autoplay-policy=no-user-gesture-required",
      "--mute-audio",
      "--enable-precise-memory-info",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      "--ignore-gpu-blocklist"
    ];
    RIG_ARGS = {
      gpu: ["--enable-gpu", "--enable-gpu-rasterization", "--enable-unsafe-webgpu"],
      swiftshader: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    };
    NO_POINTER_LOCK_SCRIPT = `(() => {
  try {
    Element.prototype.requestPointerLock = function () {
      return Promise.reject(new DOMException('Pointer lock disabled in automated test', 'NotAllowedError'));
    };
    Element.prototype.requestFullscreen = function () {
      return Promise.reject(new DOMException('Fullscreen disabled in automated test', 'NotAllowedError'));
    };
    if ('webkitRequestFullscreen' in Element.prototype) {
      Element.prototype.webkitRequestFullscreen = function () {};
    }
  } catch {}
})();`;
    DEFAULT_READY = "(window.__wfe && window.__wfe.ready) || (window.__wfeBench && window.__wfeBench.drawFrames > 30)";
  }
});

// cli/qa/bench.ts
var bench_exports = {};
__export(bench_exports, {
  runBench: () => runBench
});
import fs8 from "node:fs";
import path8 from "node:path";
async function runBench(a) {
  const target = await resolveTarget(a);
  const scenesFile = flagStr(a, "scenes");
  let scenes = [{ name: "default" }];
  let baseUrl = target;
  if (scenesFile) {
    const j = JSON.parse(fs8.readFileSync(scenesFile, "utf8"));
    if (Array.isArray(j)) scenes = j;
    else {
      scenes = j.scenes;
      if (j.url && !a._[0]) baseUrl = j.url;
    }
  }
  const frames = flagNum(a, "frames", 600);
  const warmup = flagNum(a, "warmup", 120);
  const timeout = flagNum(a, "timeout", 90) * 1e3;
  const shots = flagStr(a, "shots");
  const out = flagStr(a, "out", "qa/bench.json");
  const rig = flagStr(a, "rig", "gpu");
  const browser = await launchFromArgs(a);
  const report = {
    meta: { date: (/* @__PURE__ */ new Date()).toISOString(), rig, target: baseUrl, frames, userAgent: "", gpu: "" },
    scenes: {}
  };
  try {
    for (const sc of scenes) {
      log(`bench: ${sc.name}`);
      const { context, page, consoleErrors } = await newPage(browser, a);
      const cdp = await context.newCDPSession(page);
      await cdp.send("HeapProfiler.enable");
      const t0 = Date.now();
      await page.goto(sc.url ?? baseUrl, { waitUntil: "commit", timeout });
      await waitReady(page, sc.ready ?? flagStr(a, "ready"), timeout);
      const readyMs = Date.now() - t0;
      if (!report.meta.userAgent) {
        report.meta.userAgent = await page.evaluate(() => navigator.userAgent);
        report.meta.gpu = await page.evaluate(() => {
          const c = document.createElement("canvas").getContext("webgl2");
          const ext = c?.getExtension("WEBGL_debug_renderer_info");
          return c && ext ? String(c.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
        });
      }
      await runSetup(page, sc.setup);
      await waitFrames(page, sc.warmup ?? warmup, timeout);
      const boot = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        const marks = {};
        for (const m of performance.getEntriesByType("mark")) if (m.name.startsWith("wfe:")) marks[m.name.slice(4)] = Math.round(m.startTime);
        const B = window.__wfeBench;
        const lt = B.bootLongTasks;
        return {
          domContentLoadedMs: Math.round(nav?.domContentLoadedEventEnd ?? 0),
          loadMs: Math.round(nav?.loadEventEnd ?? 0),
          firstDrawMs: Math.round(B.firstDrawAt),
          marks,
          longTasks: {
            count: lt.length,
            totalMs: Math.round(lt.reduce((s, t) => s + t.duration, 0)),
            maxMs: Math.round(lt.reduce((s, t) => Math.max(s, t.duration), 0))
          }
        };
      });
      await cdp.send("HeapProfiler.collectGarbage");
      await sleep(100);
      const heapStart = (await cdp.send("Runtime.getHeapUsage")).usedSize;
      const tStart = Date.now();
      const want = sc.frames ?? frames;
      await page.evaluate((n) => window.__wfeBench.start(n), want);
      await waitRecorded(page, want, timeout);
      const r = await page.evaluate(() => window.__wfeBench.stop());
      const heapEnd = (await cdp.send("Runtime.getHeapUsage")).usedSize;
      const dur = (Date.now() - tStart) / 1e3;
      await cdp.send("HeapProfiler.collectGarbage");
      await sleep(100);
      const heapGc = (await cdp.send("Runtime.getHeapUsage")).usedSize;
      const probe = await page.evaluate(() => {
        const w = window.__wfe;
        return { renderer: w?.renderer ?? null, assets: w?.assets ?? null };
      });
      const all = await raw(page);
      const res = {
        name: sc.name,
        backend: r.backend,
        ...frameStats(r),
        boot: { ...boot, readyMs },
        heapMB: Math.round(heapGc / 1048576 * 100) / 100,
        // Retained growth between two forced GCs (leaks) vs. raw allocation pressure (minor-GC driver).
        heapSlopeKBs: Math.round((heapGc - heapStart) / 1024 / Math.max(1e-3, dur) * 10) / 10,
        allocRateKBs: Math.round((heapEnd - heapStart) / 1024 / Math.max(1e-3, dur) * 10) / 10,
        renderer: probe.renderer,
        assets: probe.assets,
        contextLost: all.lost,
        errors: [...all.errors, ...consoleErrors].slice(0, 50)
      };
      report.scenes[sc.name] = res;
      log(
        `  [${res.backend}] fps ${res.fps}  p50 ${res.p50}  p95 ${res.p95}  p99 ${res.p99}  max ${res.maxMs} ms  hitches ${res.hitches}  draws ${res.draws.mean}  tris ${res.tris.mean}  heap ${res.heapMB} MB (slope ${res.heapSlopeKBs} KB/s, alloc ${res.allocRateKBs} KB/s)  long ${res.longTasks.count}`
      );
      if (shots) {
        fs8.mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: path8.join(shots, `${sc.name.replace(/[^\w-]+/g, "_")}.png`) });
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  writeJson(out, report);
  log(`bench \u2192 ${out}`);
  return report;
}
async function waitFrames(page, n, timeout) {
  if (n <= 0) return;
  const start = await page.evaluate(() => window.__wfeBench.drawFrames);
  await page.waitForFunction(
    ([s, k]) => window.__wfeBench.drawFrames >= s + k,
    [start, n],
    { timeout, polling: 100 }
  );
}
async function waitRecorded(page, n, timeout) {
  await page.evaluate(
    ([k, ms]) => new Promise((resolve, reject) => {
      const B = window.__wfeBench;
      const end = performance.now() + ms;
      const check2 = () => {
        if (B.recorded >= k) resolve();
        else if (performance.now() > end) reject(new Error(`only ${B.recorded}/${k} frames recorded`));
        else setTimeout(check2, 500);
      };
      check2();
    }),
    [n, timeout]
  );
}
var init_bench = __esm({
  "cli/qa/bench.ts"() {
    "use strict";
    init_util();
    init_browser();
    init_instrument();
  }
});

// cli/qa/compare.ts
var compare_exports = {};
__export(compare_exports, {
  DEFAULT_BUDGETS: () => DEFAULT_BUDGETS,
  check: () => check,
  compare: () => compare,
  runCompare: () => runCompare
});
import fs9 from "node:fs";
function get(o, dotted) {
  let cur = o;
  for (const k of dotted.split(".")) {
    if (!cur || typeof cur !== "object") return null;
    cur = cur[k];
  }
  return typeof cur === "number" && Number.isFinite(cur) ? cur : null;
}
function check(base, next, budget) {
  if (next === null) return true;
  if (typeof budget === "number") return next <= budget;
  const m = /^([+-])\s*(\d+(?:\.\d+)?)\s*(%?)$/.exec(budget.trim());
  if (!m) throw new CliError(`bad budget "${budget}"`);
  if (base === null) return true;
  const v = Number(m[2]);
  const rel = m[3] === "%";
  if (m[1] === "+") return next <= (rel ? base * (1 + v / 100) : base + v) + 1e-9;
  return next >= (rel ? base * (1 - v / 100) : base - v) - 1e-9;
}
function compare(base, next, budgets) {
  const rows = [];
  const global = {};
  for (const [k, v] of Object.entries(budgets)) if (k !== "scenes" && (typeof v === "string" || typeof v === "number")) global[k] = v;
  for (const scene of Object.keys(next.scenes)) {
    const b = base.scenes[scene];
    const n = next.scenes[scene];
    const per = { ...global, ...budgets.scenes?.[scene] ?? {} };
    for (const [metric, budget] of Object.entries(per)) {
      const bv = b ? get(b, metric) : null;
      const nv = get(n, metric);
      const ok = check(bv, nv, budget);
      const delta = bv !== null && nv !== null ? bv !== 0 ? `${nv >= bv ? "+" : ""}${((nv - bv) / Math.abs(bv) * 100).toFixed(1)}%` : `${nv - bv}` : "n/a";
      rows.push({ scene, metric, base: bv, next: nv, budget, ok, delta });
    }
  }
  return rows;
}
async function runCompare(a) {
  const [basePath, nextPath] = a._;
  if (!basePath || !nextPath) throw new CliError("usage: wfe qa compare base.json new.json [--budgets file]");
  const base = JSON.parse(fs9.readFileSync(basePath, "utf8"));
  const next = JSON.parse(fs9.readFileSync(nextPath, "utf8"));
  const bf = flagStr(a, "budgets");
  const budgets = bf ? JSON.parse(fs9.readFileSync(bf, "utf8")) : DEFAULT_BUDGETS;
  const rows = compare(base, next, budgets);
  const missing = Object.keys(base.scenes ?? {}).filter((s) => !(s in (next.scenes ?? {})));
  log(`${"scene".padEnd(18)} ${"metric".padEnd(22)} ${"base".padStart(10)} ${"new".padStart(10)} ${"delta".padStart(8)}  budget`);
  for (const r of rows) {
    const mark = r.ok ? "  " : "\u2717 ";
    log(
      `${mark}${r.scene.padEnd(16)} ${r.metric.padEnd(22)} ${String(r.base ?? "-").padStart(10)} ${String(r.next ?? "-").padStart(10)} ${r.delta.padStart(8)}  ${r.budget}`
    );
  }
  for (const s of missing) log(`\u2717 scene "${s}" missing from ${nextPath}`);
  const out = flagStr(a, "out");
  if (out) writeJson(out, { rows, missing });
  const failed = rows.filter((r) => !r.ok);
  if (failed.length || missing.length) {
    throw new CliError(`${failed.length} regression(s)${missing.length ? `, ${missing.length} missing scene(s)` : ""}`);
  }
  log(`ok: ${rows.length} checks within budget`);
  return rows;
}
var DEFAULT_BUDGETS;
var init_compare = __esm({
  "cli/qa/compare.ts"() {
    "use strict";
    init_util();
    init_browser();
    DEFAULT_BUDGETS = {
      p95: "+5%",
      p99: "+10%",
      "draws.mean": "+10%",
      "tris.mean": "+10%",
      heapMB: "+2",
      heapSlopeKBs: "+4",
      "boot.longTasks.maxMs": "+200",
      hitches: "+5",
      fps: "-5%"
    };
  }
});

// cli/qa/offline.ts
var offline_exports = {};
__export(offline_exports, {
  OFFLINE_CSP: () => OFFLINE_CSP,
  runOffline: () => runOffline
});
import fs10 from "node:fs";
import path9 from "node:path";
import { fileURLToPath } from "node:url";
async function runOffline(a) {
  const target = await resolveTarget(a);
  if (!target.startsWith("file:")) throw new CliError("wfe qa offline needs a local HTML file");
  const html = fs10.readFileSync(fileURLToPath(target), "utf8");
  const waitS = flagNum(a, "wait", 8);
  const readyExpr = flagStr(a, "ready");
  const setup = flagStr(a, "setup");
  const browser = await launchFromArgs(a);
  const external = [];
  let res;
  try {
    const { context, page, consoleErrors } = await newPage(browser, a);
    await context.route("**/*", (route) => {
      const u = route.request().url();
      if (/^(https?|wss?|ftp):/i.test(u)) {
        external.push(u);
        return route.abort("blockedbyclient");
      }
      return route.continue();
    });
    const host = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${OFFLINE_CSP}"><style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100vw;height:100vh;display:block}</style></head><body><iframe id="g" sandbox="allow-scripts allow-pointer-lock" allow="autoplay; fullscreen"></iframe></body></html>`;
    await page.setContent(host, { waitUntil: "load" });
    await page.evaluate((doc) => {
      ;
      document.getElementById("g").srcdoc = doc;
    }, html);
    let frame = page.frames().find((f) => f !== page.mainFrame());
    for (let i = 0; !frame && i < 50; i++) {
      await sleep(100);
      frame = page.frames().find((f) => f !== page.mainFrame());
    }
    if (!frame) throw new CliError("game iframe did not attach");
    await frame.waitForLoadState("domcontentloaded", { timeout: 6e4 }).catch(() => void 0);
    const gameFrame = frame;
    if (setup) {
      await sleep(1e3);
      await runSetup(gameFrame, setup).catch((e) => consoleErrors.push(`setup: ${String(e)}`));
    }
    let ready = null;
    const deadline = Date.now() + waitS * 1e3;
    if (readyExpr) {
      ready = await waitReady(gameFrame, readyExpr, waitS * 1e3).then(
        () => true,
        () => false
      );
    }
    await sleep(Math.max(0, deadline - Date.now()));
    const r = await frame.evaluate(() => window.__wfeBench?.raw() ?? null);
    const storage = await frame.evaluate(() => {
      try {
        return window.localStorage ? "available" : "absent";
      } catch (e) {
        return "throws: " + e.name;
      }
    });
    const shot = flagStr(a, "shot");
    if (shot) {
      fs10.mkdirSync(path9.dirname(path9.resolve(shot)), { recursive: true });
      await page.screenshot({ path: shot });
    }
    const errors = [...consoleErrors, ...r?.errors ?? []].filter((e, i, arr) => arr.indexOf(e) === i);
    const csp = r?.csp ?? [];
    const drawFrames = r?.drawFrames ?? 0;
    const needDraw = !flagBool(a, "no-render");
    res = {
      ok: !external.length && !errors.length && !csp.length && (!needDraw || drawFrames > 0) && ready !== false,
      external,
      errors,
      csp,
      drawFrames,
      ready,
      storage
    };
    await context.close();
  } finally {
    await browser.close();
  }
  log(`offline: ${res.ok ? "PASS" : "FAIL"}  frames drawn ${res.drawFrames}  storage ${res.storage}${res.ready === null ? "" : `  ready ${res.ready}`}`);
  for (const u of res.external) log(`  \u2717 network: ${u}`);
  for (const e of res.errors) log(`  \u2717 error: ${e}`);
  for (const c of res.csp) log(`  \u2717 csp: ${c}`);
  const out = flagStr(a, "out");
  if (out) writeJson(out, res);
  if (!res.ok) throw new CliError("offline check failed");
  return res;
}
var OFFLINE_CSP;
var init_offline = __esm({
  "cli/qa/offline.ts"() {
    "use strict";
    init_util();
    init_browser();
    OFFLINE_CSP = [
      "default-src 'none'",
      "script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:",
      "style-src 'unsafe-inline'",
      "img-src data: blob:",
      "media-src data: blob:",
      "font-src data: blob:",
      "connect-src data: blob:",
      "worker-src blob:",
      "frame-src 'self' about: data: blob:"
    ].join("; ");
  }
});

// cli/qa/contextloss.ts
var contextloss_exports = {};
__export(contextloss_exports, {
  pixelDiff: () => pixelDiff,
  runContextLoss: () => runContextLoss
});
import fs11 from "node:fs";
import path10 from "node:path";
async function runContextLoss(a) {
  const target = await resolveTarget(a);
  const timeout = flagNum(a, "timeout", 90) * 1e3;
  const loseMs = flagNum(a, "lose-ms", 1e3);
  const maxResume = flagNum(a, "max-resume-ms", 2e3);
  const maxDiff = flagNum(a, "max-diff", 0.01);
  const settle = flagNum(a, "settle", 2) * 1e3;
  const shots = flagStr(a, "shots");
  const browser = await launchFromArgs(a);
  let res;
  try {
    const { context, page, consoleErrors } = await newPage(browser, a);
    await page.goto(target, { waitUntil: "commit", timeout });
    await waitReady(page, flagStr(a, "ready"), timeout);
    await runSetup(page, flagStr(a, "setup"));
    await sleep(settle);
    await page.evaluate(() => window.__wfeNav = 1);
    const before = await page.screenshot();
    const audioBefore = (await raw(page)).audio;
    const contexts = await page.evaluate(() => window.__wfeBench.lose());
    if (!contexts) throw new CliError("no GPU context/device found for contextloss test");
    await sleep(loseMs);
    const midFrames = await page.evaluate(() => window.__wfeBench.drawFrames);
    await page.evaluate(() => window.__wfeBench.restore());
    const t0 = Date.now();
    let resumeMs = null;
    try {
      await page.waitForFunction(
        (m) => window.__wfeBench.drawFrames >= m + 30,
        midFrames,
        { timeout: Math.max(maxResume * 3, 6e3), polling: 50 }
      );
      resumeMs = Date.now() - t0;
    } catch {
      resumeMs = null;
    }
    await sleep(Math.max(1500, settle / 2));
    const after = await page.screenshot();
    const reloaded = await page.evaluate(() => window.__wfeNav ?? 0) !== 1;
    const r = await raw(page);
    const diff = await pixelDiff(browser, before, after);
    if (shots) {
      fs11.mkdirSync(shots, { recursive: true });
      fs11.writeFileSync(path10.join(shots, "contextloss-before.png"), before);
      fs11.writeFileSync(path10.join(shots, "contextloss-after.png"), after);
    }
    const failures = [];
    if (r.lost < 1) failures.push("device/context lost never fired");
    if (r.restored < 1) failures.push("device/context restored never fired");
    if (reloaded) failures.push("page reloaded instead of recovering");
    if (resumeMs === null) failures.push("render loop did not resume");
    else if (resumeMs > maxResume) failures.push(`resume took ${resumeMs} ms > ${maxResume} ms`);
    audioBefore.forEach((s, i) => {
      if (s === "running" && r.audio[i] !== "running") failures.push(`AudioContext #${i} ${r.audio[i]} after restore`);
    });
    if (diff > maxDiff) failures.push(`golden diff ${(diff * 100).toFixed(2)}% > ${(maxDiff * 100).toFixed(2)}%`);
    const errors = [...consoleErrors, ...r.errors].filter(
      (e, i, arr) => arr.indexOf(e) === i && !/CONTEXT_LOST_WEBGL|context lost/i.test(e)
    );
    if (errors.length) failures.push(`${errors.length} error(s)`);
    res = {
      ok: !failures.length,
      lostEvents: r.lost,
      restoredEvents: r.restored,
      resumeMs,
      audioBefore,
      audioAfter: r.audio,
      diff,
      reloaded,
      errors,
      failures
    };
    await context.close();
  } finally {
    await browser.close();
  }
  log(
    `contextloss: ${res.ok ? "PASS" : "FAIL"}  resume ${res.resumeMs ?? "-"} ms  diff ${(res.diff * 100).toFixed(2)}%  audio ${res.audioBefore.join(",") || "-"} \u2192 ${res.audioAfter.join(",") || "-"}`
  );
  for (const f of res.failures) log(`  \u2717 ${f}`);
  for (const e of res.errors.slice(0, 10)) log(`    ${e}`);
  const out = flagStr(a, "out");
  if (out) writeJson(out, res);
  if (!res.ok) throw new CliError("context-loss check failed");
  return res;
}
async function pixelDiff(browser, a, b) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    return await page.evaluate(
      async ([x, y]) => {
        const load = async (b64) => {
          const bin = atob(b64);
          const u = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
          return createImageBitmap(new Blob([u], { type: "image/png" }));
        };
        const [i1, i2] = await Promise.all([load(x), load(y)]);
        const w = Math.min(i1.width, i2.width);
        const h = Math.min(i1.height, i2.height);
        const c = new OffscreenCanvas(w, h);
        const g = c.getContext("2d");
        g.drawImage(i1, 0, 0);
        const d1 = g.getImageData(0, 0, w, h).data;
        g.clearRect(0, 0, w, h);
        g.drawImage(i2, 0, 0);
        const d2 = g.getImageData(0, 0, w, h).data;
        let bad = 0;
        for (let i = 0; i < d1.length; i += 4) {
          const m = Math.max(Math.abs(d1[i] - d2[i]), Math.abs(d1[i + 1] - d2[i + 1]), Math.abs(d1[i + 2] - d2[i + 2]));
          if (m > 16) bad++;
        }
        return bad / (w * h);
      },
      [a.toString("base64"), b.toString("base64")]
    );
  } finally {
    await ctx.close();
  }
}
var init_contextloss = __esm({
  "cli/qa/contextloss.ts"() {
    "use strict";
    init_util();
    init_browser();
  }
});

// cli/index.ts
init_util();
var HELP = `wfe \u2014 web-fps-engine CLI

Usage:
  wfe build [--test] [--fast]        bundle + embed assets into one offline HTML file
  wfe android --id com.example.game [--in game.html] [--out game.apk] [--runtime webview|chrome]
  wfe subset                         subset configured fonts (or --in/--out for one file)
  wfe pack [--force]                 pack GLB/WebP sources from the config "pack" block
  wfe serve [dir|file] [--port N]    static server for test builds
  wfe qa bench [target]              frame-time / draw / heap benchmark (Playwright)
  wfe qa compare base.json new.json  fail on budget regressions
  wfe qa offline [file]              sandboxed srcdoc offline test
  wfe qa contextloss [target]        WEBGL_lose_context recovery test

Common flags: --config wfe.config.mjs, --browser <chrome path>, --rig gpu|swiftshader, --headful
`;
async function main(argv) {
  const args = parseArgs(argv);
  const cmd = args._.shift();
  try {
    switch (cmd) {
      case "build": {
        const { runBuild: runBuild2 } = await Promise.resolve().then(() => (init_build(), build_exports));
        await runBuild2(args);
        break;
      }
      case "android": {
        await (await Promise.resolve().then(() => (init_android(), android_exports))).runAndroid(args);
        break;
      }
      case "subset": {
        const { runSubset: runSubset2 } = await Promise.resolve().then(() => (init_subset(), subset_exports));
        await runSubset2(args);
        break;
      }
      case "pack": {
        const { runPack: runPack2 } = await Promise.resolve().then(() => (init_pack(), pack_exports));
        await runPack2(args);
        break;
      }
      case "serve": {
        const { runServe: runServe2 } = await Promise.resolve().then(() => (init_serve(), serve_exports));
        await runServe2(args);
        break;
      }
      case "qa": {
        const sub = args._.shift();
        switch (sub) {
          case "bench":
            await (await Promise.resolve().then(() => (init_bench(), bench_exports))).runBench(args);
            break;
          case "compare":
            await (await Promise.resolve().then(() => (init_compare(), compare_exports))).runCompare(args);
            break;
          case "offline":
            await (await Promise.resolve().then(() => (init_offline(), offline_exports))).runOffline(args);
            break;
          case "contextloss":
            await (await Promise.resolve().then(() => (init_contextloss(), contextloss_exports))).runContextLoss(args);
            break;
          default:
            log(`unknown qa command "${sub ?? ""}" (bench | compare | offline | contextloss)`);
            return 2;
        }
        break;
      }
      case void 0:
      case "help":
      case "--help":
      case "-h":
        log(HELP);
        return cmd === void 0 ? 2 : 0;
      case "version":
      case "--version":
        log("web-fps-engine 0.1.0");
        return 0;
      default:
        if (args.flags.help || args.flags.h) {
          log(HELP);
          return 0;
        }
        log(`unknown command "${cmd}"

${HELP}`);
        return 2;
    }
    return 0;
  } catch (err) {
    if (err instanceof CliError) process.stderr.write(`\x1B[31merror\x1B[0m ${err.message}
`);
    else process.stderr.write(`\x1B[31merror\x1B[0m ${err?.stack ?? String(err)}
`);
    return 1;
  }
}
if (process.env.WFE_CLI_NO_RUN !== "1") {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
export {
  main
};
