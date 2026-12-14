import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { openLab } from './driver.mjs'
import { canvasOnly, inputAt } from './canvas-input.mjs'
import { PIN } from './inputs.mjs'

// Calibrate CSS coordinates in a separate browser. The release gets only
// pointer positions and wheel deltas, never the diagnostic game or its saves.
async function calibrate(options) {
  const trace = []
  const { page, start, close, act, hit, box, press, tick, click, top, read, errors, visible } = await openLab(
    {
      ...options,
      trace,
      screenshot: false,
      log: false,
    },
  )
  const { mobile, width, height } = options
  const point = async (id) => {
    const r = await box(id)
    assert.ok(
      r.x >= -1 && r.y >= -1 && r.x + r.width <= width + 1 && r.y + r.height <= height + 1,
      id + ' outside ' + JSON.stringify(r),
    )
  }
  const key = async (key, id, t) => {
    if (mobile) await click(id, t)
    else {
      trace.push({ key })
      await press(key, t)
    }
  }
  const mark = (screen, shot, check) => trace.push({ screen, shot, check })
  const exportState = async () => {
    await key('p', 'act:pause')
    mark('pause')
    await act('saves')
    mark('saves')
    const [download] = await Promise.all([page.waitForEvent('download'), act('export-file')])
    return JSON.parse(await readFile(await download.path(), 'utf8')).data
  }
  try {
    await start()
    await point('act:start')
    mark('title', 'title')
    await act('start', 0.8)
    mark('play', 'intro', 'intro')
    await key('Space', 'touch:skip', 1.5)
    await top(null)
    assert.equal(!!(await visible('touch:use')), mobile)
    mark('play', 'room', 'room')
    await key('Tab', 'act:bag', 0.2)
    await point('item:torch')
    mark('bag', 'bag')
    await act('examine', 0.6)
    await point('specimen')
    mark('inspect', null, 'front')
    await act('flip', 0.95)
    assert.equal(await read(() => qa.ui.stage.viewingBack), true)
    mark('inspect', 'inspect', 'back')
    await act('back')
    mark('bag')
    await act('back')
    mark('play')
    await key('p', 'act:pause')
    mark('pause', 'pause')
    await act('saves')
    mark('saves')
    await act('save')
    assert.ok(await read(() => !!qa.readSlot(true)))
    await top('saves')
    await point('act:manualLoad')
    mark('saves', 'save', 'saved')
    await act('back')
    mark('pause')
    await act('settings')
    mark('settings')
    await act('tab:audio')
    await click('setting:subtitles')
    assert.equal(await read(() => qa.settings.subtitles), false)
    mark('settings', 'audio', 'settings')
    await click('setting:subtitles')
    mark('settings', null, 'restored')
    await act('back')
    mark('pause')
    await act('guide')
    mark('guide')
    await act('guide:panel')
    mark('guide', 'manual', 'panel')
    await act('go:panel', 0.67)
    mark('play', null, 'ready')
    await key('e', 'touch:use', 0.56)
    mark('panel', null, 'insert')
    await act('insert')
    for (const [d, n] of [...PIN].entries()) for (let i = 0; i < Number(n); i++) await hit('code' + d)
    mark('panel', 'breaker')
    await hit('breaker')
    await tick(1.2)
    await top(null)
    assert.ok(await read(() => qa.demoVerified))
    mark('play', null, 'checked')
    await key('g', 'act:guide')
    mark('guide')
    await act('story')
    mark('play')
    await key('1', 'act:cycle', 0.35)
    const changed = await exportState()
    assert.notEqual(changed.state.kit.mode, await read(() => qa.readSlot(true).state.kit.mode))
    await act('manualLoad')
    await top(null)
    mark('play', null, 'loaded')
    const restored = await exportState()
    assert.deepEqual(restored.state.progress, await read(() => qa.readSlot(true).state.progress))
    assert.deepEqual(errors, [])
    return trace
  } finally {
    await close()
  }
}

export async function releaseTest({
  gl = false,
  mobile = false,
  screenshot = false,
  width = 1366,
  height = 768,
} = {}) {
  const options = { gl, mobile, width, height }
  const trace = await calibrate(options)
  const { start, page, close, errors, read, warnings, snap } = await openLab({
    ...options,
    screenshot,
    file: 'build/EchoLab.html',
  })
  const shot = async (name) => {
    if (!screenshot) return
    await page.waitForTimeout(195)
    await snap((mobile ? (width < height ? 'portrait-' : 'compact-') : 'release-') + name)
  }
  const timeline = {}
  const painted = async (pattern) =>
    page.waitForFunction((source) => new RegExp(source).test(hudLines.join('\n')), pattern.source, {
      timeout: 15000,
    })
  const storage = async (suffix) =>
    read((s) => Object.entries(localStorage).find(([key]) => key.endsWith(s))?.[1], suffix)
  let lock, manual, step
  const exports = []
  const clock = Date.now()
  try {
    await start()
    timeline.readyMs = Date.now() - clock
    const backend = await read(() => document.body.dataset.backend)
    assert.match(backend, /^webgpu$|^webgl2$/)
    if (gl) assert.equal(backend, 'webgl2')
    assert.equal(await read(() => 'qa' in window), false)
    for (const event of trace) {
      step = event
      if (event.key) await page.keyboard.press(event.key)
      else if (event.id === 'act:export-file') {
        const [download] = await Promise.all([page.waitForEvent('download'), inputAt(page, mobile, event)])
        exports.push(JSON.parse(await readFile(await download.path(), 'utf8')).data)
      } else if (!event.screen) await inputAt(page, mobile, event)
      else {
        await page.waitForFunction((s) => document.body.dataset.state === s, event.screen, { timeout: 18000 })
        await canvasOnly(page)
        switch (event.check) {
          case 'intro':
            await painted(/02:17|校准音录/)
            timeline.openingMs = Date.now() - clock
            lock = await read(() => document.pointerLockElement?.id || null)
            if (!mobile) assert.equal(lock, 'scene')
            break
          case 'room':
            await page.waitForFunction(() => hudLines.length && !hudLines.some((s) => s.includes('跳过')))
            break
          case 'front':
            await painted(/(?:^|\n)\s*A\s*(?:面|\/|·|\n|$)/)
            break
          case 'back':
            await painted(/(?:^|\n)\s*B\s*(?:面|\/|·|\n|$)/)
            break
          case 'saved':
            manual = await storage('.manual')
            assert.ok(manual && JSON.parse(manual).d.state.pose)
            break
          case 'settings':
            assert.equal(JSON.parse(await storage('.preferences')).d.subtitles, false)
            break
          case 'restored':
            assert.equal(JSON.parse(await storage('.preferences')).d.subtitles, true)
            break
          case 'panel':
            await painted(/接通电路/)
            break
          case 'insert':
            await painted(/装入保险管|保险座空缺/)
            break
          case 'ready':
            await painted(/配电箱/)
            break
          case 'checked':
            await painted(/✓|已完成|已通过/)
            break
          case 'loaded':
            await painted(/已读取手动存档/)
            assert.equal(await storage('.manual'), manual)
            assert.ok(!(await read(() => hudLines.join(''))).includes('接通电路'))
            break
        }
        // A screen can be selected before its projected controls stop moving.
        await page.waitForFunction(
          () => document.getElementById('scene')?.getAttribute('aria-busy') !== 'true',
          null,
          { timeout: 15000 },
        )
        if (event.shot) await shot(event.shot)
      }
      // Let the real engine paint the next layout before another input.
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
    }
    const saved = JSON.parse(manual).d
    assert.equal(exports.length, 2)
    const [changed, restored] = exports
    assert.notEqual(changed.state.kit.mode, saved.state.kit.mode)
    assert.equal(restored.state.kit.mode, saved.state.kit.mode)
    assert.deepEqual(restored.state.progress, saved.state.progress)
    assert.deepEqual(restored.bag, saved.bag)
    for (const axis of ['x', 'z'])
      assert.ok(Math.abs(restored.state.pose[axis] - saved.state.pose[axis]) < 0.01)
    timeline.durationMs = Date.now() - clock
    assert.deepEqual(errors, [])
    return { width, height, mobile, gl, backend, lock, timeline, restored: true, warnings }
  } catch (e) {
    console.log(
      'release',
      step,
      await read(() => [document.body.dataset.state, hudLines.slice(-10)]).catch(() => null),
    )
    await shot('failure').catch(() => {})
    throw e
  } finally {
    await close()
  }
}
if (process.argv[1]?.endsWith('release.mjs')) {
  const mobile = process.argv.includes('--mobile')
  console.log(
    await releaseTest({
      gl: process.argv.includes('--gl'),
      screenshot: true,
      mobile,
      ...(mobile ? { width: 844, height: 390 } : {}),
    }),
  )
}
