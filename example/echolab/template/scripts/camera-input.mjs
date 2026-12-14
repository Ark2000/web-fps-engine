import { openLab } from './driver.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const reference = JSON.parse(await readFile(new URL('../test/observations.json', import.meta.url))).controls
const close = (a, b, tol) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)
export async function cameraInput({ gl = false } = {}) {
  const {
    start,
    act,
    page,
    press,
    read,
    top,
    close: finish,
    warnings,
    errors,
    tick,
  } = await openLab({ gl, pointer: true, screenshot: false })
  const angles = () => read(() => [qa.fp.state.yaw, qa.fp.state.pitch])
  try {
    const info = await start()
    await act('guide')
    await act('go:walk', 0.65)
    await page.waitForFunction(() => document.pointerLockElement?.id === 'scene')
    await page.mouse.move(712, 406, { steps: 14 })
    await tick(0.62)
    await read(() => {
      window.motionEvents = []
      document.addEventListener('mousemove', (e) => motionEvents.push([e.movementX, e.movementY]))
    })
    const a = await angles()
    await page.mouse.move(812, 356)
    await tick(1 / 60)
    const b = await angles()
    const events = await read(() => motionEvents)
    const [dx, dy] = events.reduce(([x, y], [u, v]) => [x + u, y + v], [0, 0])
    assert.deepEqual([dx, dy], reference.lockedPixels)
    await tick(0.375)
    const c = await angles()
    for (const j of [0, 1]) {
      close(b[j] - a[j], reference.firstFrame[j], 0.000001)
      close(c[j] - a[j], reference.settled[j], 0.000001)
    }
    await page.keyboard.down('ArrowRight')
    await page.keyboard.down('ArrowUp')
    await tick(0.5)
    await page.keyboard.up('ArrowRight')
    await page.keyboard.up('ArrowUp')
    const d = await angles()
    await tick(0.45)
    const e = await angles()
    close(d[0] - c[0], reference.arrows[0], 0.00012)
    close(d[1] - c[1], reference.arrows[1], 0.00012)
    close(e[0] - c[0], -0.91, 0.000001)
    close(e[1] - c[1], 0.67, 0.000001)
    await press('g')
    await act('go:walk', 0.25)
    await page.keyboard.down('Shift')
    await page.keyboard.down('s')
    await tick(85 / 120)
    const backward = await read(() => Math.hypot(qa.fp.state.vx, qa.fp.state.vz))
    close(backward, reference.reverse, 0.004)
    await page.keyboard.up('s')
    await page.keyboard.up('Shift')
    await tick(0.51)
    await press('p')
    await top('pause')
    await page.waitForFunction(() => document.pointerLockElement === null)
    assert.deepEqual(errors, [])
    return {
      info,
      warnings,
      pixels: [dx, dy],
      firstFrame: [b[0] - a[0], b[1] - a[1]],
      settled: [c[0] - a[0], c[1] - a[1]],
      arrows: [d[0] - c[0], d[1] - c[1]],
      backward,
    }
  } finally {
    await finish()
  }
}
