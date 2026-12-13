import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { json, out, sha256 } from './build.mjs'
import { browserQA, buildWeb } from './browser.mjs'
import { nativeSession, saveShot } from './native/platform.mjs'

function difference(a, b) {
  assert.equal(a.length, b.length)
  let delta = 0,
    max = 0,
    changed = 0
  for (let i = 0; i < a.length; i += 4) {
    let pixel = 0
    for (let j = i; j < i + 3; j++) {
      const d = Math.abs(a[j] - b[j])
      max = Math.max(max, d)
      delta += d
      pixel = Math.max(pixel, d)
    }
    if (pixel > 8) changed++
  }
  return {
    meanAbsoluteRgb: (delta * 4) / (a.length * 3),
    max,
    pixelsOver8: changed,
    fractionOver8: (4 * changed) / a.length,
  }
}

/** Render identical poses outside measured runs. Captures come from the final RGBA8 target on both hosts. */
export async function parity(data, values) {
  const { api, workerSource } = data
  const profile = values.profile ?? 'nativeStandard'
  const webProfile = { nativeStandard: 'webCompatible', nativeReference: 'webHigh' }[profile]
  if (!webProfile) throw new Error('Parity supports nativeStandard or nativeReference')
  const { width, height } = api.THRESHOLDS[profile]
  const times = (values.at ?? '0,24,42,68,87,93,98,111,123,150,160')
    .split(',')
    .map(Number)
    .sort((a, b) => a - b)
  const dir = path.resolve(values.out ?? path.join(out, 'parity', profile))
  fs.mkdirSync(dir, { recursive: true })
  const shots = times.map((time) => ({ time }))
  const reference = []
  for (const occlusion of [true, false]) {
    const ctx = await nativeSession(
      api,
      { profile, occlusion, backend: values.backend, adapter: values.adapter },
      workerSource,
    )
    const replay = new api.Replay(ctx.mall)
    try {
      for (const [i, t] of times.entries()) {
        const result = ctx.renderer.render(replay.frame(t), ctx.host.output())
        const stats = await result.ready
        const pixels = await ctx.pixels()
        ctx.host.health()
        const shot = shots[i]
        if (occlusion) {
          reference.push(pixels)
          shot.visible = stats.visible
          shot.referenceHash = sha256(pixels)
          shot.triangles = stats.triangles
          saveShot(pixels, width, height, path.join(dir, 'B0' + (api.phaseAt(t) + 1) + '-' + t + 's.png'))
        } else {
          shot.visibleWithoutHiz = stats.visible
          shot.hiz = difference(reference[i], pixels)
        }
      }
    } finally {
      replay.dispose()
      ctx.dispose()
    }
  }
  const web = await buildWeb()
  const browser = await browserQA(values, async (page) => {
    await page.goto(pathToFileURL(web.file).href + '?qa&profile=' + webProfile)
    await page.waitForFunction(() => window.__mall?.ready || window.__mall?.error, null, { timeout: 60000 })
    const info = await page.evaluate(() => ({ error: window.__mall.error, caps: window.__mall.caps }))
    if (info.error) throw new Error(info.error)
    for (const [i, time] of times.entries()) {
      const { pixels, stats } = await page.evaluate((time) => window.__mall.capture(time), time)
      const shot = shots[i]
      shot.visibleWeb = stats.visible
      shot.web = difference(reference[i], Buffer.from(pixels, 'base64'))
      console.log(
        time,
        shot.visible,
        shot.visibleWithoutHiz,
        shot.visibleWeb,
        'changed ppm',
        Math.round(1e6 * shot.hiz.fractionOver8),
        Math.round(1e6 * shot.web.fractionOver8),
      )
    }
    return info.caps
  })
  const report = { profile, webProfile, workload: data.fingerprint, engine: data.engine, width, height, browser, shots }
  json(path.join(dir, 'parity.json'), report)
  for (const shot of shots) {
    assert.ok(
      shot.visible > 0 && shot.visibleWeb > 0 && shot.visibleWithoutHiz >= shot.visible,
      'Unexpected visibility at ' + shot.time,
    )
    // Allow subpixel ordering and driver differences, reject obvious missing geometry.
    for (const [test, diff] of [
      ['hiz', shot.hiz],
      ['web', shot.web],
    ]) {
      assert.ok(diff.meanAbsoluteRgb < 1 && diff.fractionOver8 < 0.01, test + ' image divergence at ' + shot.time)
    }
  }
}
