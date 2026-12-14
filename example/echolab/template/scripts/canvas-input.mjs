import assert from 'node:assert/strict'

// Observe the HUD's most recent draw pass, including in a build without qa.
// Keep the original receiver, arguments and rendering result intact.
export function observeHUD() {
  const proto = CanvasRenderingContext2D.prototype
  window.hudLines = []
  for (const key of ['clearRect', 'fillText']) {
    const original = proto[key]
    proto[key] = function (...args) {
      const result = original.apply(this, args)
      if (this.canvas.id === 'hud') {
        if (
          key === 'clearRect' &&
          args[0] <= 0 &&
          args[1] <= 0 &&
          args[2] >= innerWidth &&
          args[3] >= innerHeight
        )
          hudLines.length = 0
        if (key === 'fillText' && this.globalAlpha > 0) {
          if (hudLines.length >= 512) hudLines.splice(0, 256)
          hudLines.push(String(args[0]))
        }
      }
      return result
    }
  }
}

export async function canvasOnly(page) {
  const errors = await page.evaluate(() => {
    const failures = []
    if (
      Array.from(document.body.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim())
    )
      failures.push('body text')
    for (const el of document.body.querySelectorAll('*')) {
      if (el.matches('script,style,canvas#scene,canvas#hud')) continue
      failures.push(el.tagName + '#' + el.id)
    }
    for (const id of ['scene', 'hud']) {
      const canvas = document.getElementById(id)
      if (!(canvas instanceof HTMLCanvasElement)) {
        failures.push(id)
        continue
      }
      const r = canvas.getBoundingClientRect(),
        css = getComputedStyle(canvas)
      if (
        r.x ||
        r.y ||
        r.width !== innerWidth ||
        r.height !== innerHeight ||
        css.touchAction !== 'none' ||
        (css.pointerEvents === 'none') !== (id === 'hud')
      )
        failures.push(id + ' layout/input')
    }
    if (document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id !== 'scene')
      failures.push('input target')
    return failures.slice(0, 10)
  })
  assert.deepEqual(errors, [], 'Expected two full-screen canvases and no DOM UI')
}

// Only read the live, painted hit table. Clip before choosing a trusted pointer position.
function inspectRegion(id) {
  const ui = window.qa.ui
  const r = ui.region(id)
  if (!r || r.disabled) return null
  const c = r.clip ?? r
  const left = Math.max(0, r.left, c.left),
    top = Math.max(0, r.top, c.top),
    right = Math.min(innerWidth, r.left + r.width, c.left + c.width),
    bottom = Math.min(innerHeight, r.top + r.height, c.top + c.height)
  if (right - left < 2 || bottom - top < 2) return null
  for (const f of [0.5, 0.25, 0.75]) {
    const px = Math.floor(left + (right - left) * f),
      py = Math.floor((top + bottom) / 2)
    if (ui.at(px, py)?.id === id && document.elementFromPoint(px, py)?.id === 'scene')
      return { x: r.left, y: r.top, width: r.width, height: r.height, px, py, label: r.label }
  }
  return null
}

export async function inputAt(page, mobile, event) {
  const { px, py, delta, opts } = event
  if (delta) {
    if (mobile) {
      const session = await page.context().newCDPSession(page)
      try {
        const touch = (type, y) =>
          session.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: y === undefined ? [] : [{ x: px, y, id: 1 }],
          })
        await touch('touchStart', py)
        for (const f of [0.4, 0.75, 1]) await touch('touchMove', py - delta * f)
        await touch('touchEnd')
      } finally {
        await session.detach()
      }
    } else {
      await page.mouse.move(px, py)
      await page.mouse.wheel(0, delta)
    }
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  } else if (mobile) await page.touchscreen.tap(px, py)
  else await page.mouse.click(px, py, opts)
}

export function canvasInput(page, mobile, tick, trace) {
  const send = async (event) => {
    await inputAt(page, mobile, event)
    trace?.push(event)
  }
  const visible = (id) => page.evaluate(inspectRegion, id)
  const ids = () => page.evaluate(() => qa.ui.regions.map((r) => r.id))
  const box = async (id) => {
    const first = await visible(id)
    if (first) return first
    // A virtual list can start anywhere, including at the previous selection.
    const prefix = ['act:guide:', 'act:bind:', 'setting:'].find((p) => id.startsWith(p))
    if (prefix) {
      for (const direction of [-1, 1]) {
        let previous
        for (let n = 0; n < 32; n++) {
          const rows = await page.evaluate(
            (p) => qa.ui.regions.filter((r) => r.id.startsWith(p)).map((r) => [r.id, Math.round(r.top)]),
            prefix,
          )
          const key = JSON.stringify(rows)
          if (!rows.length || key === previous) break
          previous = key
          const anchor = await visible(rows[Math.floor(rows.length / 2)][0])
          if (!anchor) break
          const { px, py, height } = anchor
          await send({ px, py, delta: direction * Math.max(24, Math.round(height + 3)) })
          await tick(0.04)
          const found = await visible(id)
          if (found) return found
        }
      }
    }
    throw Error('Unreachable Canvas region ' + id + ' among ' + (await ids()).join(', '))
  }
  const click = async (id, after = 0.095, opts) => {
    const { px, py } = await box(id)
    await send({ id, px, py, opts })
    await tick(after)
  }
  const act = (name, after) => click('act:' + name, after)
  const setting = async (name, target, field = name) => {
    const value = () => page.evaluate((k) => qa.settings[k], field)
    const id = 'setting:' + name
    await click(id)
    if (target === undefined) return
    for (let n = 0; n < 35; n++) {
      const current = await value()
      if (current === target) return
      if (typeof target === 'number') {
        await page.keyboard.press(current > target ? 'ArrowLeft' : 'ArrowRight')
        await tick(0.02)
        if ((await value()) === current) break
      } else {
        if (n >= 4) break
        await click(id)
      }
    }
    assert.equal(await value(), target, id)
  }
  return { box, visible, click, act, setting, ids }
}
