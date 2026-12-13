import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareImages, imageDelta, packFrame, poses, readRgba } from '../example/mall/visual-regression.mjs'

function chunk(type, bytes) {
  const packet = Buffer.alloc(bytes.length + 12)
  packet.writeUInt32BE(bytes.length)
  packet.write(type, 4)
  packet.set(bytes, 8)
  packet.writeUInt32BE(crc32(packet.subarray(4, -4)), packet.length - 4)
  return packet
}
function png(width, height, value = 0) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 6], 8)
  const pitch = width * 4 + 1
  const rows = Buffer.alloc(pitch * height, value)
  for (let y = 0; y < height; y++) rows[y * pitch] = 0
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('Visual comparison uses strict RGB thresholds, reports the first peak and ignores alpha', () => {
  const a = Buffer.alloc(400),
    b = Buffer.alloc(400)
  b[3] = 255
  b[6] = 8
  assert.equal(imageDelta(a, b).pass, true)
  b[6] = 9
  const d = imageDelta(a, b)
  assert.equal(d.fractionOver8, 0.01)
  assert.equal(d.peakPixel, 1)
  assert.equal(d.meanAbsoluteRgb, 0.03)
  assert.equal(d.pass, false)
  b.fill(1)
  assert.equal(imageDelta(a, b).pixelsOver8, 0)
  assert.equal(imageDelta(a, b).pass, false)
  assert.throws(() => imageDelta(a, b.subarray(4)), /Mismatched/)
})

test('Native screenshot decoder checks dimensions, chunks, CRC and exact offline frame reconstruction', () => {
  const bytes = png(4, 3, 37)
  const a = readRgba(bytes, 4, 3)
  assert.deepEqual(a, Buffer.alloc(48, 37))
  assert.throws(() => readRgba(bytes, 3, 4), /resolution/)
  assert.throws(() => readRgba(Buffer.concat([bytes, bytes]), 4, 3), /length/)
  bytes[45] ^= 1
  assert.throws(() => readRgba(bytes, 4, 3), /checksum/)
  const b = Buffer.from(a)
  b[1] = 226
  b[47] = 0
  const [left, delta] = packFrame(a, b).map((s) => inflateSync(Buffer.from(s, 'base64')))
  assert.deepEqual(left, a)
  for (let i = 0; i < delta.length; i++) delta[i] ^= left[i]
  assert.deepEqual(delta, b)
})

test('Parity folders must have matching inputs, unique camera times and authentic pixel buffers', (t) => {
  const directory = () => {
    const root = mkdtempSync(join(tmpdir(), 'mall-visual-test-'))
    t.after(() => rmSync(root, { recursive: true }))
    return root
  }
  const a = directory(),
    b = directory()
  const width = 1280,
    height = 720
  const data = png(width, height)
  const referenceHash = createHash('sha256')
    .update(Buffer.alloc(width * height * 4))
    .digest('hex')
  const shot = (time) => ({ time, referenceHash, visible: 1, triangles: 8 })
  const write = (dir, override = {}) =>
    writeFileSync(
      join(dir, 'parity.json'),
      JSON.stringify({
        width,
        height,
        workload: 'a'.repeat(64),
        engine: (dir === a ? 'b' : 'c').repeat(64),
        profile: 'nativeStandard',
        shots: [shot(0)],
        ...override,
      }),
    )
  for (const dir of [a, b]) {
    write(dir)
    writeFileSync(join(dir, 'B01-0s.png'), data)
  }
  const report = compareImages(a, b)
  assert.equal(report.frames[0].pass, true)
  assert.equal(report.passed, false)
  assert.deepEqual(report.missing, poses.slice(1))
  write(b, { workload: '0'.repeat(64) })
  assert.throws(() => compareImages(a, b), /workload/)
  write(b, { locked: false })
  assert.throws(() => compareImages(a, b), /Unlocked/)
  write(b, { shots: [{ ...shot(0), hiz: { meanAbsoluteRgb: 0.001, fractionOver8: 0.01 } }] })
  assert.throws(() => compareImages(a, b), /source parity/)
  write(b, { shots: [shot(0), shot(0)] })
  assert.throws(() => compareImages(a, b), /repeated/)
  write(b, { shots: [shot(24)] })
  assert.throws(() => compareImages(a, b), /camera/)
  write(b, { shots: [{ ...shot(0), referenceHash: '0'.repeat(64) }] })
  assert.throws(() => compareImages(a, b), /hash mismatch/)
})
