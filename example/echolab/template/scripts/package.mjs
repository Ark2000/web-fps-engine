import { readFile, writeFile } from 'node:fs/promises'
import { zipSync, unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { engineReport, verifyRegressions } from './engine-check.mjs'
import { reviewFile } from './review.mjs'
import {
  digest,
  entry,
  files,
  inputsDigest,
  json,
  readSource,
  vendorFiles,
  prefix,
  reportFile,
  root,
  zipName,
} from './distribution.mjs'

process.chdir(root)
const sources = ['README.md', '.gitignore', '.prettierrc.json', 'package.json', 'package-lock.json', entry]
for (const folder of ['src', 'test', 'scripts', 'concepts', 'docs']) sources.push(...(await files(folder)))
sources.push(...(await vendorFiles()))
const report = await json(reportFile).catch(() => null)
const html = digest(await readFile(entry))
const verified = report?.passed && report.html.sha256 === html && report.inputs === (await inputsDigest())
if (!verified && !process.argv.includes('--source-only'))
  throw Error(
    'Run npm run check before packaging. For a build without evidence use node scripts/package.mjs --source-only',
  )
if (verified) {
  verifyRegressions(report, await json(engineReport))
  for (const doc of JSON.parse(await readSource('vendor/web-fps-engine/package.json')).files.filter((n) =>
    n.startsWith('docs/'),
  ))
    assert.ok(sources.includes('vendor/web-fps-engine/' + doc), doc)
  assert.ok(report.checks.guide.canvas && report.checks.guide.deepLink)
  assert.equal(report.checks.guide.captures, report.screenshots.length)
  assert.equal(report.checks.guide.systems, 8)
  assert.equal(report.checks.guide.designs, 18)
  for (const path of sources.filter((n) => /^concepts\/(system|ui)\/[^/]+\.png$/.test(n)))
    assert.ok(sources.includes(path.replace(/\/([^/]+)\.png$/, '/briefs/$1.md')), path)
  for (const f of ['reports/field-guide.png', 'reports/field-compare.png']) {
    assert.equal(digest(await readFile(f)), report.checks.guide.previews[f])
    sources.push(f)
  }
  assert.equal(digest(await readFile(reviewFile)), report.checks.guide.sha256)
  assert.ok(report.mode === 'full' && report.checks.comparison.passed && report.checks.comparisonGL.passed)
  assert.equal(report.checks.engine.sha256, digest(await readFile(engineReport)))
  assert.equal(report.checks.cameraMetrics.sha256, digest(await readFile('reports/camera-metrics.json')))
  sources.push(reportFile, reviewFile, engineReport, 'reports/camera-metrics.json')
  for (const capture of report.screenshots) {
    assert.match(capture.file, /^reports\/screenshots\/[\w-]+\.webp$/)
    assert.equal(capture.sha256, digest(await readFile(capture.file)))
    sources.push(capture.file)
  }
} else {
  console.log(
    'Source and game only. Run npm run check to include a fresh set of screenshots and a test report.',
  )
}
const entries = {},
  hashes = []
for (const name of sources.sort()) {
  const forbidden = name
    .split('/')
    .some((part) => /^(?:(?:audit|node_modules|\.cache|\.git)$|afterlight-)/i.test(part))
  assert.ok(!forbidden, name)
  const bytes = await readSource(name)
  hashes.push(digest(bytes) + '  ' + name)
  entries[prefix + name] = [bytes, { level: /\.(?:png|webp|jpg)$/.test(name) ? 0 : 6 }]
}
entries[prefix + 'SHA256SUMS.txt'] = new TextEncoder().encode(hashes.join('\n') + '\n')
const output = zipSync(entries, { mtime: new Date(2000, 0, 1) })
await writeFile(zipName, output)
const restored = unzipSync(await readFile(zipName))
assert.deepEqual(Object.keys(restored), Object.keys(entries))
for (const name of sources) assert.equal(digest(restored[prefix + name]), digest(await readSource(name)), name)
await writeFile(zipName + '.sha256', digest(output) + '  EchoLab-Template.zip\n')
const products = [zipName, entry, ...(verified ? [reviewFile] : [])]
const checksums = []
for (const f of products) checksums.push(digest(await readFile(f)) + '  ' + f.slice('build/'.length))
await writeFile('build/SHA256SUMS.txt', checksums.join('\n') + '\n')
console.log(
  zipName,
  (output.length / 1048576).toFixed(2),
  'MiB',
  Object.keys(restored).length,
  'files, with evidence:',
  !!verified,
)
console.log('SHA-256', digest(output))
