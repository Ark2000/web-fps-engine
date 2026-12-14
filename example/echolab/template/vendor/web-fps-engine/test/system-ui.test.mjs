import test from 'node:test'
import assert from 'node:assert/strict'
import { CanvasSurface, SystemUI, createUITheme } from 'web-fps-engine/ui'

// Geometry, text and action tests run in a clean npm installation with no browser.
// The companion system-ui.browser.mjs exercises real canvas and pointer capture.
function fixture(width = 960, height = 540, theme) {
  const content = [],
    events = [],
    unclaimed = [],
    stack = []
  const gradient = { addColorStop() {} }
  const c = new Proxy(
    {
      save() {
        stack.push({ font: this.font, fillStyle: this.fillStyle, globalAlpha: this.globalAlpha })
      },
      restore() {
        assert.ok(stack.length)
        Object.assign(this, stack.pop())
      },
      createLinearGradient() {
        return gradient
      },
      createRadialGradient() {
        return gradient
      },
      globalAlpha: 1,
      font: '16px serif',
      letterSpacing: '0px',
      measureText(v) {
        return { width: Array.from(v).length * Number(this.font.match(/([\d.]+)px/)[1]) * 0.61 }
      },
      fillText(str, x, y) {
        assert.ok(Number.isFinite(x) && Number.isFinite(y))
        content.push(str)
      },
    },
    {
      get(obj, key) {
        if (key in obj) return obj[key]
        return (...args) => {
          for (const value of args) if (typeof value === 'number') assert.ok(Number.isFinite(value), key)
        }
      },
    },
  )
  const canvas = { getContext: () => c, getBoundingClientRect: () => ({ left: 0, top: 0, width, height }) }
  const surface = new CanvasSurface(canvas, (e) => {
    if (!ui.handle(e)) unclaimed.push(e)
  })
  surface.resize(width, height, 1.5)
  const ui = new SystemUI(surface, (a) => events.push(a), theme)
  function show(page) {
    content.length = 0
    surface.begin()
    ui.draw(page, 0)
    surface.end()
    assert.equal(stack.length, 0)
    for (const r of surface.regions) {
      assert.ok(r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0)
      assert.ok(r.left + r.width <= width + 0.001 && r.top + r.height <= height + 0.001)
    }
  }
  function at(id, fx = 0.5, fy = 0.5) {
    const r = surface.region(id)
    assert.ok(r, id)
    return {
      clientX: r.left + r.width * fx,
      clientY: r.top + r.height * fy,
      button: 0,
      pointerId: 4,
      pointerType: 'touch',
    }
  }
  function click(id, fx = 0.5) {
    const p = at(id, fx)
    assert.equal(surface.pointer('down', p), true)
    assert.equal(surface.pointer('up', p), true)
  }
  const key = (code) => ui.key({ code }) || surface.key({ code })
  return { surface, show, ui, key, click, at, events, unclaimed, content }
}
const item = (id, label = id) => ({ id, label })
const back = { ...item('back'), hint: 'Esc', padHint: 'B' }
const menu = {
  kind: 'pause',
  title: 'Break',
  back,
  items: [item('resume'), { ...item('skip'), disabled: true }, item('return')],
}
const rows = [
  { ...item('level'), type: 'range', min: 0, max: 1, step: 0.05, value: 0.65 },
  { ...item('mode'), type: 'choice', value: 'a', options: [item('a'), item('b'), item('c')] },
  { ...item('night'), type: 'toggle', value: true, labels: ['off', 'on'] },
  { ...item('shortcut'), type: 'binding', value: 'K' },
]
test('SystemUI honors caller back routing, disabled options, theme replacement and input-specific glyphs', () => {
  const { ui, surface, show, events, content, key, click } = fixture()
  surface.backId = 'return'
  show(menu)
  assert.equal(surface.backId, 'return')
  assert.ok(content.includes('Esc'))
  const disabled = surface.region('skip')
  assert.equal(surface.at(disabled.left + 1, disabled.top + 1), undefined)
  key('Escape')
  assert.deepEqual(events.pop(), { id: 'return' })
  show({ ...menu, input: 'gamepad' })
  assert.ok(content.includes('B'))
  ui.setTheme(createUITheme({ scale: 1.2, accent: '#8dddf0', reducedMotion: true }))
  show({ ...menu, input: 'touch' })
  assert.ok(!content.includes('Esc') && !content.includes('B'))
  click('back')
  assert.deepEqual(events.pop(), { id: 'back' })
  surface.backId = ''
  show(menu)
  assert.equal(surface.backId, 'back')
  show({ kind: 'menu', title: 'x' })
  assert.equal(surface.backId, '')
})
test('SystemUI preserves task item detail, page subtitle, selection, body and map geometry', () => {
  const { show, content, ui, click, events } = fixture()
  const task = {
    kind: 'tasks',
    title: 'Objective',
    items: [
      { ...item('one', 'First'), detail: 'Eleven' },
      { ...item('two', 'Second'), detail: 'Twelve' },
    ],
    selected: 'two',
    subtitle: 'Field',
    body: 'Seven',
  }
  show(task)
  for (const s of ['First', 'Eleven', 'Second', 'Twelve', 'Field', 'Seven']) assert.ok(content.includes(s), s)
  show({
    ...task,
    kind: 'map',
    map: { width: 400, height: 300, rooms: [[4, 5, 50, 100]], markers: [{ ...item('pin'), x: 220, y: 122 }] },
  })
  assert.ok(ui.layout.map.width > 0)
  click('pin')
  assert.deepEqual(events, [{ id: 'pin' }])
})
test('SystemUI settings use exact detents, boolean toggle, a binding request, and cyclic choice', () => {
  const { show, events, surface, key, click } = fixture()
  show({ kind: 'settings', title: 'Options', rows, back })
  surface.focus('level')
  key('ArrowRight')
  click('mode', 0.94)
  click('night')
  click('shortcut')
  assert.deepEqual(events, [
    { id: 'level', value: 0.7 },
    { id: 'mode', value: 'b' },
    { id: 'night', value: false },
    { id: 'shortcut' },
  ])
  assert.equal(rows[0].value, 0.65)
})
test('SystemUI reaches long-list endpoints without partial rows; swiping cancels activation', () => {
  const { show, surface, events, key, at } = fixture(400, 680)
  const page = {
    kind: 'journal',
    title: 'Route',
    items: Array.from({ length: 30 }, (_, i) => item('stop' + i)),
  }
  show(page)
  const start = at('stop1')
  surface.pointer('down', start)
  surface.pointer('move', { ...start, clientY: 0 })
  surface.pointer('up', { ...start, clientY: 0 })
  show(page)
  assert.ok(!surface.region('stop0'))
  assert.equal(events.length, 0)
  key('End')
  show(page)
  assert.equal(surface.focusId, 'stop29')
  key('Enter')
  assert.deepEqual(events.pop(), { id: 'stop29' })
  key('Home')
  show(page)
  assert.equal(surface.focusId, 'stop0')
  for (const r of surface.regions) assert.ok(r.height > 35)
})
test('SystemUI grid drags propose cell placements once, support cancel, and retain model ownership', () => {
  const { ui, surface, show, events, at, unclaimed } = fixture()
  const page = {
    kind: 'inventory',
    title: 'Kit',
    columns: 8,
    rows: 5,
    items: [{ ...item('lamp'), x: 1, y: 0, w: 2, h: 1 }],
  }
  show(page)
  const p = at('lamp'),
    unit = ui.layout.grid.width / 8
  for (const phase of ['cancel', 'up']) {
    surface.pointer('down', p)
    const dest = { ...p, clientX: p.clientX + unit * 1.25, clientY: p.clientY + unit * 2 }
    surface.pointer('move', dest)
    show(page)
    surface.pointer(phase, dest)
  }
  assert.deepEqual(events, [{ id: 'lamp', drop: { x: 2, y: 2 } }])
  assert.equal(page.items[0].x, 1)
  show({ ...page, externalDrag: true })
  surface.pointer('down', p)
  surface.pointer('cancel', p)
  assert.deepEqual(
    unclaimed.map((e) => e.type),
    ['down', 'cancel'],
  )
  show({ kind: 'inspect', title: 'Item', gesture: item('orbit') })
  assert.ok(ui.layout.specimen && !ui.layout.grid)
  const contact = at('orbit')
  surface.pointer('down', contact)
  surface.pointer('move', contact)
  surface.pointer('cancel', contact)
  assert.deepEqual(
    unclaimed.slice(-3).map((e) => e.type),
    ['down', 'move', 'cancel'],
  )
})
test('SystemUI HUD handles multilingual captions, safe areas, traceable actions and opt-in contrast', () => {
  const { surface, content, show, click, events } = fixture(480, 900, { contrast: true })
  surface.setSafeArea({ top: 43, left: 10, right: 20, bottom: 30 })
  show({
    kind: 'hud',
    title: '',
    speaker: 'L',
    caption: '東岸 • Fog',
    prompt: { ...item('take', 'Pick up'), hint: 'E' },
    input: 'touch',
    controls: [{ ...item('crouch'), left: 20, top: 700, width: 55, height: 55 }],
  })
  assert.ok(!content.includes('E'))
  assert.ok(content.some((s) => s.includes('東岸')))
  click('take')
  click('crouch')
  assert.deepEqual(events, [{ id: 'take' }, { id: 'crouch' }])
})

test('SystemUI long prose scrolls separately from the list, can reach the last line and resets for new text', () => {
  const { surface, show, ui, key, content, events, at } = fixture(390, 844)
  const page = {
    kind: 'journal',
    title: 'Logs',
    items: [item('chief'), item('deck')],
    selected: 'chief',
    bodyId: 'story',
    body: 'First line\n' + 'Shipping forecast.\n'.repeat(40) + 'Last line',
  }
  show(page)
  assert.ok(content.includes('First line'))
  const before = surface.region('chief').top
  const p = at('story')
  surface.wheel({ ...p, deltaMode: 0, deltaY: 7000 })
  show(page)
  assert.ok(content.includes('Last line'))
  assert.equal(surface.region('chief').top, before)
  surface.focus('story')
  key('Home')
  show(page)
  assert.ok(content.includes('First line'))
  key('End')
  show(page)
  assert.ok(content.includes('Last line'))
  show({ ...page, body: 'Short entry' })
  assert.ok(!ui.layout.body)
  assert.ok(content.includes('Short entry'))
  assert.equal(events.length, 0)
})
test('SystemUI returns a range to its exact initial value across immutable host updates', () => {
  const { surface, show, at, events } = fixture()
  const page = {
    kind: 'settings',
    title: 'Options',
    rows: [{ ...rows[0], min: 0, max: 1, step: 1, value: 0 }],
  }
  show(page)
  const start = at('level', 0.63)
  surface.pointer('down', start)
  surface.pointer('move', { ...start, clientX: 930 })
  show({ ...page, rows: [{ ...page.rows[0], value: 1 }] })
  surface.pointer('move', { ...start, clientX: 10 })
  surface.pointer('up', { ...start, clientX: 10 })
  assert.deepEqual(events, [
    { id: 'level', value: 1 },
    { id: 'level', value: 0 },
  ])
})
