import { CanvasSurface, SystemUI, PerformanceMeter } from 'web-fps-engine/ui'
import { station } from './guide.js'
import { Stage } from './stage.js'
import { theme, resizeSurface, ambient } from './ui/theme.js'
import { title, pause, saves, archive, dialog } from './ui/records.js'
import { settings, controls } from './ui/settings.js'
import { manual, memo } from './ui/manual.js'
import { equipment, inspect } from './ui/equipment.js'
import { hud, cameraLayer, overlays, fixtures, vitals } from './ui/hud.js'
import { activate, shortcut } from './ui/commands.js'

const movement = new Set(['down', 'move', 'up', 'cancel'])
const end = (phase) => phase === 'up' || phase === 'cancel'
const consume = (e) => {
  e.preventDefault()
  e.stopImmediatePropagation()
}

export class Interface {
  constructor(g) {
    this.g = g
    this.meter = new PerformanceMeter()
    this.canvas = g.o.engine.canvas
    this.surface = new CanvasSurface(document.getElementById('hud'), (e) => this.event(e))
    this.system = new SystemUI(this.surface, (a) => this.command(a), theme)
    resizeSurface(this.surface, this.g.profile?.hudDpr)
    this.stage = new Stage(this)
    this.needRender = true
    this.suspended = true
    this.selected = 'torch'
    this.guideID = 'walk'
    this.inspectID = null
    this.previous = ''
    this.hintFor = 0
    this.noticeText = ''
    this.showAnswer = false
    this.showPlan = false
    this.panelTab = 'optics'
    this.binding = null
    this.owned = new Map()
    this.pressKeys = new Set()
    this.input = g.touch ? 'touch' : 'keyboard'
    this.listeners()
  }

  get regions() {
    return this.surface.regions
  }
  region(id) {
    return this.surface.region(id)
  }
  at(x, y) {
    return this.surface.at(x, y)
  }

  // The scene is the sole native input target. Contact routing lives here,
  // independent of whatever is painted under a moving finger on later frames.
  listeners() {
    const capture = { capture: true, passive: false }
    for (const phase of movement)
      window.addEventListener('pointer' + phase, (e) => this.pointer(phase, e), capture)
    window.addEventListener(
      'lostpointercapture',
      (e) => {
        if (this.owned.has(e.pointerId)) this.pointer('cancel', e)
      },
      true,
    )
    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.g.top || this.suspended) return
        consume(e)
        this.surface.wheel(e)
        this.paint()
      },
      capture,
    )
    window.addEventListener(
      'click',
      (e) => {
        const up = this.lastRelease
        if (!e.detail || !up) return
        const age = e.timeStamp - up.timeStamp
        if (
          age >= 0 &&
          age < 720 &&
          (e.pointerId === up.pointerId || Math.hypot(e.clientX - up.clientX, e.clientY - up.clientY) < 12)
        ) {
          consume(e)
          this.lastRelease = null
        }
      },
      true,
    )
    window.addEventListener(
      'keyup',
      (e) => {
        if (this.pressKeys.delete(e.code)) this.lever()
      },
      true,
    )
    const blur = () => {
      this.cancel()
      this.owned.clear()
      this.binding = null
      this.refresh()
    }
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) blur()
    })
  }
  pointer(phase, e) {
    const { g, canvas, surface: s } = this
    if (this.suspended) return
    const id = e.pointerId
    let owner = this.owned.get(id)
    if (phase === 'down') {
      if (e.isPrimary) this.lastRelease = null
      this.input = e.pointerType === 'touch' ? 'touch' : 'keyboard'
      const hit = this.at(e.clientX, e.clientY)
      if (!g.top && (!hit || (g.input.locked && e.pointerType !== 'touch'))) {
        if (e.pointerType === 'touch' && e.clientX < s.width / 2 && !this.stick)
          this.stick = { id, x: e.clientX, y: e.clientY }
        return
      }
      owner = { secondary: e.button === 2, hit: hit?.id }
      this.owned.set(id, owner)
      canvas.setPointerCapture(id)
    }
    if (!owner) {
      if (this.stick?.id === id && end(phase)) this.stick = null
      if (g.top && phase === 'move' && !e.buttons && e.pointerType !== 'touch') {
        const old = s.hoverId
        s.pointer(phase, e)
        if (old !== s.hoverId) this.invalid = true
      }
      return
    }
    consume(e)
    if (end(phase)) {
      this.owned.delete(id)
      if (phase === 'up' && e.isPrimary) this.lastRelease = e
    }
    if (!owner.cancelled) {
      if (owner.secondary) {
        // CanvasSurface deliberately ignores non-primary buttons. Preserve
        // the viewer's right-drag roll and reverse click on the number wheels.
        if (owner.hit === 'specimen') {
          if (phase === 'down') this.stage.startDrag(e, 'specimen', this.region('specimen'))
          else if (phase === 'move') this.stage.moveDrag(e)
          else this.stage.endDrag(phase === 'cancel', e)
        } else if (
          phase === 'up' &&
          owner.hit?.startsWith('hit:code') &&
          this.at(e.clientX, e.clientY)?.id === owner.hit
        ) {
          this.hit(owner.hit.slice(4), -1)
        }
      } else s.pointer(phase, e)
    }
    if (end(phase) && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    this.invalid = true
    if (phase !== 'move') this.paint()
  }
  cancel() {
    // A cancelled UI press is still ours until physical release. In
    // particular its up event must never become a gameplay click.
    for (const o of this.owned.values()) o.cancelled = true
    this.surface.cancel()
    this.stage.endDrag(true)
    this.pressKeys.clear()
    this.g.developHeld = false
    this.lastItem = null
    this.stick = null
  }
  lever() {
    this.g.developHeld =
      this.g.top === 'photo' &&
      !this.g.s.progress.photo &&
      (this.pressKeys.size > 0 || this.surface.pressed('hit:lever'))
  }
  event(e) {
    const { id, type, original, region } = e,
      { g, stage, surface } = this
    // Continuous controls bypass semantic menu activation. Forward each
    // original sample exactly once, including the last one on a short tap.
    if (id.startsWith('touch:')) {
      if (movement.has(type)) g.input.canvasButton(id.slice(6), type, original)
      return
    }
    if (type === 'scroll') {
      if (id === 'specimen' || (g.top === 'radio' && id.startsWith('hit:'))) stage.wheel(original)
      else if (id.startsWith('hit:code')) this.hit(id.slice(4), -Math.sign(e.delta))
      else this.system.handle(e)
      return
    }
    const physical = id.startsWith('hit:'),
      item = id.startsWith('item:')
    if (id === 'hit:lever') {
      if (type === 'down') g.sound.play('ui_switch')
      this.lever()
      return
    }
    if (physical || id === 'specimen' || (item && e.source === 'pointer' && type !== 'focus')) {
      const name = physical ? id.slice(4) : item ? id.slice(5) : id
      if (type === 'down') stage.startDrag(original, name, region)
      else if (type === 'move') stage.moveDrag(original)
      else if (end(type)) {
        if (stage.endDrag(type === 'cancel', original)) {
          surface.suppressActivation(original.pointerId)
          this.lastItem = null
        }
      } else if (type === 'activate') {
        if (physical) this.hit(name, 1)
        if (item && !stage.contact) {
          const time = original.timeStamp
          if (this.lastItem?.name === name && time - this.lastItem.time < 330) this.inspect(name)
          else this.lastItem = { name, time }
        }
      }
      return
    }
    this.system.handle(e)
    if (type === 'focus' && e.source !== 'pointer') this.focusedEntry()
  }
  focusedEntry() {
    const id = this.surface.focusId
    if (this.g.top === 'guide' && id.startsWith('act:guide:') && this.guideID !== id.slice(10)) {
      this.guideID = id.slice(10)
      this.showAnswer = false
      this.refresh()
    } else if (this.g.top === 'bag' && id.startsWith('item:')) this.pickSelection(id.slice(5))
  }
  hit(id, delta) {
    const { g } = this
    if (id === 'fuse') g.panelInstall()
    if (id === 'breaker') this.action('test')
    if (id.startsWith('code')) {
      const i = Number(id.slice(-1))
      g.setDigit(i, g.code[i] + delta)
    }
    if (id === 'play') g.tapePlay()
    if (id.startsWith('note')) g.strike(Number(id.slice(-1)) + 1)
  }
  command({ id, value }) {
    if (id.startsWith('graphics:')) {
      if (this.g.top !== 'settings' || value === undefined) return
      const key = id.slice(9)
      this.g.settings.graphics = { ...this.g.settings.graphics, [key]: value }
      this.g.applySettings()
      this.refresh()
    } else if (id.startsWith('setting:')) {
      const key = id.slice(8)
      if (this.g.top === 'settings' && value !== undefined && value !== this.g.settings[key]) {
        if (key === 'quality') this.g.settings.graphics = {}
        this.g.settings[key] = value
        this.g.applySettings()
        this.refresh()
      }
    } else if (id.startsWith('act:')) this.action(id.slice(4))
    else if (id.startsWith('item:')) this.inspect(id.slice(5))
  }
  action(name) {
    activate(this, name)
  }
  pickSelection(id) {
    if (!this.g.bag.has(id)) return
    this.selected = id
    this.surface.focus('item:' + id)
    this.refresh()
  }
  rotate() {
    const { stage, g, selected } = this,
      c = stage.contact
    if (c?.kind === 'item') {
      c.rot = !c.rot
      stage.positionItem(c)
    } else {
      const p = g.bag.slots[selected]
      if (!p) return
      if (!g.bag.move(selected, p.x, p.y, !p.rot)) g.say('旋转空间不足 · 先移到空位')
      else stage.layout()
    }
    this.refresh()
  }
  inspect(id) {
    if (!this.g.bag.has(id)) return
    this.inspectID = id
    this.seenBack = false
    this.stage.examine(id)
    this.g.open('inspect')
  }
  key(e) {
    if (this.suspended) return
    this.input = 'keyboard'
    if (shortcut(this, e) || this.system.key(e) || this.surface.key(e)) {
      e.preventDefault()
      this.focusedEntry()
      this.paint()
    }
  }

  menu() {
    const g = this.g
    switch (g.top) {
      case 'title':
        return title(g)
      case 'guide':
        return manual(this)
      case 'pause':
        return pause(g)
      case 'saves':
        return saves(g)
      case 'archive':
        return archive(g)
      case 'settings':
        return settings(this)
      case 'controls':
        return controls(g)
      case 'memo':
        return memo(this)
      default:
        return dialog(this)
    }
  }
  refresh() {
    this.cached = null
    this.invalid = true
  }
  draw() {
    const { g } = this,
      top = g.top,
      old = this.previous
    if (top !== old) {
      this.cancel()
      this.system.reset()
      this.previous = top
      this.binding = null
      this.awaitNeutral = true
      this.showAnswer = false
      if (top === 'guide') {
        this.guideID = (g.started && !old && station(g.card)?.id) || g.demo || this.guideID
        this.showPlan = false
      }
      if (top === 'memo') this.memoPage = false
      if (!top) this.canvas.focus({ preventScroll: true })
      document.body.dataset.state = top || 'play'
      this.stage.show(top, old)
    }
    if (top === 'bag') this.stage.updateSlots = true
    this.needRender = true
    this.refresh()
    this.paint()
  }
  paint() {
    if (this.suspended) return
    const { g, surface: s, system, stage } = this
    const scene = !g.top || fixtures.has(g.top)
    const objects = g.top === 'bag' || g.top === 'inspect'
    let q
    if (scene) q = hud(this)
    else if (objects) q = g.top === 'bag' ? equipment(this) : inspect(this)
    else {
      if (!this.cached) this.cached = { background: ambient, ...this.menu() }
      q = this.cached
    }
    // Keep the cached instructions intact so they return when the notice expires.
    const saveNotice = g.top === 'saves' && this.noticeText
    if (saveNotice) {
      const { width, height } = s.safeArea
      q = { ...q, body: q.body.split('\n', 1)[0] + '\n' + saveNotice }
      if (width < 510 && height < 510) q.subtitle = undefined
    }
    q.input = this.input
    if (
      g.profile?.direct &&
      !g.top &&
      !this.invalid &&
      (!this.stick || g.o.native?.gpuStick) &&
      !this.owned.size &&
      !g.view.cut &&
      !g.view.cover &&
      !g.view.holding &&
      !g.sequence.isPlaying &&
      !g.compare &&
      !this.grip &&
      g.o.fx.night.value < 0.001
    ) {
      const key = JSON.stringify([q, vitals(g), this.noticeText, this.performanceText])
      if (this.lastOverlay === key) return
      this.lastOverlay = key
    } else this.lastOverlay = null
    if (g.o.native && g.o.native.reuseHUD(this, q, !g.top ? vitals(g) : '')) return
    s.begin()
    try {
      if (scene) cameraLayer(this, q)
      system.draw(q, performance.now() / 1000)
      if (objects) stage.sync(system.layout)
      if (!saveNotice) overlays(this)
      g.view.paint(s)
    } finally {
      s.end()
    }
    if (g.o.native) g.o.native.hudRevision++
    this.invalid = false
  }
  suspend() {
    this.suspended = true
    this.meter.reset()
    this.cancel()
  }
  resume() {
    this.suspended = false
    this.resize()
  }
  notice(text) {
    this.noticeText = text
    this.invalid = true
  }
  panelFeedback() {
    this.invalid = true
  }
  radioFeedback() {
    this.invalid = true
  }
  resize() {
    this.cancel()
    resizeSurface(this.surface, this.g.profile?.hudDpr)
    this.stage.resize()
    this.needRender = true
    this.refresh()
    this.paint()
  }
  frame(dt) {
    if (this.suspended) return
    const { g } = this
    if (!g.o.native) {
      if (!g.top && g.settings.showPerformance) {
        const { renderWidth, renderHeight } = g.o.pipeline
        const now = performance.now()
        if (!this.performanceText || now >= this.nextPercentile) {
          const stats = g.o.engine.stats.snapshot(Math.min(600, this.playFrames || 0))
          this.tail = stats.samples >= 100 ? '   P99 ' + stats.p99.toFixed(1) + ' ms' : ''
          this.nextPercentile = now + 1000
        }
        this.playFrames = (this.playFrames || 0) + 1
        this.performanceText =
          g.o.engine.backend.toUpperCase() +
          '   ' +
          this.meter.sample(renderWidth, renderHeight, now) +
          this.tail
      } else if (this.performanceText) {
        this.meter.reset()
        this.playFrames = 0
        this.performanceText = ''
      }
    }
    if (g.top) {
      const pad = navigator.getGamepads?.()?.[0]
      if (pad) {
        if (this.awaitNeutral) this.awaitNeutral = pad.buttons.some((b) => b.pressed)
        else if (this.surface.gamepad(pad, dt)) {
          this.input = 'gamepad'
          this.focusedEntry()
          this.invalid = true
        }
      }
    } else if (!g.sequence.isPlaying) this.hintFor = Math.max(0, this.hintFor - dt)
    // Keep simulation, input and the 3D camera at display rate. Reuse the last
    // overlay between paints unless a gesture or state transition needs it.
    if (g.profile?.direct && !g.top && !this.invalid && !g.view.cut && (!this.stick || g.o.native?.gpuStick) && !this.owned.size) {
      if (g.now < this.nextOverlay) return
      this.nextOverlay = g.now + 1 / 30
    }
    // Idle menus only animate a fine focus glint. Never reduce the update
    // rate of live props, gestures, subtitles, camera feedback or gameplay.
    if (
      !this.invalid &&
      !g.view.cut &&
      g.top &&
      g.top !== 'inspect' &&
      !fixtures.has(g.top) &&
      (theme.reducedMotion || g.now < this.nextGlint)
    )
      return
    this.nextGlint = g.now + 1 / 24
    this.paint()
  }
}
