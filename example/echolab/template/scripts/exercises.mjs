import { contactProjection } from './foreground.mjs'
import { openLab } from './driver.mjs'
import { PIN, HZ, NOTES, playbackTime } from './inputs.mjs'
import { STATIONS } from '../src/guide.js'
import assert from 'node:assert/strict'
export async function exercises({ gl = false, screenshot = false } = {}) {
  const {
    page,
    box,
    click,
    ids,
    setting,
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
    demo,
    done,
  } = await openLab({ gl, screenshot })
  const contacts = {}
  const audio = {},
    results = []
  const drag = async (x, y, dx, dy, t = 0.35, view, gripShot) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await tick(0.096)
    if (gripShot) {
      await tick(0.17)
      await snap(gripShot)
    }
    for (let j = 1; j <= 12; j++) {
      await page.mouse.move(x + (dx * j) / 12, y + (dy * j) / 12)
      await tick(t / 12)
      if (j === 8 && view === 'grab-drawer') contacts.drawer = await contactProjection(read, 'drawer')
      if (j === 8 && view) await snap(view)
    }
    await page.mouse.up()
    await tick(0.34)
  }
  const verify = async (id) => {
    await done(id)
    results.push(id)
  }
  const rms = async () =>
    read(async () => {
      const { ctx, master } = qa.sound.engine,
        analyser = ctx.createAnalyser()
      analyser.fftSize = 2048
      master.connect(analyser)
      const a = new Float32Array(analyser.fftSize)
      await new Promise((resolve) => setTimeout(resolve, 186))
      analyser.getFloatTimeDomainData(a)
      master.disconnect(analyser)
      return Math.sqrt(a.reduce((v, n) => v + n * n, 0) / a.length)
    })
  try {
    const info = await start()
    await snap('cover')
    await act('guide')
    await snap('guide')
    await demo('walk')
    await tick(0.45)
    await snap('walk')
    audio.rms = await rms()
    assert.ok(audio.rms > 0.0001)
    assert.equal(
      (await ids()).some((id) => id.startsWith('touch:')),
      false,
    )
    await press('x', 0.17)
    assert.ok(await read(() => qa.rig.state.trauma > 0.38))
    await tick(0.96)
    assert.ok(await read(() => qa.rig.state.trauma === 0))
    await hold('Shift+w', 0.978)
    const stamina = await read(() => qa.s.vitals.stamina)
    assert.ok(stamina < 0.95)
    await page.keyboard.down('c')
    await tick(0.56)
    assert.ok(await read(() => qa.rig.state.eyeHeight < 1.21))
    await page.keyboard.up('c')
    await tick(0.62)
    assert.ok(await read(() => qa.rig.state.eyeHeight > 1.53 && !qa.fp.state.crouch))
    await verify('walk')
    await demo('inspect')
    await use('tape')
    await top('inspect')
    const b = await box('specimen')
    await drag(b.x + b.width * 0.48, b.y + b.height * 0.49, 247, 51)
    await page.mouse.wheel(0, -200)
    await tick(0.23)
    assert.ok(await read(() => qa.ui.stage.zoom > 1 && qa.ui.seenBack))
    await press('Escape')
    await verify('inspect')
    await demo('drawer')
    await drag(730, 360, 0, 158, 0.978, 'grab-drawer')
    assert.ok((await state()).board.drawer > 0.74)
    await use('cap')
    await verify('drawer')
    await demo('case')
    await top('bag')
    const r = await box('item:tape'),
      cell = r.width / 2
    const startPos = (await state()).inventory.tape
    await drag(r.x + cell, r.y + cell / 2, 0, -cell)
    assert.deepEqual((await state()).inventory.tape, startPos)
    await drag(r.x + cell, r.y + cell / 2, 0, 2 * cell)
    assert.equal((await state()).inventory.tape.y, startPos.y + 2)
    await press('r')
    assert.equal((await state()).inventory.tape.rot, true)
    await click('item:tape', 0.01, { clickCount: 2 })
    await tick(0.1)
    await top('inspect')
    await press('b', 0.86)
    await snap('inspection')
    await press('Escape')
    await act('pack')
    await item('cap')
    await act('use-item')
    await press('Tab')
    await verify('case')
    await demo('panel')
    await use('panel')
    await act('insert')
    const breaker = await box('hit:breaker')
    await page.mouse.move(breaker.px, breaker.py)
    await page.mouse.down()
    await page.mouse.move(breaker.px, breaker.py - breaker.height * 0.25, { steps: 5 })
    await tick(0.16)
    const partial = await read(() => qa.device.lever(false))
    assert.ok(partial > 0.15 && partial < 0.65, 'partial breaker travel ' + partial)
    await page.mouse.up()
    await tick(0.6)
    assert.equal(await read(() => qa.device.lever(false)), 0)
    assert.equal((await state()).board.power, false)
    const code = await box('hit:code0')
    const step = Math.max(14, Math.min(43, code.height * 0.162))
    await drag(code.x + code.width * 0.5, code.y + code.height * 0.46, 0, 2 * step, 0.37)
    assert.equal(await read(() => qa.code[0]), 2)
    await drag(code.x + code.width * 0.5, code.y + code.height * 0.49, 0, -2 * step, 0.37)
    assert.equal(await read(() => qa.code[0]), 0)
    for (const [id, digit] of [...PIN].entries()) {
      const count = digit > 5 ? Number(digit) - 10 : Number(digit)
      for (let i = 0; i < Math.abs(count); i++)
        await hit('code' + id, { button: count < 0 ? 'right' : 'left' })
    }
    await hit('breaker')
    await tick(0.81)
    await top(null)
    await verify('panel')
    await demo('radio')
    await use('radio')
    const scale = await box('hit:scale')
    const dial = await box('hit:dial')
    const cx = dial.x + dial.width / 2,
      cy = dial.y + dial.height / 2,
      radius = dial.width * 0.34
    const f0 = (await state()).frequency
    await page.mouse.move(cx + radius, cy)
    await page.mouse.down()
    for (let i = 1; i <= 16; i++) {
      const angle = (i * Math.PI) / 32
      await page.mouse.move(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle))
      await tick(0.02)
    }
    await page.mouse.up()
    const f1 = (await state()).frequency
    assert.ok(f1 - f0 > 3.2 && f1 - f0 < 3.7)
    await page.mouse.click(scale.x + (scale.width * (HZ - 88)) / 20, scale.y + scale.height / 2)
    await tick(0.072)
    assert.equal((await state()).frequency, HZ)
    await hit('play')
    await tick(playbackTime)
    await press(String((NOTES[0] % 4) + 1))
    assert.ok(!(await state()).board.radio)
    for (const k of NOTES) await press(String(k))
    await tick(1.763)
    await top(null)
    await verify('radio')
    await demo('door')
    await use('door', 0.98)
    await drag(800, 398, -102, 0, 0.71, null, 'wheel-grip')
    const half = (await state()).board.door
    assert.ok(half > 0.23 && half < 0.49)
    await snap('door-gap')
    await drag(690, 398, -224, 0, 0.788, 'slide-door')
    await verify('door')
    await place(-0.93, -6.88, Math.PI - 0.144, -0.28)
    assert.equal((await state()).hover, 'passage')
    await drag(710, 390, -138, 0, 0.68, 'back-pull')
    assert.ok((await state()).board.door < 0.75)
    await demo('light')
    for (const [n, id] of ['torch', 'lantern', 'lighter', 'scope'].entries()) {
      await press(String(n + 1), 0.593)
      assert.equal((await state()).kit.mode, id)
      await snap('light-' + id)
    }
    await press('f')
    await verify('light')
    await demo('stress')
    await tick(6.76)
    assert.ok(await read(() => !!qa.threat.vision && !qa.threat.active))
    await snap('apparition')
    await tick(1.66)
    audio.bpm = await read(() => qa.bpm)
    assert.ok(audio.bpm >= 110)
    await snap('stress')
    await verify('stress')
    await tick(8.48)
    assert.ok((await state()).threat)
    await demo('sound')
    await use('monitor')
    await tick(0.379)
    await snap('listening')
    audio.near = await read(() => qa.sound.occlusion)
    assert.ok(audio.near < 0.2)
    await place(-2.191, 5.645, 0, 0)
    await tick(0.8)
    audio.behind = await read(() => qa.sound.occlusion)
    assert.ok(audio.behind > 0.77)
    await verify('sound')
    await demo('lore')
    await use('memo')
    await top('memo')
    await press('Escape', 0.77)
    assert.equal((await state()).sequence, 'memory')
    await snap('flashback')
    await press('Space', 1.44)
    await verify('lore')
    await demo('photo')
    await use('photo')
    const lever = await box('hit:lever')
    await page.mouse.move(lever.px, lever.py)
    await page.mouse.down()
    await tick(1)
    assert.equal(await read(() => qa.developHeld), true)
    await page.mouse.up()
    await tick(0.52)
    assert.equal(await read(() => qa.developHeld), false)
    assert.ok(await read(() => qa.develop > 0.05 && qa.develop < 0.3))
    await hold('e', 3.14)
    await snap('developed')
    await act('view-photo')
    await press('b', 0.92)
    await press('Escape')
    await press('Escape')
    await verify('photo')
    await demo('loop')
    await use('peek')
    await top('peek')
    await snap('peephole')
    await press('Escape')
    await place(0, -9.75, 0, -0.054)
    await hold('w', 6.22)
    await verify('loop')
    await demo('hide')
    await use('locker')
    assert.ok((await state()).hidden)
    await hold('q', 2.4)
    await snap('locker')
    await verify('hide')
    await hold('q', 2.27)
    await press('e')
    assert.equal((await state()).hidden, false)
    await demo('chase')
    await hold('e', 0.59)
    assert.ok(!(await state()).board.reel)
    await takeReel()
    assert.ok((await state()).board.reel)
    await hold('ArrowRight', Math.PI / (await read(() => qa.input.rates.horizontal)))
    await snap('pursuer')
    await hold('Shift+w', 9.75)
    await verify('chase')
    await demo('save')
    await use('archive')
    await act('save')
    await snap('archive')
    await press('Escape')
    await hold('s', 0.56)
    await press('Escape')
    await act('manualLoad')
    await top(null)
    assert.ok(Math.abs((await state()).pos[1] - 6.09) < 0.16)
    await verify('save')
    await demo('film')
    await use('movie', 1.57)
    const before = await state()
    assert.ok(before.caption && before.sequence === 'film')
    await snap('cinema')
    await press('Escape', 1.48)
    await top('pause')
    assert.equal(before.elapsed, (await state()).elapsed)
    await press('Escape', 5.425)
    assert.ok(await read(() => qa.threat.model.root.visible && !qa.threat.active))
    await snap('booth')
    await tick(3.51)
    assert.ok(await read(() => !qa.threat.model.root.visible && !qa.threat.active))
    await verify('film')
    await demo('prefs')
    await press('Escape')
    await act('settings')
    await act('tab:keys')
    await act('bind:forward')
    await press('j')
    await act('bind:back')
    await press('j')
    assert.equal(await read(() => qa.ui.binding), 'back')
    await press('Escape')
    assert.equal(await read(() => qa.settings.bindings.forward), 'KeyJ')
    await act('tab:body')
    await setting('motion', 0)
    await tick()
    assert.equal(await read(() => qa.settings.motion), 0)
    await snap('settings')
    await act('back')
    await act('back')
    await verify('prefs')
    const z0 = (await state()).pos[1]
    await hold('j', 1.08 / (await read(() => qa.fp.tune.walkSpeed)))
    assert.ok((await state()).pos[1] < z0 - 0.8)
    assert.deepEqual(
      results,
      STATIONS.map((s) => s.id),
    )
    await press('g')
    await snap('checked')
    await act('story')
    await top('title')
    assert.equal(await read(() => qa.readSlot()), null)
    assert.equal(await read(() => qa.readSlot(true)), null)
    assert.deepEqual(errors, [])
    return { info, audio, results, warnings, contacts }
  } catch (err) {
    console.error('Failure', await state().catch(() => null))
    await snap('failure').catch(() => {})
    throw err
  } finally {
    await close()
  }
}
if (process.argv[1]?.endsWith('exercises.mjs'))
  console.log(
    await exercises({ gl: process.argv.includes('--gl'), screenshot: process.argv.includes('--shots') }),
  )
