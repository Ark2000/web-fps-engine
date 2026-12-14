import { STATIONS } from '../src/guide.js'
import { assertViewLight, readView } from './comparison.mjs'
import { openLab } from './driver.mjs'
import assert from 'node:assert/strict'

// Chromium generates native touch -> pointer events, including capture and
// cancellation. No direct dispatch to the game's input or inventory objects.
export async function touchTest({ gl = false, screenshot = false } = {}) {
  const {
    start,
    box: region,
    click: tap,
    act: action,
    read,
    errors,
    close,
    page,
    top,
    state,
    tick,
    settleView,
    snap,
    warnings,
  } = await openLab({
    gl,
    screenshot,
    width: 844,
    height: 390,
    mobile: true,
  })
  try {
    const info = await start()
    assert.equal(info.coarse, true)
    const send = await page.context().newCDPSession(page)
    const gesture = async (type, pts, dt = 0.04) => {
      await send.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: pts.map(([x, y], id) => ({ x, y, id: id + 1, radiusX: 4, radiusY: 4, force: 1 })),
      })
      await tick(dt)
    }
    const guide = await region('act:guide'),
      startButton = await region('act:start')
    await gesture('touchStart', [[guide.px, guide.py]])
    await gesture('touchMove', [[startButton.px, startButton.py]])
    await gesture('touchEnd', [])
    await top('title')
    await action('guide')
    await action('go:walk')
    await top(null)
    const before = await state()
    await gesture('touchStart', [
      [206, 218],
      [571, 211],
    ])
    await gesture(
      'touchMove',
      [
        [206, 142],
        [654, 201],
      ],
      0.71,
    )
    const during = await state()
    assert.ok(during.pos[1] < before.pos[1] - 0.62, 'touch joystick')
    assert.ok(Math.abs(during.pos[2] - before.pos[2] + (83 * 2.7) / 390) < 0.006, 'touch yaw in radians')
    assert.ok(Math.abs(during.pos[3] - before.pos[3] - (10 * 2.7) / 390) < 0.006, 'touch pitch in radians')
    await gesture('touchCancel', [])
    await tick(0.9)
    const stopped = await state()
    await tick(0.5)
    assert.ok(Math.abs((await state()).pos[1] - stopped.pos[1]) < 0.01, 'released joystick')
    await tap('touch:camera', 0.84)
    const classic = await read(readView)
    assert.equal(classic.mode, 'classic')
    await gesture('touchStart', [[572, 233]])
    await gesture('touchMove', [[655, 223]], 0.27)
    await gesture('touchEnd', [])
    const old = await read(readView)
    assert.ok(Math.abs(old.foot[2] - classic.foot[2] + (83 * 2.16) / 390) < 0.002)
    await tap('touch:camera', 0.8)
    await tap('touch:replay', 0.82)
    assert.equal((await read(readView)).mode, 'classic')
    await tap('touch:camera', 0.22)
    assert.equal((await read(readView)).mode, 'body')
    await snap('camera-touch')
    await tap('touch:replay', 0.93)
    assert.equal(await read(() => qa.compare), null)
    await action('guide')
    await action('guide:inspect')
    await action('go:inspect')
    const beforeUse = await read(() => window.contacts.length)
    await tap('touch:use', 3 / 60)
    await top('inspect')
    assert.deepEqual(
      await read((n) => window.contacts.slice(n), beforeUse),
      ['tape'],
      'single touch activation',
    )
    const box = await region('specimen'),
      x = box.x + box.width / 2,
      y = box.y + box.height / 2
    const q = await read(() => qa.ui.stage.preview.quaternion.toArray())
    await gesture('touchStart', [
      [x - 36, y],
      [x + 36, y],
    ])
    for (let i = 1; i <= 6; i++) {
      const dx = 36 + i * 5,
        dy = i * 4
      await gesture('touchMove', [
        [x - dx, y + dy],
        [x + dx, y - dy],
      ])
    }
    await gesture('touchEnd', [])
    const zoom = await read(() => qa.ui.stage.zoom)
    assert.ok(zoom > 1.45 && zoom <= 2.8, zoom)
    assert.notDeepEqual(await read(() => qa.ui.stage.preview.quaternion.toArray()), q)
    await snap('touch-zoom')
    await action('back')
    await action('guide')
    await action('guide:case')
    await action('go:case')
    await top('bag')
    // At this width Examine overlaps the next panel's Flip button. A click
    // retargeted by the browser must not turn the object before the next tap.
    await action('examine')
    await top('inspect')
    await tick(0.9)
    assert.equal(await read(() => qa.ui.stage.viewingBack), false, 'initial side after touch release')
    await action('flip')
    await tick(0.9)
    assert.equal(await read(() => qa.ui.stage.viewingBack), true, 'first intentional flip')
    await action('flip')
    await tick(0.9)
    assert.equal(await read(() => qa.ui.stage.viewingBack), false, 'return to front')
    await action('back')
    await top('bag')
    const item = await region('item:tape'),
      cell = item.width / 2
    const row = (await state()).inventory.tape.y
    await gesture('touchStart', [[item.x + cell, item.y + cell / 2]])
    await gesture('touchMove', [[item.x + cell, item.y + cell * 2.5]])
    await gesture('touchEnd', [])
    assert.equal((await state()).inventory.tape.y, row + 2)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(135)
    await tick(0.23)
    const slot = await region('item:tape')
    assert.ok(
      slot.x > 0 && slot.x + slot.width < 390 && slot.y > 0 && slot.y + slot.height < 844,
      'slot after rotation',
    )
    await action('rotate')
    assert.ok((await state()).inventory.tape.rot)
    await snap('touch-rotated')
    await action('rotate')
    assert.equal((await state()).inventory.tape.rot, false)
    const button = await region('act:rotate')
    await gesture('touchStart', [[button.x + button.width * 0.5, button.y + button.height * 0.5]])
    await gesture('touchCancel', [])
    assert.equal((await state()).inventory.tape.rot, false)
    await action('back')
    await action('guide')
    await action('guide:walk')
    await action('go:walk')
    await tick(1.31)
    const portrait = await read(readView)
    assert.equal(portrait.fov, 83, JSON.stringify(portrait))
    assert.ok(
      portrait.visible && Math.abs(portrait.pivot[0]) < 0.98 && Math.abs(portrait.pivot[1]) < 1.05,
      JSON.stringify(portrait),
    )
    assertViewLight(portrait, 'torch', 1e-6)
    assert.ok(portrait.aimError < 1e-7)
    await snap('camera-portrait')
    await tap('touch:replay', 1.28)
    const fromLens = await read(readView)
    await tap('touch:camera', 0.11)
    const duringSwap = await read(readView)
    assert.equal(duringSwap.mode, 'body')
    assert.ok(duringSwap.fov > fromLens.fov && duringSwap.fov < 83, JSON.stringify(duringSwap))
    // This touch check needs the settled lens. Timed comparison tests
    // continue to sample the original replay clock.
    await settleView(true)
    const portraitB = await read(readView)
    assert.equal(portraitB.mode, 'body')
    assert.equal(portraitB.fov, 83)
    await snap('camera-touch-portrait')
    await tap('touch:replay', 0.75)
    await send.detach()
    // Tap every marker at its actual centre. Searching for a free corner
    // would conceal overlapping targets on small landscape screens.
    await page.setViewportSize({ width: 568, height: 320 })
    await page.waitForTimeout(135)
    await tick(0.23)
    await action('guide')
    await action('plan')
    const mapTaps = []
    for (const { id } of STATIONS) {
      const point = await read((name) => {
        const r = qa.ui.region(name)
        if (!r) return null
        const x = Math.floor(r.left + r.width / 2),
          y = Math.floor(r.top + r.height / 2)
        return { x, y, hit: qa.ui.at(x, y)?.id }
      }, 'act:guide:' + id)
      assert.ok(point, 'Missing map marker ' + id)
      assert.equal(point.hit, 'act:guide:' + id, '568x320 map centre ' + id + ' hit ' + point.hit)
      await page.touchscreen.tap(point.x, point.y)
      await tick(0.1)
      assert.equal(await read(() => qa.ui.guideID), id)
      mapTaps.push(id)
    }
    assert.equal(mapTaps.length, 18)
    assert.deepEqual(errors, [])
    return {
      info,
      warnings,
      moved: before.pos[1] - during.pos[1],
      turned: during.pos[2] - before.pos[2],
      zoom,
      orientation: true,
      mapTaps,
      classicDrag: old.foot[2] - classic.foot[2],
      portrait,
      portraitB,
      inspectFaces: ['A', 'B', 'A'],
    }
  } finally {
    await close()
  }
}
if (process.argv[1]?.endsWith('touch.mjs'))
  console.log(await touchTest({ screenshot: true, gl: process.argv.includes('--gl') }))
