import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildWeb } from '../example/mall/browser.mjs'

test('All generated Web export paths carry the computed build hash', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mall-web-build-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const result = await buildWeb(join(dir, 'After Closing.html'))
  const html = readFileSync(result.file, 'utf8')
  assert.match(result.build, /^[0-9a-f]{64}$/)
  assert.equal(html.includes('__BUILD_HASH__'), false)
  assert.ok(html.includes(result.build))
  assert.ok(result.compressedBytes > 0 && result.compressedBytes <= 30_000_000)
})
