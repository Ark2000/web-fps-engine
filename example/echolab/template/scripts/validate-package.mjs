import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile, rm, realpath } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { checkEngine, engineReport, verifyRegressions } from './engine-check.mjs'
import { digest, entry, prefix, root, zipName, reportFile } from './distribution.mjs'

process.chdir(root)
if (!process.env.npm_execpath) throw Error('Run with npm run validate-package')
await mkdir('reports', { recursive: true })
const cache = await realpath(tmpdir())
const base = resolve(cache, 'EchoLab-rebuild-')
const folder = await mkdtemp(base)
const start = Date.now()
const run = (...args) => {
  const r = spawnSync(process.execPath, args, {
    cwd: folder,
    stdio: 'inherit',
    env: { ...process.env, NODE_PATH: '' },
  })
  if (r.error) throw r.error
  assert.equal(r.status, 0, args.at(-1))
}
try {
  const zip = await readFile(zipName)
  assert.equal((await readFile(zipName + '.sha256', 'utf8')).split(' ')[0], digest(zip))
  const entries = unzipSync(zip)
  for (const [name, data] of Object.entries(entries)) {
    assert.ok(name.startsWith(prefix))
    const dst = resolve(folder, name.slice(prefix.length))
    assert.ok(dst.startsWith(folder + sep) && !name.includes('..') && !name.includes('\\'), name)
    await mkdir(dirname(dst), { recursive: true })
    await writeFile(dst, data)
  }
  const sums = (await readFile(resolve(folder, 'SHA256SUMS.txt'), 'utf8')).trim().split('\n')
  assert.equal(sums.length + 1, Object.keys(entries).length)
  for (const line of sums) {
    const name = line.slice(66)
    assert.equal(digest(entries[prefix + name]), line.slice(0, 64), name)
    assert.equal(digest(await readFile(resolve(folder, name))), line.slice(0, 64), name)
    assert.equal(
      digest(await readFile(resolve(root, name))),
      line.slice(0, 64),
      name + ' differs from workspace',
    )
  }
  const docs = [
    'README.md',
    'docs/ART.md',
    'docs/SYSTEM-UI.md',
    'docs/CANVAS.md',
    'docs/INTERACTION.md',
    'vendor/web-fps-engine/docs/CAMERA-TRANSITION.md',
    'vendor/web-fps-engine/docs/VIEW-LIGHT.md',
    'vendor/web-fps-engine/docs/AUTO-EXPOSURE.md',
    'vendor/web-fps-engine/docs/SYSTEM-UI.md',
    'vendor/web-fps-engine/docs/PHYSICAL-INTERACTION.md',
    'vendor/web-fps-engine/example/system-ui/main.ts',
    'vendor/web-fps-engine/example/system-ui/build.mjs',
    'docs/RELEASE.md',
    'docs/CAMERA.md',
    'docs/WFE-BodyCamera.patch',
    'docs/FRAMEWORK.md',
    'docs/VERIFICATION.md',
    'docs/WALKTHROUGH.md',
    'docs/THREE-LICENSE.txt',
    'concepts/PROMPTS.md',
    'vendor/web-fps-engine/LICENSE',
  ]
  const pkg = JSON.parse(Buffer.from(entries[prefix + 'vendor/web-fps-engine/package.json']))
  for (const n of pkg.files.filter((n) => n.startsWith('docs/'))) {
    const file = 'vendor/web-fps-engine/' + n
    if (!docs.includes(file)) docs.push(file)
  }
  for (const f of docs) assert.ok(entries[prefix + f]?.length, 'Missing ' + f)
  const proof = entries[prefix + reportFile]
    ? JSON.parse(Buffer.from(entries[prefix + reportFile]).toString())
    : null
  if (!proof && !process.argv.includes('--source-only')) throw Error('Missing full verification report')
  if (proof) {
    verifyRegressions(proof, JSON.parse(Buffer.from(entries[prefix + engineReport]).toString()))
    assert.equal(proof.passed, true)
    assert.equal(proof.mode, 'full')
    assert.ok(proof.checks.guide.canvas && proof.checks.guide.deepLink)
    assert.equal(proof.checks.guide.captures, proof.screenshots.length)
    for (const [file, hash] of Object.entries(proof.checks.guide.previews))
      assert.equal(digest(entries[prefix + file]), hash)
    for (const n of Object.keys(entries).filter((n) =>
      /^concepts\/(system|ui)\/[^/]+\.png$/.test(n.slice(prefix.length)),
    ))
      assert.ok(entries[n.replace(/\/([^/]+)\.png$/, '/briefs/$1.md')], n)
    assert.equal(proof.checks.engine.sha256, digest(entries[prefix + engineReport]))
    assert.equal(proof.checks.cameraMetrics.sha256, digest(entries[prefix + 'reports/camera-metrics.json']))
    assert.equal(proof.checks.comparison.passed, true)
    assert.equal(proof.checks.comparisonGL.passed, true)
    assert.equal(proof.html.sha256, digest(entries[prefix + entry]))
    assert.equal(proof.checks.guide.sha256, digest(entries[prefix + 'build/FieldGuide.html']))
    for (const shot of proof.screenshots) assert.equal(digest(entries[prefix + shot.file]), shot.sha256)
    for (const name of docs.filter((n) => n.endsWith('.md'))) {
      const html = await readFile(resolve(folder, name), 'utf8')
      for (const match of html.matchAll(/\]\(([^)]+)\)/g)) {
        const target = decodeURI(match[1].split('#')[0])
        if (!target || target.startsWith('https://')) continue
        const path = resolve(dirname(resolve(folder, name)), target)
        assert.ok(path.startsWith(folder + sep), target)
        assert.ok(await realpath(path), target)
      }
    }
  }
  const engine = await checkEngine(folder, true)
  if (proof) assert.deepEqual(engine, JSON.parse(Buffer.from(entries[prefix + engineReport]).toString()))
  run(process.env.npm_execpath, 'ci', '--prefer-offline', '--no-fund', '--no-audit')
  run('scripts/qa.mjs', '--cpu')
  const cpu = JSON.parse(await readFile(resolve(folder, 'reports/cpu.json'), 'utf8'))
  assert.ok(cpu.passed)
  if (proof) {
    assert.equal(cpu.inputs, proof.inputs)
    assert.equal(cpu.checks.cameraMetrics.sha256, proof.checks.cameraMetrics.sha256)
  }
  const expected = digest(entries[prefix + entry]),
    rebuilt = digest(await readFile(resolve(folder, entry)))
  assert.equal(rebuilt, expected, 'Freshly built HTML differs from this archive')
  const result = {
    passed: true,
    checkedFiles: sums.length,
    completeEvidence: !!proof,
    verifiedChecks: proof ? Object.keys(proof.checks) : [],
    exposureShots: proof?.checks.guide.exposureShots,
    engineBase: engine.base,
    engineRecompiled: engine.matchedFiles,
    engineTests: engine.tests.length,
    engineTypeCheck: engine.typecheck,
    templateTests: cpu.checks.unit.tests.length,
    cameraSampleRates: cpu.checks.cameraMetrics.hz,
    documents: docs,
    screenshots: proof?.screenshots.length || 0,
    htmlBytes: entries[prefix + entry].length,
    workspaceMatch: true,
    zipSha256: digest(zip),
    htmlSha256: rebuilt,
    archivedHtmlSha256: expected,
    workspaceHtmlSha256: digest(await readFile(entry)),
    exampleSha256: engine.example,
    publicAPI: engine.api,
    guideSha256: proof?.checks.guide.sha256,
    scenarios: proof?.checks.stations.results.length,
    cleanInstall: true,
    durationMs: Date.now() - start,
    platform: process.platform,
    node: process.version,
  }
  await writeFile('reports/rebuild.json', JSON.stringify(result, null, 2) + '\n')
  console.log('Clean rebuild verified', result)
} finally {
  const created = await realpath(folder)
  if (
    created === folder &&
    dirname(created) === cache &&
    created.startsWith(base) &&
    created.length === base.length + 6
  ) {
    await rm(created, { recursive: true, force: true, maxRetries: 4 })
  }
}
