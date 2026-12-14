import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const android = (...args) => spawnSync(process.execPath, ['dist/cli/index.js', 'android', ...args], { encoding: 'utf8' })

test('Android export rejects malformed arguments before building', () => {
  for (const [args, expected] of [
    [['--id', 'org.example', '--runtime', 'unknown'], /runtime/],
    [['--id', 'bad/package'], /--id/],
    [['--id', 'org.example', '--version-code', '0'], /version-code/],
    [['--id', 'org.example', '--out', 'game.html'], /\.apk/],
    [['--id', 'org.example', '--in'], /value for --in/],
  ]) {
    const result = android(...args)
    assert.equal(result.status, 1)
    assert.match(result.stderr, expected)
  }
})

for (const runtime of ['webview', 'chrome']) test('Android export builds and verifies ' + runtime, {
  skip: !process.env.WFE_ANDROID_TEST,
}, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apk test '))
  try {
    const html = path.join(dir, 'index.html')
    const apk = path.join(dir, 'game.apk')
    fs.writeFileSync(html, '<!doctype html><title>Test</title>')
    const result = android('--id', 'org.example.demo', '--name', 'A & B', '--in', html, '--out', apk,
      '--runtime', runtime, '--icon', 'example/echolab/icon.xml')
    assert.equal(result.status, 0, result.stderr)
    const bytes = fs.readFileSync(apk)
    for (const entry of ['classes.dex', 'AndroidManifest.xml', 'assets/index.html', 'resources.arsc']) {
      assert.ok(bytes.includes(entry), entry)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
