import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import {
  CanvasSurface, I18n, OverlayManager, clearTextCache, drawBox, drawText, fitText, insetRect, measureTextBlock, wrapText,
} from 'web-fps-engine/ui'

const rect = (left, top, width, height) => ({ left, top, width, height })
const target = (id, left, top, options = {}) => ({ id, label: id, ...rect(left, top, 40, 20), ...options })
const point = (pointerId, x, y, pointerType = 'touch') => ({
  pointerId, pointerType, button: 0, clientX: 10 + 2 * x, clientY: 20 + 2 * y,
})

// A recording canvas, no document, window, event target or graphics driver.
function fixture(callback) {
  const calls = []
  const events = []
  const stack = []
  const ctx = {
    font: '12px serif',
    save() { stack.push({ font: this.font, fillStyle: this.fillStyle, textAlign: this.textAlign }) },
    restore() { assert.ok(stack.length); Object.assign(this, stack.pop()) },
    measureText(s) { return { width: [...s].length * 10 } },
  }
  for (const name of ['beginPath', 'rect', 'roundRect', 'clip', 'fill', 'stroke', 'fillText', 'setTransform', 'clearRect']) {
    ctx[name] = (...args) => calls.push([name, ...args])
  }
  const canvas = {
    width: 0, height: 0,
    getContext(kind) { assert.equal(kind, '2d'); return ctx },
    getBoundingClientRect() { return rect(10, 20, 400, 200) },
  }
  const s = new CanvasSurface(canvas, e => { events.push(e); callback?.(s, e) })
  s.resize(200, 100, 2)
  function frame(...targets) {
    s.begin()
    for (const t of targets) s.add(t)
    s.end()
  }
  return { s, ctx, calls, events, stack, frame }
}

test('standalone ui entry bundles without scene, peer packages or HTML controls', async () => {
  assert.equal(typeof I18n, 'function')
  assert.equal(typeof OverlayManager, 'function')
  const bundle = await build({
    entryPoints: ['./dist/ui/index.js'], bundle: true, packages: 'external', format: 'esm',
    platform: 'browser', metafile: true, write: false,
  })
  for (const out of Object.values(bundle.metafile.outputs)) assert.deepEqual(out.imports, [])
  assert.doesNotMatch(bundle.outputFiles[0].text, /document\.|\.innerHTML|\.outerHTML|\.style\.cssText|<button|<input|three\/webgpu/)
})

test('DPR, insets and viewport coordinates are independent, including fractional sizes', () => {
  const { s, calls, stack } = fixture()
  s.setSafeArea({ left: 4, right: 8, top: 7, bottom: 1 })
  assert.deepEqual(s.safeArea, rect(4, 7, 188, 92))
  assert.deepEqual(s.local(110, 120), { x: 50, y: 50 })
  assert.deepEqual(insetRect(rect(0, 0, 30, 40), 20), rect(20, 20, 0, 0))
  s.resize(200.5, 100.25, 1.25)
  s.begin()
  s.end()
  assert.equal(s.canvas.width, 251)
  assert.equal(s.canvas.height, 125)
  assert.equal(s.dpr, 1.25)
  assert.deepEqual(s.safeArea, rect(4, 7, 188.5, 92.25))
  assert.deepEqual(calls[0], ['setTransform', 251 / 200.5, 0, 0, 125 / 100.25, 0, 0])
  assert.deepEqual(calls[1], ['clearRect', 0, 0, 200.5, 100.25])
  assert.equal(stack.length, 0)
  assert.throws(() => s.resize(NaN, 90), RangeError)
})

test('nested draw clips also clip hits, recover after exceptions, and omit invisible controls', () => {
  const { s, calls, stack } = fixture()
  s.begin()
  s.add(target('base', 0, 0))
  s.clip(rect(10, 0, 18, 30), () => {
    s.clip(rect(12, 5, 25, 25), () => {
      s.add(target('inside', 0, 0, { clip: rect(0, 0, 15, 18) }))
      s.add(target('invisible', 60, 0))
    })
  })
  assert.throws(() => s.clip(rect(0, 0, 1, 1), () => { throw Error('draw') }), /draw/)
  s.add(target('off', 0, 22, { disabled: true }))
  s.add(target('disabled', 20, 0, { disabled: true }))
  s.end()
  assert.equal(calls.filter(c => c[0] === 'clip').length, 3)
  assert.equal(stack.length, 0)
  assert.equal(s.region('invisible'), undefined)
  assert.equal(s.region('inside').width, 3)
  assert.equal(s.region('inside').height, 13)
  assert.equal(s.at(12, 5).id, 'inside')
  assert.equal(s.at(15, 5).id, 'base')
  assert.equal(s.at(27, 5), undefined)
  assert.equal(s.region('off').top, 22)
  assert.equal(s.pointer('down', point(5, 27, 5)), false)
  assert.throws(() => s.add(target('base', 3, 3)), /unique/)
})

test('two simultaneous touches retain independent owners and the original bounds across redraws', () => {
  const { s, frame, events } = fixture((surface, e) => {
    if (e.type === 'up') assert.equal(surface.pressed(e.id), false)
  })
  frame(target('a', 0, 0), target('b', 80, 0))
  s.pointer('move', point(10, 4, 8, 'mouse'))
  assert.equal(s.hoverId, 'a')
  assert.equal(s.pointer('down', point(1, 1, 1)), true)
  assert.equal(s.pointer('down', point(2, 82, 1)), true)
  frame(target('a', 12, 0), target('b', 80, 0))
  assert.equal(s.pressed('a'), true)
  assert.equal(s.pressed('b'), true)
  s.pointer('move', point(1, 82, 1))
  assert.equal(events.at(-1).region.left, 0)
  assert.equal(events.at(-1).id, 'a')
  s.pointer('up', point(1, 82, 1))
  s.pointer('up', point(2, 82, 1))
  assert.deepEqual(events.filter(e => e.type === 'activate').map(e => e.id), ['b'])
  assert.equal(s.pointer('up', point(2, 82, 1)), false)
  assert.equal(s.hoverId, '')
})

test('drag, page change on release, pointer cancellation and disposal never synthesize clicks', () => {
  const { s, frame, events } = fixture((surface, e) => {
    if (e.type === 'up' && e.id === 'b') surface.cancel()
  })
  frame(target('a', 0, 0), target('b', 80, 0))
  s.pointer('down', point(1, 3, 3))
  s.suppressActivation(1)
  s.pointer('up', point(1, 3, 3))
  s.pointer('down', point(2, 3, 3))
  s.pointer('down', point(3, 83, 3))
  s.pointer('up', point(3, 83, 3))
  s.pointer('down', point(4, 3, 3))
  s.pointer('cancel', point(4, 3, 3))
  s.pointer('down', point(5, 83, 3))
  s.dispose()
  s.dispose()
  assert.equal(s.regions.length, 0)
  assert.equal(s.pressed('b'), false)
  assert.deepEqual(events.filter(e => e.type === 'cancel').map(e => e.original.pointerId), [2, 4, 5])
  assert.equal(events.some(e => e.type === 'activate'), false)
})

test('coalesced drag is recognized on release even with no intermediate move events', () => {
  const { s, frame, events } = fixture((surface, e) => {
    if (e.type === 'up' && e.x > 15) {
      assert.equal(surface.pressed(e.id), false)
      surface.suppressActivation(e.original.pointerId)
    }
  })
  frame(target('slider', 0, 0))
  s.pointer('down', point(9, 1, 1))
  s.pointer('up', point(9, 21, 1))
  s.pointer('down', point(9, 1, 1))
  s.pointer('up', point(9, 3, 1))
  assert.deepEqual(events.filter(e => e.type === 'activate').map(e => e.x), [3])
})

test('keyboard navigation skips disabled and pointer-only areas, adjusts, and respects held keys', () => {
  const { s, frame, events } = fixture()
  const key = (code, extra) => s.key({ code, ...extra })
  frame(target('a', 0, 0), target('b', 60, 0, { adjustable: true }),
    target('x', 60, 25, { disabled: true }), target('touch', 60, 48, { focusable: false }), target('leave', 60, 70))
  s.backId = 'leave'
  s.focus('a')
  assert.deepEqual(events, [])
  s.pointer('move', point(7, 3, 1, 'mouse'))
  assert.equal(s.hoverId, 'a')
  key('ArrowRight')
  assert.equal(s.focusId, 'b')
  assert.equal(s.hoverId, '')
  key('ArrowLeft')
  assert.equal(events.at(-1).delta, -1)
  key('ArrowDown')
  assert.equal(s.focusId, 'leave')
  key('Tab')
  assert.equal(s.focusId, 'a')
  key('Tab', { shiftKey: true })
  assert.equal(s.focusId, 'leave')
  key('Home')
  key('Space')
  key('Enter', { repeat: true })
  key('Escape')
  assert.equal(key('Enter', { isComposing: true }), false)
  assert.deepEqual(events.filter(e => e.type === 'activate').map(e => e.id), ['a', 'leave'])
  frame(target('leave', 60, 70))
  assert.equal(s.focusId, '')
})

test('wheel units are normalized and the standard gamepad fires button edges and timed stick repeats', () => {
  const { s, frame, events } = fixture()
  frame(target('a', 0, 0), target('b', 0, 30), target('back', 0, 60))
  s.wheel({ ...point(0, 1, 1), deltaY: -3, deltaMode: 1 })
  assert.equal(events.at(-1).delta, -48)
  s.wheel({ ...point(0, 180, 70), deltaY: 1, deltaMode: 2 })
  assert.equal(events.at(-1).id, '')
  assert.equal(events.at(-1).delta, 100)
  s.wheel({ ...point(0, 180, 70), deltaY: 12, deltaMode: 0 })
  assert.equal(events.at(-1).delta, 6)
  const pad = { axes: [0, 0.7], buttons: [] }
  const step = () => s.gamepad(pad, 0.2)
  s.backId = 'back'
  step()
  step()
  assert.equal(s.focusId, 'a')
  step()
  assert.equal(s.focusId, 'b')
  pad.axes[1] = 0
  pad.buttons[0] = { pressed: true }
  step()
  step()
  pad.buttons[1] = { pressed: true }
  step()
  s.gamepad(null, 0)
  assert.deepEqual(events.filter(e => e.type === 'activate').map(e => e.id), ['b', 'back'])
})

test('repeated paragraph measurements are retained per font, with caller-owned rows and explicit invalidation', () => {
  const { ctx } = fixture()
  let count = 0
  ctx.measureText = text => { count++; return { width: text.length * 10 } }
  const paragraph = 'A measured line for a scrolling narrative journal.'
  const draw = () => wrapText(ctx, paragraph, 130)
  const lines = draw()
  const cold = count
  lines[0] = 'changed by caller'
  assert.notEqual(draw()[0], lines[0])
  assert.equal(count - cold, 1)
  ctx.font = '18px serif'
  draw()
  assert.equal(count, cold * 2 + 1)
  clearTextCache(ctx)
  draw()
  assert.equal(count, cold * 3 + 1)
})

test('word and CJK wrapping respect line budgets, punctuation, newlines and grapheme clusters', () => {
  const { ctx, calls, stack } = fixture()
  assert.deepEqual(wrapText(ctx, 'hello world', 50), ['hello', 'world'])
  assert.deepEqual(wrapText(ctx, '分行。示例', 20), ['分', '行。', '示例'])
  assert.deepEqual(wrapText(ctx, '1\r\n\r\n第二行', 35), ['1', '', '第二行'])
  assert.deepEqual(wrapText(ctx, 'A👩🏾‍🔬e\u0301🇸🇬', 10), ['A', '👩🏾‍🔬', 'e\u0301', '🇸🇬'])
  assert.deepEqual(wrapText(ctx, 'one\ntwo\nthree', 40, 2), ['one', 'two…'])
  assert.equal(fitText(ctx, 'ABC👩🏾‍🔬DEF', 50), 'ABC…')
  assert.equal(fitText(ctx, 'too small', 5), '')
  const o = { maxWidth: 50, lineHeight: 18, font: '16px sans-serif' }
  const block = measureTextBlock(ctx, 'hello world', o)
  assert.deepEqual(drawText(ctx, 'hello world', 4, 5, o), block)
  assert.deepEqual(block, { width: 50, height: 36, lineHeight: 18, lines: ['hello', 'world'] })
  assert.deepEqual(calls.filter(c => c[0] === 'fillText'), [['fillText', 'hello', 4, 14], ['fillText', 'world', 4, 32]])
  drawBox(ctx, rect(0, 0, 100, 40), { fill: '#000', radius: 4, stroke: '#fff', lineWidth: 2 })
  assert.deepEqual(calls.find(c => c[0] === 'roundRect'), ['roundRect', 1, 1, 98, 38, 3])
  assert.equal(ctx.font, '12px serif')
  assert.equal(stack.length, 0)
})
