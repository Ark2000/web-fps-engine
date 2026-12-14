import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { resolve, relative, sep, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const entry = 'build/EchoLab.html'
export const zipName = 'build/EchoLab-Template.zip'
export const prefix = 'EchoLab-Template/'
export const reportFile = 'reports/verification.json'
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
          !/(?:\.(?:js|mjs|ts|css|html|json|md|txt|patch|wgsl|png|webp)|(?:^|\/)LICENSE)$/i.test(name)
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
    ...(await files('vendor')),
    ...(await files('concepts')).filter((n) => n.endsWith('.png')),
  ]
  const hash = createHash('sha256')
  for (const name of names) hash.update(name + '\0' + digest(await readFile(name)) + '\n')
  return hash.digest('hex')
}
