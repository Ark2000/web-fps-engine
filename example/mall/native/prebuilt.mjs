// Installed as build.mjs in the portable directory. Never invoke the source compiler in a release.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'

export const base = path.dirname(fileURLToPath(import.meta.url))
export const root = base,
  out = path.join(base, 'out'),
  common = null
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const manifest = JSON.parse(fs.readFileSync(path.join(base, 'release.json'), 'utf8'))
export const provenance = () => manifest.identity
export const pageWorker = () => fs.readFileSync(path.join(base, 'worker.cjs'), 'utf8')
export function save(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, bytes)
}
export function json(file, data) {
  save(file, JSON.stringify(data, null, 2) + '\n')
}
export async function bundle() {
  for (const [name, hash] of Object.entries(manifest.files)) {
    const file = path.join(base, name)
    if (sha256(fs.readFileSync(file)) !== hash) throw new Error('Modified release file: ' + name)
  }
  const api = await import(pathToFileURL(path.join(base, 'app.mjs')).href)
  return { ...manifest.identity, api, hash: manifest.files['app.mjs'], workerSource: pageWorker() }
}
export function prebuiltWeb() {
  return { ...manifest.web, file: path.join(base, 'After Closing.html') }
}
