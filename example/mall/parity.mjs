import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { json, out, sha256 } from './build.mjs'
import { browserQA, buildWeb, checkWebAdapter } from './browser.mjs'
import { nativeSession, saveShot } from './native/platform.mjs'
import { imageDelta, poses } from './visual-regression.mjs'

/** Render identical poses outside measured runs. Captures come from the final RGBA8 target on both hosts. */
export async function parity(data, values) {
  const { api, workerSource } = data
  const profile = values.profile ?? 'nativeStandard'
  const options = new Map([
    ['nativeStandard', 'webCompatible'],
    ['nativeReference', 'webHigh'],
    ['nativeExtreme', null],
  ])
  if (!options.has(profile)) throw new Error('Choose a native capture profile')
  const webProfile = options.get(profile)
  const { width, height } = api.THRESHOLDS[profile]
  const times = (values.at ?? poses.join(','))
    .split(',')
    .map(Number)
    .sort((a, b) => a - b)
  if (new Set(times).size !== times.length || times.some((t) => !Number.isFinite(t) || t < 0 || t > api.DURATION))
    throw new RangeError('Expected distinct camera times in [0,160]')
  const dir = path.resolve(values.out ?? path.join(out, 'parity', profile))
  fs.mkdirSync(dir, { recursive: true })
  const shots = times.map((time) => ({ time }))
  const reference = []
  let native
  for (const occlusion of [true, false]) {
    const ctx = await nativeSession(
      api,
      { profile, occlusion, backend: values.backend, adapter: values.adapter, expectGpu: values['expect-gpu'] },
      workerSource,
    )
    const replay = new api.Replay(ctx.mall)
    try {
      const id = { backend: ctx.host.backend, device: ctx.host.device }
      if (occlusion) native = id
      else assert.deepEqual(native, id, 'Changed device during Hi-Z comparison')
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
          shot.hiz = imageDelta(reference[i], pixels)
        }
      }
    } finally {
      replay.dispose()
      ctx.dispose()
    }
  }
  let browser = null
  if (webProfile) {
    const web = await buildWeb()
    browser = await browserQA(values, async (page) => {
      await page.goto(pathToFileURL(web.file).href + '?qa&profile=' + webProfile)
      await page.waitForFunction(() => window.__mall?.ready || window.__mall?.error, null, { timeout: 60000 })
      const info = await page.evaluate(() => ({ error: window.__mall.error, caps: window.__mall.caps }))
      if (info.error) throw new Error(info.error)
      checkWebAdapter(info.caps, values['expect-gpu'])
      for (const [i, time] of times.entries()) {
        const { pixels, stats } = await page.evaluate((time) => window.__mall.capture(time), time)
        const shot = shots[i]
        shot.visibleWeb = stats.visible
        const rgba = Buffer.from(pixels, 'base64')
        shot.web = imageDelta(reference[i], rgba)
        if (!shot.web.pass) {
          const debug = path.join(dir, 'web')
          fs.mkdirSync(debug, { recursive: true })
          saveShot(rgba, width, height, path.join(debug, 'B0' + (api.phaseAt(time) + 1) + '-' + time + 's.png'))
        }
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
  }
  const report = {
    profile,
    webProfile,
    workload: data.fingerprint,
    engine: data.engine,
    revision: data.revision,
    locked: data.locked,
    width,
    height,
    native,
    browser,
    shots,
  }
  json(path.join(dir, 'parity.json'), report)
  for (const shot of shots) {
    assert.ok(
      shot.visible > 0 && (!webProfile || shot.visibleWeb > 0) && shot.visibleWithoutHiz >= shot.visible,
      'Unexpected visibility at ' + shot.time,
    )
    // Allow subpixel ordering and driver differences, reject obvious missing geometry.
    for (const [test, diff] of [['hiz', shot.hiz], ...(webProfile ? [['web', shot.web]] : [])]) {
      assert.ok(diff.pass, test + ' image divergence at ' + shot.time)
    }
  }
}
