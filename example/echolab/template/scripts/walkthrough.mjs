import { openLab } from './driver.mjs'
import { PIN, NOTES, tuneKeys, playbackTime } from './inputs.mjs'
import assert from 'node:assert/strict'

// Closed-loop keyboard control. The test reads the current pose only for
// navigation. No teleports, preset items, puzzle flags or event injection.
export async function walkthrough({ gl = false, screenshot = false, camera = 'body' } = {}) {
  const { start, errors, warnings, state, tick, snap, press, hold, read, use, takeReel, top, close } =
    await openLab({
      gl,
      screenshot,
    })
  const path = []
  let tune, rates
  const move = async (x, z, metres = 0) => {
    const start = await state()
    const [sx, sz] = start.pos
    await look(Math.atan2(sx - x, sz - z), -0.09)
    const length = Math.hypot(sx - x, sz - z) + metres
    await hold('w', length / tune.walkSpeed + (camera === 'body' ? 0.01923 : 0.033), 0.49)
    const s = await state()
    const miss = Math.hypot(s.pos[0] - x, s.pos[1] - z)
    path.push({ target: [x, z], position: s.pos.slice(0, 2), elapsed: s.elapsed })
    assert.ok(miss < 0.123, 'path missed ' + JSON.stringify(path.at(-1)))
  }
  const look = async (yaw, pitch = 0) => {
    const s = await state()
    const dx = Math.atan2(Math.sin(s.pos[2] - yaw), Math.cos(s.pos[2] - yaw)),
      dy = s.pos[3] - pitch
    if (Math.abs(dx) > 0.001)
      await hold(dx > 0 ? 'ArrowRight' : 'ArrowLeft', Math.abs(dx) / rates.horizontal, 0.022)
    if (Math.abs(dy) > 0.001)
      await hold(dy > 0 ? 'ArrowDown' : 'ArrowUp', Math.abs(dy) / rates.vertical, 0.022)
    await tick(0.146)
  }
  const face = async (x, y, z) => {
    const [sx, sz] = (await state()).pos
    await look(Math.atan2(sx - x, sz - z), Math.atan2(y - tune.eye, Math.hypot(sx - x, sz - z)))
  }
  try {
    const info = await start()
    await press('Enter', 8.39)
    await top(null)
    if (camera === 'classic') await press('v', 0.64)
    const cfg = await read(() => ({ camera: qa.cameraMode, tune: qa.fp.tune, rates: qa.input.rates }))
    assert.equal(cfg.camera, camera)
    tune = cfg.tune
    rates = cfg.rates
    assert.equal((await state()).sequence, null)
    await snap('arrival')
    await move(-1.838, 1.872)
    await face(-1.85, 0.963, 0.448)
    await use('tape')
    await press('b', 0.89)
    await press('Escape')
    await face(-1.318, 0.96, 0.449)
    await use('core')
    await face(-2.69, 0.962, 0.471)
    await use('memo')
    await press('Escape', 5.9)
    await move(-4.138, 2.087)
    await move(-4.09, 0.56)
    await face(-5.316, 0.764, 0.556)
    await use('drawer', 1.13)
    await face(-5.121, 0.754, 0.556)
    await use('cap')
    await press('Tab')
    for (let i = 0; i < 12 && (await read(() => qa.ui.selected)) !== 'core'; i++) await press('d')
    assert.equal(await read(() => qa.ui.selected), 'core')
    await press('Enter')
    assert.ok((await state()).inventory.fuse)
    await press('Tab')
    await move(-4.14, -2.497)
    await move(-0.38, -3.633)
    await face(-0.43, 1.063, -5.104)
    await use('door', 0.438)
    assert.ok(!(await state()).board.unlocked)
    await snap('locked')
    await move(3.42, -3.344)
    await face(3.43, 1.37, -4.684)
    await use('panel')
    await press('e')
    for (const k of PIN) await press(k)
    await press('Enter', 0.986)
    await top(null)
    await move(4.15, -1.68)
    await face(5.45, 1.24, -1.62)
    await use('radio')
    await tuneKeys(press)
    await press('Space', playbackTime)
    for (const k of NOTES) await press(String(k))
    await tick(1.78)
    await top(null)
    await move(-0.341, -3.657)
    await face(-0.43, 1.057, -5.114)
    await press('1', 0.75)
    await use('door', 0.492)
    await snap('lock-action')
    await tick(0.4)
    await use('door', 1.97)
    await move(0.037, -6.965)
    await move(-1.234, -8.127)
    await face(-2.54, 1.051, -8.164)
    await use('photo')
    await hold('e', 2.933)
    await press('Escape')
    await move(0.08, -9.597)
    await look(0, -0.039)
    await snap('passage')
    await move(0.08, -16.378, 5.04)
    await face(0, 1.439, -17.602)
    await takeReel()
    const retrieved = await state()
    assert.equal(retrieved.board.reel, true)
    await look(Math.PI, 0)
    await snap('escape')
    await hold('Shift+w', camera === 'body' ? 9.81 : 5.792, 0.43)
    const safe = await state()
    assert.ok(safe.pos[1] > 4.91 && safe.checked.includes('chase'))
    await face(0.387, 1.217, 7.19)
    await snap('duty')
    await use('archive')
    await press('s')
    assert.equal(await read(() => qa.readSlot(true)?.state.progress.reel), true)
    await press('Enter', 7.06)
    await top('ending')
    const end = await state()
    assert.ok(end.board.finished && end.board.photo && end.board.memo && end.board.hall === 2)
    assert.deepEqual(errors, [])
    return {
      info,
      warnings,
      keyboardOnly: true,
      camera,
      path,
      total: end.elapsed,
      completed: end.board,
      checks: end.checked,
    }
  } catch (err) {
    console.log('Trace', path.at(-1), await state().catch(() => null))
    await snap('walkthrough-failed').catch(() => {})
    throw err
  } finally {
    await close()
  }
}
if (process.argv[1]?.endsWith('walkthrough.mjs'))
  console.log(
    await walkthrough({ gl: process.argv.includes('--gl'), screenshot: process.argv.includes('--shots') }),
  )
