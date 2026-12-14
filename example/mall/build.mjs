import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const base = path.dirname(fileURLToPath(import.meta.url))
export const root = path.resolve(base, '../..')
export const out = path.resolve(base, 'out')
export const prebuiltWeb = () => null
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
export function save(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, bytes)
}
export function json(file, value) {
  save(file, JSON.stringify(value, null, 2) + '\n')
}
const sourceHash = (file) => {
  const bytes = fs.readFileSync(path.resolve(base, file))
  return sha256(file.endsWith('.z') ? bytes : bytes.toString('utf8').replaceAll('\r\n', '\n'))
}
function revision() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}
export function reference() {
  const inputs = [
    'contract.json',
    'reference.ts',
    'layout.ts',
    'materials.ts',
    'architecture.ts',
    'shops.ts',
    'mall.ts',
    'simulation.ts',
    'audio.ts',
    'art/print.z',
    'art/goods.z',
    '../../src/core/rng.ts',
    '../../src/library/sfx.ts',
    '../../src/runtime/geometry.ts',
    '../../src/runtime/scene.ts',
  ]
  const assets = Object.fromEntries(inputs.map((file) => [file, sourceHash(file)]))
  const physics = JSON.parse(fs.readFileSync(path.resolve(root, 'package.json'))).devDependencies[
    '@dimforge/rapier3d-compat'
  ]
  const spec = { assets, physics }
  return { ...spec, fingerprint: sha256(JSON.stringify(spec)) }
}

export function provenance() {
  const ref = reference()
  const lockPath = path.join(base, 'reference.lock.json')
  const lock = fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : null
  const locked =
    lock?.fingerprint === ref.fingerprint &&
    lock?.physics === ref.physics &&
    Object.keys(ref.assets).every((k) => ref.assets[k] === lock?.assets?.[k])
  const implementation = [
    'benchmark.ts',
    'app.ts',
    'streaming.ts',
    'pages.worker.ts',
    'thermal.ts',
    '../../src/world/SpatialWorld.ts',
    'native/platform.mjs',
    'native/timer.mjs',
    'web.ts',
    'run.mjs',
    'browser.mjs',
    'game.ts',
    'guide.ts',
    'client.ts',
    'dashboard.ts',
    'native/play.mjs',
    'native/package-lock.json',
  ]
  const runtime = '../../src/runtime/'
  for (const file of fs
    .readdirSync(path.join(base, runtime), { recursive: true })
    .map((s) => s.replaceAll('\\', '/'))
    .sort()) {
    if (/\.(ts|wgsl)$/.test(file)) implementation.push(runtime + file)
  }
  return {
    fingerprint: ref.fingerprint,
    locked,
    revision: revision(),
    engine: sha256(JSON.stringify(implementation.map(sourceHash))),
  }
}

export const common = {
  absWorkingDir: base,
  bundle: true,
  mainFields: ['module', 'main'],
  target: 'es2022',
  write: false,
  loader: { '.wgsl': 'text', '.z': 'binary' },
  logLevel: 'silent',
}
export async function pageWorker(node) {
  const res = await build({
    ...common,
    entryPoints: ['pages.worker.ts'],
    format: 'iife',
    minify: true,
    banner: node ? { js: "const parent = require('node:worker_threads').parentPort" } : undefined,
    define: { NODE_WORKER: String(node) },
    platform: node ? 'node' : 'browser',
  })
  return res.outputFiles[0].text
}
export async function bundle() {
  const ref = provenance()
  const app = await build({ ...common, entryPoints: ['app.ts'], format: 'esm', platform: 'node', minify: true })
  const script = app.outputFiles[0].contents
  const hash = sha256(script)
  const file = path.join(out, 'native', 'app.mjs')
  save(file, script)
  return {
    api: await import(pathToFileURL(file).href + '?v=' + hash),
    ...ref,
    hash,
    workerSource: await pageWorker(true),
  }
}
