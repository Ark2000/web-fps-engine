import assert from 'node:assert/strict'
import { openLab } from './driver.mjs'
import { STATIONS } from '../src/guide.js'
export async function navigation({ screenshot = false, gl = false } = {}) {
  const { start, close, act, top, read, state, snap, errors, press, place } = await openLab({
    screenshot,
    gl,
  })
  try {
    const info = await start()
    await act('start', 8.75)
    const missed = []
    const tested = []
    for (const camera of ['body', 'classic']) {
      if (camera === 'classic') await press('v', 0.9)
      const cards = await read(() => {
        const g = qa
        return g.lab.cards.map((o) => {
          const c = o.getWorldPosition(g.dir.clone()),
            e = g.dir.clone().set(0, 0, 0.91)
          o.localToWorld(e)
          return {
            id: o.userData.card.id,
            x: e.x,
            z: e.z,
            yaw: Math.atan2(e.x - c.x, e.z - c.z),
            pitch: Math.atan2(c.y - g.fp.tune.eye, Math.hypot(c.x - e.x, c.z - e.z)),
          }
        })
      })
      assert.equal(new Set(cards.map((c) => c.id)).size, STATIONS.length)
      tested.push([camera, cards.length])
      for (const c of cards) {
        await place(c.x, c.z, c.yaw, c.pitch)
        if ((await read(() => qa.card)) !== c.id)
          missed.push([
            camera,
            c.id,
            await read(() => [qa.card, qa.o.camera.position.toArray(), qa.dir.toArray()]),
            (await state()).pos,
          ])
        else {
          if (c.id === 'panel' && camera === 'body') await snap('card')
          await press('g')
          await top('guide')
          assert.equal(await read(() => qa.ui.guideID), c.id)
          await press('g')
          await top(null)
        }
      }
    }
    await press('v', 0.76)
    await place(0.23, 2.01, 0, -0.1)
    await press('g')
    await act('plan')
    await act('guide:chase')
    await snap('plan')
    assert.equal(await read(() => qa.ui.guideID), 'chase')
    await act('plan')
    await act('guide:case')
    await act('go:case')
    await top('bag')
    await press('g')
    await top('guide')
    await press('g')
    await top('bag')
    await act('use-item')
    await press('Tab')
    await press('g')
    await act('story')
    assert.deepEqual(errors, [])
    assert.deepEqual(missed, [])
    return { info, cards: STATIONS.length, tested, missed }
  } finally {
    await close()
  }
}
if (process.argv[1]?.endsWith('navigation.mjs'))
  console.log(JSON.stringify(await navigation({ screenshot: true })))
