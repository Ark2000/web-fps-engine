import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { resolve, relative, sep, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const entry = 'build/EchoLab.html'
export const zipName = 'build/EchoLab-Template.zip'
export const prefix = 'EchoLab-Template/'
export const reportFile = 'reports/verification.json'
// Echo Lab builds against the engine at the repository root. Shipped
// packages carry a copy under vendor/web-fps-engine so they stand alone.
export const vendorPath = 'vendor/web-fps-engine'
const vendorPrefix = vendorPath + '/'
const engineItems = ['package.json', 'package-lock.json', 'README.md', 'LICENSE', 'tsconfig.json', 'tsconfig.build.json', 'src', 'test', 'docs', 'cli', 'scripts', 'example/system-ui', 'dist']
export const engineDir = (project = root) =>
  existsSync(resolve(project, vendorPath, 'package.json'))
    ? resolve(project, vendorPath)
    : resolve(project, '../../..')
export async function engineFiles(dir = engineDir()) {
  const names = []
  for (const item of engineItems) {
    const info = await stat(resolve(dir, item)).catch(() => null)
    if (info?.isDirectory()) names.push(...(await files(item, dir)))
    else if (info?.isFile()) names.push(item)
  }
  return names.sort()
}
export const vendorFiles = async () => (await engineFiles()).map((n) => vendorPrefix + n)
const shipped = (project) => engineDir(project) === resolve(project, vendorPath)
const linked = (text) => text.split('"file:../../.."').join('"file:vendor/web-fps-engine"')
// npm records an in-tree engine's dev tools in the lockfile, so resolve the
// shipped layout again instead of editing paths in the checkout's lockfile.
let lockCache
async function shippedLock(project) {
  if (lockCache) return lockCache
  const stage = await mkdtemp(resolve(tmpdir(), 'EchoLab-lock-'))
  try {
    await mkdir(resolve(stage, vendorPath), { recursive: true })
    await writeFile(resolve(stage, 'package.json'), linked(await readFile(resolve(project, 'package.json'), 'utf8')))
    await writeFile(resolve(stage, vendorPath, 'package.json'), await readFile(resolve(engineDir(project), 'package.json')))
    // Start from the checkout's lockfile so every pinned version is kept.
    const lock = await readFile(resolve(project, 'package-lock.json'), 'utf8')
    await writeFile(resolve(stage, 'package-lock.json'), linked(lock).split('"../../.."').join('"' + vendorPath + '"'))
    const args = ['install', '--package-lock-only', '--prefer-offline', '--ignore-scripts', '--no-audit', '--no-fund']
    const npm = process.env.npm_execpath
    const r = npm
      ? spawnSync(process.execPath, [npm, ...args], { cwd: stage, encoding: 'utf8' })
      : spawnSync('npm', args, { cwd: stage, encoding: 'utf8', shell: true })
    if (r.status !== 0) throw Error('Could not resolve the shipped lockfile\n' + r.stdout + r.stderr)
    lockCache = await readFile(resolve(stage, 'package-lock.json'))
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
  return lockCache
}
// Read a packaged file. In the repository, engine files come from the shared
// engine and the manifests describe the shipped vendor copy.
export async function readSource(name, project = root) {
  if (name.startsWith(vendorPrefix)) return readFile(resolve(engineDir(project), name.slice(vendorPrefix.length)))
  if (!shipped(project) && name === 'package-lock.json') return shippedLock(project)
  const bytes = await readFile(resolve(project, name))
  return !shipped(project) && name === 'package.json' ? Buffer.from(linked(bytes.toString('utf8'))) : bytes
}
// The engine checkout has its own three.js for its tests. Resolve every
// three import from the game so a bundle holds one copy.
export const singleThree = {
  name: 'single-three',
  setup(ctx) {
    ctx.onResolve({ filter: /^three(?:\/|$)/ }, (args) =>
      args.pluginData?.singleThree
        ? undefined
        : ctx.resolve(args.path, { kind: args.kind, resolveDir: root, pluginData: { singleThree: true } }),
    )
  },
}
export const digest = (data) => createHash('sha256').update(data).digest('hex')
export const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
export async function files(directory, base = root) {
  const names = []
  async function visit(folder) {
    for (const f of await readdir(folder, { withFileTypes: true })) {
      if (f.name === 'review-template.html') continue
      if (['node_modules', '.git', '.cache', '.DS_Store', 'Thumbs.db'].includes(f.name)) continue
      const child = resolve(folder, f.name)
      if (f.isDirectory()) await visit(child)
      if (f.isSymbolicLink()) throw Error('Unexpected link ' + child)
      if (f.isFile()) {
        const name = relative(base, child).split(sep).join('/')
        if (
          /(^|\/)(?:\.|afterlight-|audit\/|references?\/|secrets?\/|tmp\/|cache\/)|(?:^|[./_-])(?:credentials?|token|password|private[-_]?key)(?:[./_-]|$)/i.test(
            name,
          ) ||
          !/(?:\.(?:js|mjs|ts|css|html|json|md|txt|patch|wgsl|png|webp|java)|(?:^|\/)LICENSE)$/i.test(name)
        )
          throw Error('Unexpected file ' + name)
        names.push(name)
      }
    }
  }
  await visit(resolve(base, directory))
  return names.sort()
}

// Fingerprint the inputs separately so documentation can change without
// implying changes to the tested game. Exclude OS-specific build artifacts.
export async function inputsDigest() {
  const names = [
    'package.json',
    'package-lock.json',
    ...(await files('scripts')),
    ...(await files('test')),
    ...(await files('src')),
    ...(await vendorFiles()),
    ...(await files('concepts')).filter((n) => n.endsWith('.png')),
  ]
  const hash = createHash('sha256')
  for (const name of names) hash.update(name + '\0' + digest(await readSource(name)) + '\n')
  return hash.digest('hex')
}
