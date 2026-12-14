import { openLab } from './driver.mjs'
import { PIN, HZ, NOTES, tuneKeys, playbackTime, wrongCode } from './inputs.mjs'
import assert from 'node:assert/strict'

export async function route({ gl = false, screenshot = false } = {}) {
  const {
    page,
    box,
    ids,
    read,
    start,
    errors,
    warnings,
    state,
    tick,
    snap,
    press,
    hold,
    act,
    item,
    place,
    use,
    takeReel,
    top,
    close,
    hit,
  } = await openLab({ gl, screenshot })
  try {
    const info = await start()
    await act('start', 0.75)
    await snap('intro')
    await press('Space', 1.32)
    await top(null)
    assert.equal(
      (await ids()).some((id) => id.startsWith('touch:')),
      false,
    )
    await snap('entrance')
    await place(-1.83, 1.98, 0, -0.421)
    await use('tape')
    await top('inspect')
    await press('b', 0.8)
    assert.equal(await read(() => qa.ui.seenBack), true)
    await snap('cassette')
    await press('Escape')
    await place(-1.318, 1.937, 0, -0.419)
    await use('core')
    await place(-4.09, 0.56, 1.57, -0.5)
    await use('drawer', 0.89)
    await use('cap')
    await press('Tab')
    await top('bag')
    await item('core')
    await snap('equipment')
    await act('use-item')
    assert.ok((await state()).inventory.fuse)
    await press('Tab')
    await top(null)
    console.log('fuse packed')
    await place(3.42, -3.24, 0, -0.145)
    await use('panel')
    await top('panel')
    await hit('fuse')
    assert.equal((await state()).board.fuse, true)
    for (const k of wrongCode) await press(k)
    await press('Enter')
    await top('panel')
    await tick(0.064)
    assert.ok(await read(() => qa.device.lever(false) > 0.73))
    await tick(0.398)
    assert.equal(await read(() => qa.device.lever(false)), 0)
    for (const k of PIN) await press(k)
    await tick(0.37)
    await snap('breaker')
    await press('Enter', 0.293)
    await snap('connected')
    await tick(0.66)
    await top(null)
    assert.equal((await state()).board.power, true)
    await press('Escape')
    await act('save')
    const [download] = await Promise.all([page.waitForEvent('download'), act('export-file')])
    const exportPath = await download.path()
    if ((await state()).top === 'saves') await act('back')
    const original = await read(() => JSON.stringify([qa.readSlot(), qa.readSlot(true)]))
    await act('guide')
    await act('guide:save')
    await act('go:save')
    await use('archive')
    await act('save')
    await press('Escape')
    await press('g')
    await act('story')
    assert.equal(await read(() => JSON.stringify([qa.readSlot(), qa.readSlot(true)])), original)
    await top(null)
    await press('Escape')
    await press('Escape')
    await top(null)
    console.log('power + manual')
    await place(4.15, -1.63, -1.57, -0.31)
    await use('radio')
    await top('radio')
    await tuneKeys(press)
    assert.equal((await state()).frequency, HZ)
    await press('Space', 0.76)
    await snap('tuning')
    await tick(playbackTime - 0.76)
    for (const k of NOTES) await hit('note' + (k - 1))
    await tick(0.56)
    assert.ok(await read(() => qa.lab.live.releasedKey.visible && qa.device.eject === 1))
    await snap('released-key')
    await tick(1.18)
    await top(null)
    assert.ok((await state()).inventory.key)
    console.log('calibrated')
    await place(-0.33, -3.56, 0.065, -0.35)
    await use('door', 0.39)
    await snap('turn-key')
    assert.ok((await state()).board.unlocked)
    await use('door', 1.95)
    assert.ok((await state()).board.door > 0.95)
    console.log('door open')
    await place(0.1, -3.89, 0, -0.06)
    await hold('w', 16.45 / (await read(() => qa.fp.tune.walkSpeed)))
    const h = await state()
    console.log('corridor', h.pos, h.board, h.hover, h.threat)
    assert.equal(h.board.hall, 2)
    await place(0, -16.32, 0, -0.22)
    await takeReel()
    assert.ok((await state()).board.reel)
    await snap('retrieval')
    await place(0.05, -16.2, Math.PI, 0)
    await hold('Shift+w', 9.72)
    const end = await state()
    console.log('return', end.pos, end.checked, end.threat)
    assert.ok(end.checked.includes('chase'))
    await place(0.39, 6.09, Math.PI, -0.28)
    await use('archive')
    await act('finish', 7.29)
    await top('ending')
    await snap('ending')
    await act('title')
    await start(true)
    await act('saves')
    await act('load')
    await top('confirm')
    await act('accept-load')
    assert.ok((await state()).board.finished)
    await press('Escape')
    await act('manualLoad')
    const resumed = await state()
    assert.ok(resumed.board.power && !resumed.board.radio && !resumed.inventory.key && resumed.inventory.tape)
    console.log('restore pass')
    await press('Escape')
    await act('title')
    if (!(await ids()).includes('act:import-file')) await act('saves')
    const importOwner = (await state()).top
    const choose = async (value) => {
      const [picker] = await Promise.all([page.waitForEvent('filechooser'), act('import-file')])
      await picker.setFiles(value)
    }
    await choose({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{bad') })
    await page.waitForFunction(() => qa.alertText.startsWith('无法读取'))
    await top(importOwner)
    const slots = await read(() => [qa.readSlot(), qa.readSlot(true)])
    const obstructed = structuredClone(slots[1])
    Object.assign(obstructed.state.pose, { x: -2, z: 0 })
    await choose({
      name: 'inside-desk.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'echo-lab', version: 1, data: obstructed })),
    })
    await page.waitForFunction(() => qa.alertText.includes('场景障碍物'))
    await top(importOwner)
    assert.deepEqual(await read(() => [qa.readSlot(), qa.readSlot(true)]), slots)
    await choose(exportPath)
    await page.waitForFunction(() => qa.top === 'import')
    await tick()
    await box('act:accept-import')
    await top('import')
    await act('accept-import')
    await top(null)
    const imported = await state()
    assert.ok(imported.board.power && !imported.board.radio && imported.inventory.tape)
    console.log('demo isolation and backup file pass')
    assert.deepEqual(errors, [])
    return { info, warnings, checked: end.checked, restored: true }
  } catch (err) {
    console.error('Failure', await state().catch(() => null))
    await snap('failure').catch(() => {})
    throw err
  } finally {
    await close()
  }
}
if (process.argv[1]?.endsWith('route.mjs'))
  console.log(
    await route({ gl: process.argv.includes('--gl'), screenshot: process.argv.includes('--shots') }),
  )
