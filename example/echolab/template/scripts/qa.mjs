import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { checkEngine, engineReport, engineBase } from './engine-check.mjs'
import { cameraTransitions } from './camera-transitions.mjs'
import { cameraInput } from './camera-input.mjs'
import { comparison } from './comparison.mjs'
import { dutyLight } from './duty-light.mjs'
import { verifyMetrics } from './camera-metrics.mjs'
import { walkthrough } from './walkthrough.mjs'
import { route } from './route.mjs'
import { exercises } from './exercises.mjs'
import { navigation } from './navigation.mjs'
import { releaseTest } from './release.mjs'
import { edges } from './edges.mjs'
import { touchTest } from './touch.mjs'
import { screenshots } from './driver.mjs'
import { softwareOnly, logicOnly } from './chrome.mjs'
import { reviewTest } from './review.mjs'
import { digest, entry, files, inputsDigest, json, readSource, reportFile, root } from './distribution.mjs'

process.chdir(root)
await mkdir('reports/screenshots', { recursive: true })
const args = new Set(process.argv.slice(2))
const cpuOnly = args.has('--cpu')
const quick = softwareOnly || args.has('--quick')
const path = cpuOnly
  ? 'reports/cpu.json'
  : logicOnly
    ? 'reports/logic.json'
    : softwareOnly
      ? 'reports/software.json'
      : quick
        ? 'reports/quick.json'
        : reportFile
const start = Date.now()
const report = {
  passed: false,
  started: new Date().toISOString(),
  platform: process.platform,
  node: process.version,
  engine: JSON.parse(await readSource('vendor/web-fps-engine/package.json')).version,
  engineBase,
  preset: 'BodyCamera',
  three: (await json('node_modules/three/package.json')).version,
  mode: cpuOnly ? 'build' : logicOnly ? 'simulation' : softwareOnly ? 'software' : quick ? 'quick' : 'full',
  checks: {},
  screenshots: [],
}
async function record() {
  report.durationMs = Date.now() - start
  await writeFile(path, JSON.stringify(report, null, 2) + '\n')
}
async function run(name, fn, settings = {}) {
  console.log('\nRunning', name)
  const begin = Date.now()
  try {
    const result = await fn(settings)
    report.checks[name] = { passed: true, ms: Date.now() - begin, ...result }
    console.log('PASS', name)
  } catch (err) {
    report.checks[name] = { passed: false, ms: Date.now() - begin, reason: String(err) }
    throw err
  } finally {
    await record()
  }
}
const node = (...argv) =>
  execFileSync(process.execPath, argv, { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 })
await run('unit', async () => {
  const out = node(
    '--test',
    '--test-reporter=tap',
    ...(await files('test')).filter((f) => f.endsWith('.test.mjs')),
  )
  const tests = Array.from(out.matchAll(/^ok \d+ - (.+)$/gm), (m) => m[1].trim())
  console.log(tests.length, 'tests')
  assert.ok(tests.length > 0)
  assert.match(out, /^# fail 0$/m)
  return { tests }
})
if (!cpuOnly && !quick)
  await run('engine', async () => {
    const detail = await checkEngine()
    await writeFile(engineReport, JSON.stringify(detail, null, 2) + '\n')
    console.log('Rebuilt engine', detail.matchedFiles, 'files', detail.tests.length, 'tests')
    return {
      sha256: digest(await readFile(engineReport)),
      tests: detail.tests.length,
      files: detail.matchedFiles,
      base: detail.base,
    }
  })
await run('cameraMetrics', async () => {
  const result = await verifyMetrics()
  return { ...result, sha256: digest(await readFile('reports/camera-metrics.json')) }
})
await run('offline', async () => {
  report.inputs = await inputsDigest()
  console.log(node('scripts/build.mjs'))
  console.log(node('scripts/build.mjs', '--qa'))
  const html = await readFile(entry, 'utf8')
  assert.ok(html.includes('Copyright (c) 2026 Ark2000') && html.includes('three.js authors'))
  assert.equal(html.match(/<script\b/gi)?.length, 1)
  assert.doesNotMatch(html, /\bwindow\.qa\s*=/)
  assert.doesNotMatch(html, /<(?:link|img|script)\b[^>]*\b(?:href|src)=["']https?:/i)
  report.html = { file: entry, bytes: Buffer.byteLength(html), sha256: digest(html) }
})
if (!cpuOnly) {
  // Each suite owns an isolated browser and closes it in finally, before the
  // following suite starts. QA saves use a namespace separate from release.
  const shots = { screenshot: !logicOnly }
  if (logicOnly) await run('cameraTransitions', cameraTransitions)
  await run('story', walkthrough, shots)
  await run('storyClassic', walkthrough, { camera: 'classic' })
  await run('stations', exercises, shots)
  await run('cards', navigation, shots)
  await run('comparison', comparison, shots)
  await run('lockedMouse', cameraInput)
  await run('checkpoint', route, shots)
  await run('boundaries', edges, shots)
  await run('gestures', touchTest, shots)
}
if (!cpuOnly && !logicOnly) {
  const shots = { screenshot: true }
  await run('desktop', releaseTest, shots)
  await run('touchLandscape', releaseTest, { ...shots, mobile: true, width: 844, height: 390 })
  await run('touchPortrait', releaseTest, { ...shots, mobile: true, width: 390, height: 844 })
  if (!quick) {
    await run('storyGL', walkthrough, { gl: true })
    await run('stationsGL', exercises, { gl: true })
    await run('checkpointGL', route, { gl: true })
    await run('comparisonGL', comparison, { gl: true })
    await run('desktopGL', releaseTest, { gl: true })
  }
  // New keyframes must not make up for missing legacy screenshots.
  const originalCaptures = screenshots.size
  await run('cameraTransitions', cameraTransitions)
  const { lightRegression } = await import('./light-regression.mjs')
  await run('lighting', lightRegression, { screenshot: true })
  await run('dutyLight', dutyLight)
  const { exposureRegression } = await import('./exposure-regression.mjs')
  await run('exposure', exposureRegression, { screenshot: true })
  if (!quick) {
    await run('cameraTransitionsGL', cameraTransitions, { gl: true })
    await run('lightingGL', lightRegression, { gl: true })
    await run('dutyLightGL', dutyLight, { gl: true })
    await run('exposureGL', exposureRegression, { gl: true })
  }
  await run('captures', async () => {
    assert.ok(originalCaptures >= 34)
    for (const name of [...screenshots].sort()) {
      const file = 'reports/screenshots/' + name + '.webp'
      const data = await sharp('reports/' + name + '.png')
        .webp({ quality: 91, effort: 4 })
        .toBuffer()
      await writeFile(file, data)
      report.screenshots.push({ file, sha256: digest(data) })
    }
    assert.ok(screenshots.size >= 34)
    return { count: screenshots.size }
  })
  await run('guide', () => reviewTest(report))
}
assert.equal(report.inputs, await inputsDigest(), 'Game sources changed while testing')
assert.equal(report.html.sha256, digest(await readFile(entry)), 'Release changed while testing')
report.passed = true
report.finished = new Date().toISOString()
await record()
console.log('PASS', path, report.html.sha256)
