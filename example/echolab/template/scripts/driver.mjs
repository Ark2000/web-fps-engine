import { launch, address, softwareOnly, logicOnly } from './chrome.mjs'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import { canvasInput, canvasOnly, observeHUD } from './canvas-input.mjs'
import { installForegroundAudit, foregroundPixels } from './foreground.mjs'
export const screenshots = new Set()

export async function openLab({
  trace,
  gl = false,
  mobile = false,
  pointer = false,
  file = 'build/qa.html',
  screenshot = true,
  log = true,
  width = 1440,
  height = 810,
} = {}) {
  if (softwareOnly) gl = true
  const browser = await launch(),
    time = Date.now(),
    errors = [],
    warnings = [],
    messages = []
  const page = await browser
    .newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile })
    .catch(async (err) => {
      await browser.close()
      throw err
    })
  await page.addInitScript(observeHUD)
  page.setDefaultTimeout(7000)
  page.on('console', (m) => {
    const t = m.text().slice(0, 700)
    if (m.type() === 'error') errors.push(t)
    if (m.type() === 'warning') warnings.push(t)
    if ((m.type() === 'error' || m.type() === 'warning') && log) console.log(m.type(), t)
  })
  page.on('pageerror', (e) => {
    errors.push(e.stack?.slice(0, 1300))
    console.error(errors.at(-1))
  })
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) errors.push('Remote dependency ' + req.url())
  })
  await fs.mkdir('reports', { recursive: true })
  const read = async (fn, ...args) => page.evaluate(fn, ...args)
  const state = async () =>
    read(() => {
      const g = window.qa,
        p = g.fp.state,
        t = g.threat
      return {
        top: g.top,
        sequence: g.sequence.isPlaying ? g.sequence.id : null,
        demo: g.demo,
        hover: g.interact.hovered?.id || null,
        pos: [p.x, p.z, p.yaw, p.pitch].map((v) => +v.toFixed(3)),
        kit: g.s.kit,
        board: g.s.progress,
        frequency: g.s.frequency,
        elapsed: +g.s.elapsed.toFixed(3),
        checked: [...g.checked],
        inventory: g.bag.slots,
        notice: g.alertText,
        caption: g.sub,
        hidden: g.hidden,
        danger: +t.danger.toFixed(3),
        threat: t.active
          ? [t.ai.state, +t.ai.pos.x.toFixed(2), +t.ai.pos.z.toFixed(2), +t.grace.toFixed(2)]
          : null,
      }
    })
  const start = async (reload = false) => {
    if (reload) await page.reload({ timeout: 90000 })
    else
      await page.goto(address(file) + (gl ? '?backend=gl' : '') + (logicOnly ? '&logic=1' : ''), {
        timeout: 90000,
      })
    await page.waitForFunction(() => ['true', 'error'].includes(document.body?.dataset.ready), null, {
      timeout: 90000,
    })
    if (await read(() => document.body.dataset.ready === 'error'))
      throw Error(errors.at(-1) || (await read(() => hudLines.join(' '))))
    await canvasOnly(page)
    if (file !== 'build/qa.html') return
    await read(installForegroundAudit)
    const init = await read((allowPointer) => {
      const g = window.qa
      g.o.engine.stop()
      g.settings.pointer = allowPointer
      // Drive the regular input, physics, interaction, camera, audio and UI chain at 60Hz.
      window.advance = (duration, render = false) => {
        const n = Math.max(1, Math.ceil(duration * 60)),
          dt = duration / n
        for (let i = 0; i < n; i++) {
          g.frame(dt, g.now + dt)
          window.auditForeground()
        }
        if (render) g.render(dt, g.now)
      }
      advance(0.02)
      return {
        backend: g.o.engine.backend,
        touch: navigator.maxTouchPoints,
        touchMode: g.input.touchMode,
        coarse: matchMedia('(pointer:coarse)').matches,
        tier: g.o.quality,
        software: g.o.engine.caps.software,
        viewport: [innerWidth, innerHeight],
      }
    }, pointer)
    init.foreground = []
    messages.push(init)
    init.browser = browser.version()
    if (gl) assert.match(init.backend, /^webgl/i)
    if (log) console.log('ready', Date.now() - time, init)
    return init
  }
  const tick = async (seconds = 0.05, render = false) => read(([t, r]) => advance(t, r), [seconds, render])
  const snap = async (name) => {
    if (!screenshot || logicOnly) return
    const capture = async () => {
      if (file === 'build/qa.html') await read(() => qa.render(1 / 60, qa.now))
      const png = await page.screenshot({ path: 'reports/' + name + '.png', timeout: 25000 })
      screenshots.add(name)
      return png
    }
    if (
      file === 'build/qa.html' &&
      [
        'arrival',
        'lock-action',
        'grab-drawer',
        'wheel-grip',
        'slide-door',
        'camera-portrait',
        'camera-touch',
        'light-torch',
        'light-lantern',
        'light-lighter',
        'light-scope',
      ].includes(name)
    ) {
      messages.at(-1).foreground.push(await foregroundPixels(page, name, capture))
    } else await capture()
  }
  // Keep raw tick and keyboard input available for frame-sensitive tests.
  // Paused views freeze, and comparisons and sequences own their clocks.
  const settleView = (includeComparison = false) =>
    read((includeComparison) => {
      for (let i = 0; i <= 120; i++) {
        if (
          !qa.view?.active ||
          (qa.compare && !includeComparison) ||
          qa.sequence.isPlaying ||
          qa.view.paused ||
          ['pause', 'settings', 'guide'].includes(qa.top)
        )
          return
        if (i === 120)
          throw Error('View timed out: ' + JSON.stringify([qa.top, qa.view.kind, qa.view.progress]))
        advance(1 / 60)
      }
    }, includeComparison)
  const afterInput = async (seconds) => {
    await tick(seconds)
    await settleView()
  }
  const press = async (k, after = 0.08) => {
    await page.keyboard.press(k)
    await afterInput(after)
  }
  const hold = async (keys, t, after = 0.085) => {
    const ks = keys.split('+')
    for (const k of ks) await page.keyboard.down(k)
    await tick(t)
    for (const k of ks.reverse()) await page.keyboard.up(k)
    await tick(after)
  }
  const controls = canvasInput(page, mobile, afterInput, trace)
  const { click, visible } = controls
  const act = async (name, after) => {
    if (
      ['save', 'manualLoad', 'load', 'export-file', 'import-file'].includes(name) &&
      !(await visible('act:' + name)) &&
      (await visible('act:saves'))
    ) {
      await controls.act('saves')
    }
    await controls.act(name, after)
  }
  const item = (id) => click('item:' + id, 0.05)
  const hit = (id, opts) => click('hit:' + id, 0.12, opts)
  const place = async (x, z, yaw = 0, pitch = 0) => {
    await read((p) => qa.place({ ...p, crouch: false }), { x, z, yaw, pitch })
    await afterInput(0.22)
  }
  const use = async (id, after) => {
    const s = await state()
    assert.equal(s.hover, id, JSON.stringify(s))
    const n = await read(() => window.contacts.length)
    if (after === undefined && ['panel', 'radio', 'photo', 'peek', 'locker', 'tape'].includes(id)) {
      await page.keyboard.press('e')
      await read((n) => {
        for (let i = 0; i < 60 && window.contacts.length === n; i++) advance(1 / 60)
      }, n)
      await settleView()
    } else await press('e', after ?? 0.54)
    assert.deepEqual(await read((n) => window.contacts.slice(n), n), [id], id + ' must activate exactly once')
  }
  const takeReel = async () => {
    assert.equal((await state()).hover, 'reel')
    const n = await read(() => window.contacts.length)
    await page.keyboard.down('e')
    try {
      await read(() => {
        for (let i = 0; i < 90 && !qa.s.progress.reel; i++) advance(1 / 60)
      })
    } finally {
      await page.keyboard.up('e')
    }
    await tick(1 / 60)
    assert.ok((await state()).board.reel, 'reel did not release')
    assert.deepEqual(await read((n) => window.contacts.slice(n), n), ['reel'])
  }
  const top = async (name) => {
    await settleView()
    const s = await state()
    await canvasOnly(page)
    assert.equal(s.top, name, JSON.stringify(s))
  }
  const demo = async (id) => {
    if ((await state()).top !== 'guide') await press('g')
    await top('guide')
    await act('guide:' + id)
    await act('go:' + id, 0.27)
    const s = await state()
    assert.equal(s.demo, id)
    if (log) console.log('exercise', id, s.hover, s.top)
  }
  const done = async (id) => {
    const s = await state()
    assert.ok(s.checked.includes(id), id + ' ' + JSON.stringify(s))
  }
  const close = async () => {
    try {
      if (messages.length && !page.isClosed())
        messages.at(-1).geometry = await read(() => window.foregroundStats)
    } finally {
      await browser.close()
    }
  }
  return {
    browser,
    page,
    read,
    start,
    errors,
    warnings,
    state,
    tick,
    settleView,
    snap,
    press,
    hold,
    ...controls,
    act,
    item,
    place,
    use,
    takeReel,
    top,
    demo,
    done,
    close,
    hit,
    messages,
  }
}
