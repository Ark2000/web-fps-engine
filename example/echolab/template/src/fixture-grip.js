// Device-specific mappings for WFE. UI owns pointer capture and passes
// CSS rectangles measured when the player touches a control.
import { clamp, DetentedDial, LeverStroke } from 'web-fps-engine'
import { SIGNAL } from './profile.js'

export function beginFixture(g, e, hit, rect) {
  if (!rect || !hit || g.device.panel) return null
  const { clientX: x, clientY: y, pointerId: pointer } = e
  const slop = e.pointerType === 'touch' ? 7 : 4
  const c = { fixture: true, kind: hit, pointer }
  if (g.top === 'panel' && !g.s.progress.power) {
    if (hit === 'breaker') {
      // The lever tip travels 0.17 m through a 0.275 m projected hit area.
      c.stroke = new LeverStroke(x, y, { travel: clamp(rect.height * 0.62, 22, 145), slop })
      return c
    }
    if (/^code[0-2]$/.test(hit)) {
      c.kind = 'code'
      c.i = Number(hit.slice(-1))
      c.stroke = new DetentedDial(x, y, {
        initial: g.code[c.i],
        detentPixels: clamp(rect.height * 0.162, 14, 43),
        slop,
      })
      return c
    }
  }
  if (g.top !== 'radio') return null
  if (hit === 'scale') {
    c.initial = g.s.frequency
    c.rect = rect
    moveFixture(g, c, e)
    return c
  }
  if (hit !== 'dial') return null
  c.stroke = new DetentedDial(x, y, {
    initial: g.s.frequency,
    slop,
    min: 88,
    max: 108,
    unitsPerRadian: 1 / SIGNAL.dialRadians,
    finePerPixel: 0.044,
    cx: rect.left + rect.width / 2,
    cy: rect.top + rect.height / 2,
    radius: Math.max(1, Math.min(rect.width, rect.height) / 2),
  })
  return c
}

export function moveFixture(g, c, e) {
  if (c.pointer !== e.pointerId || g.device.panel) return
  if (c.kind === 'scale') {
    g.tune(clamp(88 + (20 * (e.clientX - c.rect.left)) / c.rect.width, 88, 108))
    return
  }
  const stroke = c.stroke,
    prev = stroke.value
  const value = stroke.move(e.clientX, e.clientY)
  if (c.kind === 'breaker') {
    if (stroke.moved) g.device.pull(stroke)
  } else if (value !== prev) {
    if (c.kind === 'code') g.setDigit(c.i, value)
    else g.tune(value)
  }
}

// True consumes the subsequent click. Keep the last pointerup sample,
// including swipes shorter than one rendering frame.
export function endFixture(g, c, cancel, e) {
  if (e && c.pointer !== e.pointerId) return false
  if (!cancel && e) moveFixture(g, c, e)
  const s = c.stroke
  if (c.kind === 'breaker') {
    if (s.release(cancel) && g.top === 'panel') g.panelTest()
    g.device.releasePull()
  } else if (cancel && c.kind === 'code' && s.value !== s.initial) g.setDigit(c.i, s.initial)
  else if (cancel && c.kind === 'dial') g.tune(s.initial)
  else if (cancel && c.kind === 'scale') g.tune(c.initial)
  return cancel || !!s?.moved || c.kind === 'dial' || c.kind === 'scale'
}
