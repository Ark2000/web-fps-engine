// Run after npm run build: node test/system-ui.browser.mjs
// A real canvas and physical input events, independent of the example or a 3D backend.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

function install() {
  const { CanvasSurface, SystemUI } = window.api
  const canvas = document.querySelector('canvas')
  const sent = [],
    labels = []
  let screen
  const surface = new CanvasSurface(canvas, (event) => ui.handle(event))
  const ctx = surface.ctx,
    write = ctx.fillText.bind(ctx)
  ctx.fillText = (str, ...args) => {
    labels.push(str)
    write(str, ...args)
  }
  const ui = new SystemUI(surface, (action) => {
    sent.push(action)
    if (action.value !== undefined && screen.rows)
      screen = {
        ...screen,
        rows: screen.rows.map((o) => (o.id === action.id ? { ...o, value: action.value } : o)),
      }
    if (action.drop)
      screen = {
        ...screen,
        items: screen.items.map((o) => (o.id === action.id ? { ...o, ...action.drop } : o)),
      }
  })
  function render() {
    labels.length = 0
    surface.begin()
    ui.draw(screen, 0)
    surface.end()
  }
  function start(q) {
    surface.cancel()
    surface.resize(innerWidth, innerHeight, devicePixelRatio)
    screen = q
    sent.length = 0
    render()
  }
  for (const type of ['down', 'move', 'up', 'cancel']) {
    canvas.addEventListener('pointer' + type, (e) => {
      if (surface.pointer(type, e)) {
        if (type === 'down') canvas.setPointerCapture(e.pointerId)
        e.preventDefault()
      }
      render()
    })
  }
  document.addEventListener('keydown', (e) => {
    if (ui.key(e) || surface.key(e)) e.preventDefault()
    render()
  })
  canvas.addEventListener('wheel', (e) => {
    surface.wheel(e)
    render()
  })
  window.run = { start, sent, ui, surface, labels, render }
}
const exe = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find((x) => x && existsSync(x))
const bundle = await build({
  entryPoints: ['./dist/ui/index.js'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  globalName: 'api',
  write: false,
})
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--disable-gpu'] })
const results = []
try {
  for (const [width, height, mobile] of [
    [1440, 810, false],
    [390, 844, true],
    [844, 390, true],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      hasTouch: mobile,
      isMobile: mobile,
      deviceScaleFactor: mobile ? 2 : 1.25,
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(String(e)))
    await p.setContent(
      '<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><canvas style="position:fixed;inset:0;width:100%;height:100%;touch-action:none"></canvas>',
    )
    await p.addScriptTag({ content: bundle.outputFiles[0].text })
    await p.evaluate(install)
    const start = (q) => p.evaluate((q) => window.run.start(q), q)
    const center = (id, u = 0.5, v = 0.5) =>
      p.evaluate(
        ([id, u, v]) => {
          const r = run.surface.region(id)
          if (!r) throw Error('missing ' + id)
          const x = r.left + r.width * u,
            y = r.top + r.height * v
          if (run.surface.at(x, y)?.id !== id) throw Error('covered ' + id)
          return [x, y]
        },
        [id, u, v],
      )
    const click = async (id, x) => {
      const pt = await center(id, x)
      if (mobile) await p.touchscreen.tap(...pt)
      else await p.mouse.click(...pt)
    }
    const actions = () => p.evaluate(() => run.sent)
    const item = (id, label = id) => ({ id, label })
    const back = { ...item('back', 'Close'), hint: 'Esc' }
    const input = mobile ? 'touch' : 'keyboard'
    const screen = {
      kind: 'menu',
      title: 'Field notes',
      eyebrow: 'ARCHIVE',
      items: [item('open'), item('route')],
      back,
      input,
    }
    await start(screen)
    assert.equal(await p.evaluate(() => run.labels.includes('Esc')), !mobile)
    await click('route')
    await click('back')
    assert.deepEqual(await actions(), [{ id: 'route' }, { id: 'back' }])
    const q = {
      kind: 'settings',
      title: 'Preferences',
      rows: [
        { ...item('amplitude'), type: 'range', min: 0, max: 100, step: 1, value: 55 },
        { ...item('mute'), type: 'toggle', value: false, labels: ['Off', 'On'] },
        { ...item('theme'), type: 'choice', value: 'one', options: [item('one'), item('two')] },
        { ...item('bind'), type: 'binding', value: 'Q' },
      ],
      back,
      input,
    }
    await start(q)
    await click('mute')
    await click('theme', 0.93)
    await click('bind')
    assert.deepEqual(await actions(), [
      { id: 'mute', value: true },
      { id: 'theme', value: 'two' },
      { id: 'bind' },
    ])
    if (!mobile) {
      const [x, y] = await center('amplitude', 0.63)
      await p.mouse.move(x, y)
      await p.mouse.down()
      await p.mouse.move(width - 1, y, { steps: 5 })
      await p.mouse.move(2, y, { steps: 5 })
      await p.mouse.up()
      const values = (await actions()).slice(3).map((x) => x.value)
      assert.equal(Math.max(...values), 100)
      assert.equal(values.at(-1), 0)
      await p.keyboard.press('ArrowRight')
      assert.equal((await actions()).at(-1).value, 1)
    }
    const long = {
      kind: 'tasks',
      title: 'Waypoints',
      subtitle: 'Lake',
      body: 'Find a way across the lake.',
      items: Array.from({ length: 29 }, (_, i) => item('way' + i)),
      back,
      input,
    }
    await start(long)
    const [x, y] = await center('way1')
    if (mobile) {
      const cd = await p.context().newCDPSession(p)
      const touch = (type, points) =>
        cd.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
      await touch('touchStart', [[x, y]])
      await touch('touchMove', [[x, 5]])
      await touch('touchEnd', [])
      assert.equal((await actions()).length, 0)
      await cd.detach()
    } else {
      await p.mouse.move(x, y)
      await p.mouse.wheel(0, 423)
    }
    await p.waitForFunction(() => !run.surface.region('way0'), null, { timeout: 2000 })
    await p.keyboard.press('End')
    await p.keyboard.press('Enter')
    assert.equal((await actions()).at(-1).id, 'way28')
    const gear = {
      kind: 'inventory',
      columns: 8,
      rows: 5,
      title: 'Gear',
      items: [
        { ...item('lens'), x: 1, y: 1, w: 2, h: 1 },
        { ...item('oil'), x: 7, y: 4, w: 1, h: 1 },
      ],
      back,
      input,
    }
    await start(gear)
    const [u, v] = await center('lens')
    const step = await p.evaluate(() => run.ui.layout.grid.width / 8)
    await p.mouse.move(u, v)
    await p.mouse.down()
    await p.mouse.move(u + step * 2, v + step, { steps: 3 })
    await p.mouse.up()
    assert.deepEqual(await actions(), [{ id: 'lens', drop: { x: 3, y: 2 } }])
    await start({
      kind: 'hud',
      title: '',
      input,
      caption: 'The water is rising.',
      crosshair: true,
      controls: [
        { id: 'jump', label: 'Jump', icon: 'play', left: 15, top: height - 90, width: 60, height: 60 },
        {
          id: 'hold',
          label: 'Hold',
          icon: 'hand',
          left: width - 80,
          top: height - 90,
          width: 60,
          height: 60,
        },
      ],
    })
    if (mobile) {
      const cd = await p.context().newCDPSession(p)
      const touchPoints = [
        { id: 0, x: 45, y: height - 60 },
        { id: 1, x: width - 50, y: height - 60 },
      ]
      await cd.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
      assert.ok(await p.evaluate(() => run.surface.pressed('jump') && run.surface.pressed('hold')))
      await cd.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      assert.deepEqual((await actions()).map((a) => a.id).sort(), ['hold', 'jump'])
      await cd.detach()
    }
    await start(screen)
    await p.evaluate(() => {
      const button = (index) => {
        run.surface.gamepad(
          { axes: [], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === index })) },
          1 / 60,
        )
        run.render()
      }
      button(13)
      button(-1)
      button(0)
      button(-1)
      button(1)
    })
    assert.deepEqual(await actions(), [{ id: 'route' }, { id: 'back' }])
    assert.equal(await p.locator('body > :not(script)').count(), 1)
    assert.deepEqual(errors, [])
    results.push({ width, height, mobile, passed: true })
    await p.close()
  }
} finally {
  await browser.close()
}
console.log(JSON.stringify(results))
