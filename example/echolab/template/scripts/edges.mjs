import assert from 'node:assert/strict'
import { openLab } from './driver.mjs'
import { tuneKeys, NOTES, playbackTime } from './inputs.mjs'

// Boundary cases use real browser input and a fixed simulation step. A pose
// reposition is used to reach the refill desk without entering another demo.
export async function edges({ gl = false, screenshot = false } = {}) {
  const {
    start,
    errors,
    warnings,
    read,
    setting,
    ids,
    tick,
    act,
    demo,
    use,
    top,
    snap,
    press,
    hold,
    close,
    place,
    state,
    item,
  } = await openLab({ gl, screenshot })
  const tests = []
  try {
    const info = await start()
    await act('guide')
    await demo('walk')
    await hold('Shift+w', 0.72)
    await press('c', 0.39)
    assert.equal(await read(() => qa.demoVerified), false)
    await press('x')
    assert.equal(await read(() => qa.demoVerified), true)
    await press('n')
    assert.equal((await state()).demo, 'inspect')
    await demo('walk')
    assert.equal(await read(() => qa.demoVerified), false)
    assert.ok((await state()).checked.includes('walk'))
    tests.push('next station and per-attempt check state')

    await hold('w', 0.27)
    await read(() => window.dispatchEvent(new Event('blur')))
    await top('pause')
    const paused = await state()
    await tick(6.75)
    assert.equal((await state()).elapsed, paused.elapsed)
    assert.deepEqual((await state()).kit, paused.kit)
    await act('settings')
    await act('tab:body')
    await setting('motion', 0)
    await act('back')
    await act('back')
    await press('x')
    assert.equal(await read(() => qa.rig.state.trauma), 0)
    tests.push('focus loss, pause, zero camera impulse')

    await demo('case')
    await item('cap')
    await act('use-item')
    await top('bag')
    await press('n')
    assert.equal((await state()).demo, 'panel')
    await top(null)
    tests.push('advance from the open case with a single shortcut')

    await use('panel')
    await press('e')
    await press('8')
    await act('review-tape', 0.99)
    await top('inspect')
    await act('plus')
    const view = () => read(() => [qa.ui.stage.zoom, ...qa.ui.stage.preview.quaternion.toArray()])
    const savedView = await view()
    assert.ok(savedView[0] > 1 && (await read(() => qa.ui.stage.viewingBack)))
    await press('g')
    await tick(7)
    await press('g')
    assert.deepEqual(await view(), savedView)
    await press('Escape')
    await top('panel')
    assert.ok(await read(() => qa.s.progress.fuse && qa.code[0] === 8 && qa.codeCursor === 1))
    await press('Escape')
    tests.push(
      'check the cassette at the breaker and retain wheel, fuse, zoom and orientation through the manual',
    )

    const toggle = async (name) => {
      await press('Escape')
      await act('settings')
      await act('tab:audio')
      await setting(name)
      await act('back')
      await act('back')
    }
    await toggle('subtitles')
    assert.equal(await read(() => qa.settings.subtitles), false)
    await demo('radio')
    await use('radio')
    await tuneKeys(press)
    await press('Space', 0.195)
    assert.ok(
      await read(() => hudLines.some((line) => line.replace(/\s/g, '').includes(qa.sub.replace(/\s/g, '')))),
    )
    assert.equal((await state()).caption, '♪  ' + NOTES[0])
    await press('g')
    const head = await read(() => qa.playback)
    assert.equal(head?.i, 1)
    await tick(3.78)
    assert.deepEqual(await read(() => qa.playback), head)
    await press('g', 0.668)
    await top('radio')
    assert.equal((await state()).caption, '♪  ' + NOTES[1])
    const secondNote = await read(() => qa.playback)
    await press('p', 5)
    await top('pause')
    assert.deepEqual(await read(() => qa.playback), secondNote)
    await press('p')
    await top('radio')
    await press('b', 1.05)
    await top('inspect')
    assert.ok(await read(() => qa.playback.i === 2 && qa.ui.stage.viewingBack))
    await press('Escape', playbackTime)
    assert.equal(await read(() => qa.playback), null)
    await press('Escape')
    await toggle('subtitles')
    await toggle('soundHints')
    await use('radio')
    await press('Space', 0.236)
    assert.equal((await state()).caption, '')
    assert.equal(await read(() => hudLines.some((line) => line.includes('♪'))), false)
    await press('Escape')
    assert.equal(await read(() => qa.playback), null)
    await toggle('soundHints')
    tests.push('independent captions, paused tape playhead and real receiver exit')

    await demo('lore')
    const desk = (await state()).pos
    await place(-1.83, 1.98, 0, -0.421)
    await use('tape')
    await press('Escape')
    await place(-1.318, 1.937, 0, -0.419)
    await use('core')
    await place(...desk)
    await use('memo')
    await press('Escape', 2.26)
    assert.ok(
      await read(
        () =>
          qa.lab.live.tape.visible && qa.lab.live.core.visible && qa.bag.has('core') && qa.bag.has('tape'),
      ),
    )
    await snap('memory-desk')
    await press('Space', 1.27)
    assert.ok(
      await read(
        () =>
          !qa.lab.live.tape.visible &&
          !qa.lab.live.core.visible &&
          !qa.lab.live.tapeShadow.visible &&
          qa.bag.has('core') &&
          qa.bag.has('tape'),
      ),
    )
    tests.push('flashback restores recorded props only for the duration of the shot')

    await demo('light')
    const placements = await read(() => {
      const base = qa.capture()
      const fits = (x, z, travel) => {
        const data = structuredClone(base)
        Object.assign(data.state.pose, { x, z })
        Object.assign(data.state.progress, travel)
        return qa.canRestore(data)
      }
      const bounds = () =>
        [qa.lab.doorBody, qa.lab.drawerBody].map((id) => {
          const box = qa.lab.world.colliders[id]
          return [box.minX, box.maxX, box.minZ, box.maxZ]
        })
      const before = bounds()
      const results = [
        fits(0, -5.4, { door: 0 }),
        fits(0, -5.4, { door: 1 }),
        fits(-4.91, 0.556, { drawer: 1 }),
        fits(-4.91, 0.556, { drawer: 0 }),
        fits(-2, 0, {}),
        fits(0, -7, {}),
      ]
      return { results, before, after: bounds() }
    })
    assert.deepEqual(placements.results, [false, true, false, true, false, true])
    assert.deepEqual(placements.before, placements.after)
    tests.push('prospective door and drawer bounds reject trapped loads without moving live collision')

    await demo('drawer')
    await place(-4.86, 0.556, Math.PI / 2, -1.067)
    await use('drawer', 1.46)
    const constrained = await state()
    assert.ok(constrained.board.drawer > 0.38 && constrained.board.drawer < 0.5)
    assert.ok(Math.abs(constrained.pos[0] + 4.86) < 0.01)
    assert.equal(await read(() => qa.sound.tracks.has('drawer')), false)
    await place(-4.09, 0.556, Math.PI / 2, -0.663)
    await use('drawer', 0.47)
    assert.equal(await read(() => qa.sound.tracks.has('drawer')), true)
    await tick(1.4)
    assert.equal((await state()).board.drawer, 1)
    await hold('w', 1.08, 0.28)
    assert.ok((await state()).pos[0] > -4.61, 'open drawer blocks the body')
    assert.equal(await read(() => qa.sound.tracks.size), 0)
    tests.push('drawer sweep stops short, opens after stepping back, blocks forward movement and goes quiet')

    await demo('light')
    await press('2')
    for (let i = 0; i < 3; i++) {
      await press('f')
      await press('f')
    }
    assert.equal((await state()).kit.matches, 0)
    await press('f')
    await press('2')
    assert.equal((await state()).kit.mode, 'none')
    await press('4')
    await tick(68.13)
    assert.equal((await state()).kit.scope, 0)
    assert.equal((await state()).kit.mode, 'none')
    await press('3')
    await press('4')
    assert.equal((await state()).kit.mode, 'lighter')
    await press('Tab')
    for (const id of ['cell', 'oil']) {
      await item(id)
      await act('use-item')
    }
    const changed = await state()
    assert.equal(changed.kit.matches, 4)
    assert.equal(changed.kit.scope, 1)
    assert.ok(!changed.inventory.cell && !changed.inventory.oil)
    await press('Tab')
    await place(0.39, 6.09, Math.PI, -0.28)
    await use('archive')
    await act('resupply')
    const fresh = await state()
    assert.ok(fresh.inventory.cell && fresh.inventory.oil)
    await act('back')
    tests.push('light exhaustion, alternate source and resupply')

    await demo('hide')
    await use('locker')
    await press('Escape')
    await top('pause')
    assert.ok(!(await ids()).includes('act:save'))
    if (
      await read(() => {
        const r = qa.ui.region('act:saves')
        return r && !r.disabled
      })
    ) {
      await act('saves')
      await top('saves')
      assert.ok(
        await read(() => {
          const r = qa.ui.region('act:save')
          return !r || r.disabled
        }),
      )
      await act('back')
      await top('pause')
    }
    await press('Escape')
    await hold('q', 5.927)
    assert.ok(await read(() => qa.gasp > 0 && !qa.hold && qa.breathSuccess))
    await press('e')
    await top(null)
    tests.push('hiding, unavailable save and breath exhaustion')

    await demo('chase')
    await hold('e', 1.33)
    assert.ok((await state()).board.reel)
    await tick(10.41)
    await top('caught')
    await snap('lost')
    await act('retry')
    await top(null)
    assert.equal((await state()).demo, 'chase')
    assert.ok(!(await state()).board.reel)
    tests.push('pursuit and retry without duplicated items')
    await press('g')
    await act('story')
    await top('title')
    await start(true)
    assert.ok((await state()).checked.includes('walk'))
    assert.equal(await read(() => qa.settings.motion), 0)
    assert.equal(await read(() => qa.readSlot()), null)
    assert.equal(await read(() => qa.readSlot(true)), null)
    tests.push('settings and checklist survive reload while demo saves do not')
    assert.deepEqual(errors, [])
    return { info, warnings, tests }
  } catch (err) {
    console.error('Edge failure', tests, await state().catch(() => null))
    throw err
  } finally {
    await close()
  }
}
if (process.argv[1]?.endsWith('edges.mjs'))
  console.log(await edges({ gl: process.argv.includes('--gl'), screenshot: true }))
