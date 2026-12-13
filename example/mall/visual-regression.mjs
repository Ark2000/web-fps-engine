import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { crc32, deflateSync, inflateSync } from 'node:zlib'

// This accepts only the RGBA8, filter-0, single-IDAT screenshots written by native/platform.mjs.
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const hash = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const check = (test, message) => {
  if (!test) throw new Error(message)
}
const sizes = { nativeStandard: [1280, 720], nativeReference: [1920, 1080], nativeExtreme: [2560, 1440] }
export const poses = [0, 24, 42, 68, 87, 93, 98, 111, 123, 150, 160]
export const tolerance = { maxMeanExclusive: 1, channelThreshold: 8, maxFractionExclusive: 0.01 }

export function readRgba(png, width, height) {
  check(png.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', 'Expected PNG signature')
  let offset = 8
  const chunk = (type) => {
    const n = png.readUInt32BE(offset)
    const end = offset + n + 8
    check(end + 4 <= png.length && png.toString('ascii', offset + 4, offset + 8) === type, 'Expected ' + type)
    check(crc32(png.subarray(offset + 4, end)) === png.readUInt32BE(end), 'Invalid ' + type + ' checksum')
    const bytes = png.subarray(offset + 8, end)
    offset = end + 4
    return bytes
  }
  const header = chunk('IHDR')
  check(
    header.length === 13 &&
      header.readUInt32BE(0) === width &&
      header.readUInt32BE(4) === height &&
      header.subarray(8).toString('hex') === '0806000000',
    'Expected native RGBA8 screenshot at the recorded resolution',
  )
  const stride = width * 4
  const length = (stride + 1) * height
  const raw = inflateSync(chunk('IDAT'), { maxOutputLength: length })
  check(raw.length === length && chunk('IEND').length === 0 && offset === png.length, 'Invalid PNG length')
  const rgba = Buffer.alloc(stride * height)
  for (let i = 0; i < height; i++) {
    const pos = (stride + 1) * i
    check(raw[pos] === 0, 'Expected unfiltered native screenshot')
    raw.copy(rgba, stride * i, pos + 1, pos + stride + 1)
  }
  return rgba
}

export function imageDelta(a, b) {
  check(a.length > 0 && a.length % 4 === 0 && a.length === b.length, 'Mismatched RGBA buffers')
  let error = 0,
    maximum = 0,
    peakPixel = 0,
    pixelsOver8 = 0
  for (let i = 0; i < a.length; i += 4) {
    const dr = Math.abs(a[i] - b[i])
    const dg = Math.abs(a[i + 1] - b[i + 1])
    const db = Math.abs(a[i + 2] - b[i + 2])
    const e = Math.max(dr, dg, db)
    error += dr + dg + db
    if (e > maximum) {
      maximum = e
      peakPixel = i / 4
    }
    if (e > tolerance.channelThreshold) pixelsOver8++
  }
  const meanAbsoluteRgb = (4 * error) / (3 * a.length)
  const fractionOver8 = (4 * pixelsOver8) / a.length
  return {
    meanAbsoluteRgb,
    fractionOver8,
    pixelsOver8,
    max: maximum,
    peakPixel,
    pass: meanAbsoluteRgb < tolerance.maxMeanExclusive && fractionOver8 < tolerance.maxFractionExclusive,
  }
}

function readSet(dir) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'parity.json'), 'utf8'))
  check(hash(m.workload) && hash(m.engine), 'Missing workload or engine hash')
  check(m.locked !== false, 'Unlocked capture')
  const size = Object.hasOwn(sizes, m.profile) && sizes[m.profile]
  check(size && m.width === size[0] && m.height === size[1], 'Unexpected capture profile or dimensions')
  check(Array.isArray(m.shots) && m.shots.length > 0, 'Empty capture')
  const shots = new Map()
  for (const s of m.shots) {
    check(Number.isFinite(s.time) && s.time >= 0 && s.time <= 160 && !shots.has(s.time), 'Invalid or repeated pose')
    check(hash(s.referenceHash), 'Expected a reference pixel hash')
    check(
      Number.isSafeInteger(s.visible) && s.visible > 0 && Number.isSafeInteger(s.triangles) && s.triangles > 0,
      'Expected visibility and submission counters',
    )
    if (m.webProfile) check(s.web && s.hiz && s.visibleWeb > 0, 'Missing paired Web or Hi-Z capture')
    for (const diff of [s.web, s.hiz]) {
      if (!diff) continue
      check(
        Number.isFinite(diff.meanAbsoluteRgb) &&
          diff.meanAbsoluteRgb >= 0 &&
          diff.meanAbsoluteRgb < tolerance.maxMeanExclusive &&
          Number.isFinite(diff.fractionOver8) &&
          diff.fractionOver8 >= 0 &&
          diff.fractionOver8 < tolerance.maxFractionExclusive,
        'Failed source parity at ' + s.time,
      )
    }
    shots.set(s.time, s)
  }
  const load = (file, t) => {
    const shot = shots.get(t)
    const png = fs.readFileSync(path.join(dir, file))
    const rgba = readRgba(png, m.width, m.height)
    check(digest(rgba) === shot.referenceHash, 'Pixel hash mismatch at ' + path.join(dir, file))
    return {
      rgba,
      info: { visible: shot.visible, triangles: shot.triangles, png: digest(png), rgba: shot.referenceHash },
    }
  }
  return { manifest: m, shots, load }
}

export function compareImages(beforeDir, afterDir, onFrame) {
  const a = readSet(beforeDir),
    b = readSet(afterDir)
  const { width, height, profile, workload } = a.manifest
  for (const k of ['workload', 'profile', 'width', 'height']) check(a.manifest[k] === b.manifest[k], 'Different ' + k)
  const times = [...a.shots.keys()].sort((x, y) => x - y)
  check(times.length === b.shots.size && times.every((t) => b.shots.has(t)), 'Different camera times')
  const missing = poses.filter((t) => !a.shots.has(t))
  const frames = times.map((time) => {
    const phase = 'B0' + Math.min(8, 1 + Math.floor(time / 20))
    const file = phase + '-' + time + 's.png'
    const left = a.load(file, time),
      right = b.load(file, time)
    const delta = imageDelta(left.rgba, right.rgba)
    onFrame?.(left.rgba, right.rgba)
    return { phase, time, file, before: left.info, after: right.info, ...delta }
  })
  return {
    schema: 1,
    workload,
    profile,
    width,
    height,
    baseline: a.manifest.engine,
    candidate: b.manifest.engine,
    baselineHost: a.manifest.native ?? null,
    candidateHost: b.manifest.native ?? null,
    tolerance,
    missing,
    complete: !missing.length,
    passed: !missing.length && frames.every((f) => f.pass),
    frames,
  }
}

// Store the second raw RGBA frame as a losslessly compressed XOR against the first.
// Each pair can be decoded and validated on demand in an offline browser.
export function packFrame(before, after) {
  const xor = Buffer.alloc(before.length)
  for (let i = 0; i < xor.length; i++) xor[i] = before[i] ^ after[i]
  return [before, xor].map((bytes) => deflateSync(bytes, { level: 3 }).toString('base64'))
}

function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, value)
}
function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string' }, html: { type: 'string' } },
  })
  check(
    positionals.length === 2,
    'Usage: node visual-regression.mjs before-directory after-directory [--out diff.json] [--html diff.html]',
  )
  const blobs = []
  const collect = values.html ? (a, b) => blobs.push(packFrame(a, b)) : undefined
  const results = compareImages(positionals[0], positionals[1], collect)
  const json = JSON.stringify(results, null, 2) + '\n'
  if (values.out) write(values.out, json)
  else process.stdout.write(json)
  if (values.html) {
    const page = fs.readFileSync(new URL('./visual-regression.html', import.meta.url), 'utf8')
    const images = blobs.map(
      ([left, delta], i) =>
        '<script type="application/octet-stream" id="frame-' + i + '">' + left + '\n' + delta + '</script>',
    )
    write(
      values.html,
      page
        .replace('/*RESULTS*/', () => json.replaceAll('<', '\\u003c'))
        .replace('<!--IMAGES-->', () => images.join('\n')),
    )
  }
  if (!results.passed) process.exitCode = 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    main()
  } catch (err) {
    console.error(err.message)
    process.exitCode = 2
  }
}
