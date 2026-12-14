import { openLab } from './driver.mjs'
const opts = { gl: process.argv.includes('--gl') }
const { start, read, tick, snap, place, press, act, close, demo, use } = await openLab(opts)
const views = {
  main: [0.28, 3.357, 0.074, -0.042],
  desk: [-1.96, 1.69, 0.146, -0.391],
  bench: [-4.081, -2.815, 0.052, -0.214],
  hall: [0.013, -9.689, 0, -0.057],
  side: [4.207, -2.347, -1.937, -0.226],
  office: [0.579, 5.175, Math.PI, 0.01],
  dark: [-1.279, -8.197, Math.PI / 2, -0.207],
  reverse: [0.174, -6.772, Math.PI, -0.182],
  wheel: [-0.427, -4.027, 0.015, -0.359],
  ladder: [0.01, -11.793, 0.014, 0.021],
  storage: [4.5, 1.46, -1.747, -0.11],
  speaker: [-4.911, -3.449, 0.141, 0.089],
  south: [0, -4.184, Math.PI, -0.101],
}
const requested = (
  process.env.SHOTS || 'main desk bench side office panel radio door dark photo hall wheel'
).split(' ')
try {
  await start()
  await act('start', 2.162)
  await snap('study-intro')
  await press('Space', 1.43)
  await read(() => {
    qa.settings.hints = false
    qa.settings.film = false
  })
  for (const id of requested) {
    if (views[id]) {
      if (await read(() => qa.top)) await press('Escape')
      await place(...views[id])
      if (id === 'wheel') await press('1')
      await tick(1.23)
    } else {
      if (await read(() => qa.top)) await press('Escape')
      await demo(id)
      if (['panel', 'radio', 'photo'].includes(id)) await use(id)
      if (id === 'door') {
        await press('1', 0.8)
        await use('door', 0.46)
      }
    }
    await snap('study-' + id)
    console.log(id)
  }
} finally {
  await close()
}
