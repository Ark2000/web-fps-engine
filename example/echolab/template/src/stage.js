import * as T from 'three/webgpu'
import { clamp } from 'web-fps-engine'
import { V, pi, half, group, shadow } from './art.js'
import { point } from './fixtures.js'
import { makeItem } from './objects.js'
import { COLS, ROWS, size } from './state.js'
import { beginFixture, moveFixture, endFixture } from './fixture-grip.js'
import { ambient } from './ui/theme.js'

export class Stage {
  constructor(ui) {
    this.ui = ui
    this.g = ui.g
    this.scene = new T.Scene()
    const background = document.createElement('canvas')
    background.width = 768
    background.height = 432
    const c = background.getContext('2d')
    c.fillStyle = '#060b10'
    c.fillRect(0, 0, 768, 432)
    c.filter = 'blur(24px)'
    c.globalAlpha = 0.36
    c.drawImage(ambient, -50, -40, 868, 512)
    c.filter = 'none'
    for (const [x, y, light] of [
      [640, 120, '#45657a'],
      [100, 356, '#925125'],
    ]) {
      const g = c.createRadialGradient(x, y, 0, x, y, 365)
      g.addColorStop(0, light)
      g.addColorStop(1, 'transparent')
      c.fillStyle = g
      c.globalAlpha = 0.23
      c.fillRect(0, 0, 768, 432)
    }
    this.scene.background = new T.CanvasTexture(background)
    this.scene.background.colorSpace = T.SRGBColorSpace
    this.scene.environment = this.g.o.scene.environment
    this.scene.environmentIntensity = 1.09
    this.scene.add(new T.HemisphereLight(0xfff6e5, 0x899393, 1.31))
    point(this.scene, -238, 291, 401, 0xffd69b, 452000, 1750)
    point(this.scene, 639, 94, 321, 0x95d8ff, 301000, 1650)
    const key = new T.DirectionalLight('#ffe6c1', 1.68)
    key.position.set(1, 2, 2)
    this.scene.add(key)
    const rim = new T.DirectionalLight('#abc6f0', 2.3)
    rim.position.set(-1, 0.3, -0.65)
    this.scene.add(rim)
    this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000)
    this.cam.position.z = 2000
    this.library = {}
    this.bagItems = new Map()
    this.stage = group(this.scene)
    this.preview = group(this.stage)
    this.case = group(this.stage)
    this.zoom = 1
    this.contact = null
    this.pointers = new Map()
    this.axis = V()
    this.delta = new T.Quaternion()
    this.target = new T.Quaternion()
    this.velocity = V()
    this.front = V()
    this.dirty = true
  }
  model(id) {
    if (!this.library[id]) this.library[id] = makeItem(id)
    return this.library[id].clone(true)
  }
  resize() {
    this.cam.left = -this.ui.surface.width * 0.5
    this.cam.right = this.ui.surface.width * 0.5
    this.cam.top = this.ui.surface.height * 0.5
    this.cam.bottom = -this.ui.surface.height * 0.5
    this.cam.updateProjectionMatrix()
    this.dirty = true
    this.bounds = null
    this.area = null
    this.g.view.resize()
  }
  show(top, old) {
    this.endDrag(true)
    this.pointers.clear()
    this.g.view.show(top, old)
    this.case.visible = top === 'bag'
    this.preview.visible = top === 'inspect' || top === 'bag'
    if (top === 'bag') this.previewID = null
    this.resize()
  }
  examine(id) {
    this.previewID = id
    this.preview.clear()
    const model = this.model(id)
    if (id === 'torch') model.rotation.y = half + 0.264
    if (id === 'scope') model.rotation.x = 0.49
    const bounds = new T.Box3().setFromObject(model)
    model.position.sub(bounds.getCenter(V()))
    this.rawBox = bounds.getSize(V())
    this.preview.add(model)
    this.area = null
    this.dirty = true
    this.preview.rotation.set(-0.146, -0.208, 0, 'YXZ')
    this.zoom = 1
    this.turning = false
    this.velocity.set(0, 0, 0)
  }
  // Project from live hardware into Surface coordinates. The active contact
  // keeps its original rectangle even if a moving handle changes the next one.
  placeHits() {
    const { g, ui } = this
    const fixture = g.lab.live[g.top],
      cam = g.o.camera,
      surface = ui.surface
    if (!fixture || g.view.actionLocked) return
    const at = (name, label, x, y, z, w, h, node) => {
      const center = node ? node.getWorldPosition(V()) : fixture.localToWorld(V(x, y, z))
      const p = center.clone().project(cam)
      const depth = -center.applyMatrix4(cam.matrixWorldInverse).z
      if (depth <= 0 || Math.abs(p.z) > 1) return
      const pixels = surface.height / (2 * depth * Math.tan((cam.fov * pi) / 360))
      const width = w * pixels,
        height = h * pixels
      surface.add({
        id: 'hit:' + name,
        label,
        left: ((1 + p.x) * surface.width) / 2 - width / 2,
        top: ((1 - p.y) * surface.height) / 2 - height / 2,
        width,
        height,
        focusable: false,
      })
    }
    if (g.top === 'panel') {
      at('fuse', '装入保险管', -0.488, -0.01, 0.35, 0.432, 0.559)
      at('breaker', '扳动红柄合闸', 0.512, -0.247, 0.372, 0.299, 0.275)
      for (let i = 0; i < 3; i++)
        at('code' + i, '调节第 ' + (i + 1) + ' 位', -0.144 + i * 0.182, -0.094, 0.325, 0.176, 0.526)
    } else if (g.top === 'radio') {
      at('scale', '选择频率', 0.146, 0.155, 0.315, 0.669, 0.185)
      at('dial', '拖动调谐', 0.382, -0.108, 0.44, 0.335, 0.326)
      at('play', '播放校准音', -0.398, -0.091, 0.341, 0.243, 0.24, g.lab.evidence.transport?.key)
      for (let i = 0; i < 4; i++)
        at('note' + i, '琴键 ' + (i + 1), -0.146 + i * 0.094, -0.154, 0.375, 0.093, 0.179)
    } else if (g.top === 'photo' && !g.s.progress.photo) {
      at('lever', '按住压杆显影', -0.52, 1.095, 0.174, 0.3, 0.28, g.lab.live.pressGrip)
    }
  }
  // SystemUI owns both rectangles. There is no parallel grid calculation
  // for the Three scene and no DOM layout pass between input and rendering.
  sync(layout) {
    const { g, ui } = this
    if (g.top === 'bag') {
      const b = layout.grid
      if (
        b &&
        (!this.bounds ||
          this.bounds.width !== b.width ||
          this.bounds.left !== b.left ||
          this.bounds.top !== b.top ||
          this.updateSlots)
      )
        this.layout()
      if (this.previewID !== ui.selected) {
        this.examine(ui.selected)
        this.preview.rotation.set(-0.22, -0.34, 0.12, 'YXZ')
      }
    }
    const box = g.top === 'bag' ? layout.preview : layout.specimen
    if (!box) return
    if (!this.area || ['left', 'top', 'width', 'height'].some((k) => this.area[k] !== box[k])) {
      this.area = box
      this.scalePreview()
    }
  }
  layout() {
    const b = this.ui.system.layout.grid
    if (!b || this.g.top !== 'bag') return
    this.updateSlots = false
    const unit = b.width / COLS
    this.bounds = b
    this.cell = unit
    this.case.position.set(
      b.left + b.width / 2 - this.ui.surface.width / 2,
      this.ui.surface.height / 2 - b.top - b.height / 2,
      0,
    )
    this.case.scale.setScalar(unit)
    const slots = this.g.bag.slots
    for (const [id, o] of this.bagItems)
      if (!slots[id]) {
        o.removeFromParent()
        this.bagItems.delete(id)
      }
    for (const [id, p] of Object.entries(slots)) {
      let o = this.bagItems.get(id)
      if (!o) {
        o = group(this.case)
        const model = this.model(id)
        if (id === 'torch') model.rotation.y = half
        if (id === 'scope') model.rotation.x = -1.234
        if (id === 'core') model.rotation.z = half
        if (id === 'spool') model.rotation.z = 0.335
        if (id === 'photo') model.rotation.z = -0.07
        model.updateMatrixWorld()
        const b = new T.Box3().setFromObject(model),
          dim = b.getSize(V()),
          [w, h] = size(id)
        const scale = Math.min((w - 0.136) / dim.x, (h - 0.128) / dim.y, 1.41 / dim.z)
        model.position.copy(b.getCenter(V())).multiplyScalar(-scale)
        model.scale.setScalar(scale)
        const shade = shadow(o, 0.029, -0.066, -0.565, w * 1.15, h * 1.13, 0.91)
        shade.rotation.x = 0
        o.add(model)
        this.bagItems.set(id, o)
      }
      const [w, h] = size(id, p.rot)
      o.position.set(-COLS / 2 + p.x + w / 2, ROWS / 2 - p.y - h / 2, 0.69)
      o.rotation.z = p.rot ? -half : 0
    }
    this.dirty = true
  }
  scalePreview() {
    const { area, rawBox: dim } = this
    if (!dim || !area) return
    this.preview.visible = area.width > 1 && area.height > 1
    const { width, height } = this.ui.surface
    const bag = this.g.top === 'bag'
    const longest = Math.max(dim.x, dim.y, dim.z)
    const scale = Math.min(
      (area.width * (bag ? 0.83 : 0.78)) / Math.max(dim.x, longest * 0.47),
      (area.height * (bag ? 0.82 : 0.85)) / Math.max(dim.y, longest * 0.57),
    )
    this.preview.scale.setScalar(scale * this.zoom)
    this.preview.position.set(
      area.left + area.width / 2 - width / 2,
      height / 2 - area.top - area.height / 2,
      0,
    )
    this.dirty = true
  }
  get viewingBack() {
    return this.front.set(0, 0, 1).applyQuaternion(this.preview.quaternion).z < -0.632
  }
  setView(x, y) {
    this.target.setFromEuler(new T.Euler(x, y, 0, 'YXZ'))
    this.turning = true
    this.velocity.set(0, 0, 0)
  }
  flip() {
    this.setView(-0.043, this.viewingBack ? 0 : pi)
  }
  orbit(dx, dy, roll = 0) {
    const delta = this.axis.set(dy, dx, roll),
      angle = delta.length()
    if (angle < 1e-8) return
    this.delta.setFromAxisAngle(delta.divideScalar(angle), angle)
    this.preview.quaternion.premultiply(this.delta).normalize()
    this.dirty = true
  }
  update(dt) {
    if (this.g.top !== 'inspect') return
    if (this.turning) {
      const q = this.preview.quaternion
      q.slerp(this.target, 1 - Math.exp(-dt * 11.7))
      if (q.angleTo(this.target) < 0.001) {
        this.turning = false
        q.copy(this.target)
      }
      this.dirty = true
    } else if (!this.pointers.size && this.velocity.lengthSq() > 0.0004) {
      const v = this.velocity.multiplyScalar(Math.exp(-dt * 10))
      this.orbit(v.x * dt, v.y * dt, v.z * dt)
    }
    if (this.viewingBack && !this.ui.seenBack) {
      this.ui.seenBack = true
      if (this.ui.inspectID === 'tape') this.g.check('inspect')
    }
  }
  pinching() {
    const [a, b] = this.pointers.values()
    return { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), angle: Math.atan2(b.y - a.y, b.x - a.x) }
  }
  render() {
    if (!this.dirty) return
    this.dirty = false
    this.g.o.engine.renderer.render(this.scene, this.cam)
  }
  startDrag(e, hit, rect) {
    const { g, ui } = this
    if (g.top === 'inspect' && hit === 'specimen') {
      if (this.pointers.size >= 2) return
      this.turning = false
      this.velocity.set(0, 0, 0)
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      this.contact = {
        x: e.clientX,
        y: e.clientY,
        time: e.timeStamp,
        roll: e.button === 2 || e.shiftKey,
        kind: 'inspect',
      }
      if (this.pointers.size > 1) this.pinch = this.pinching()
    } else if (!this.contact && g.top === 'bag' && g.bag.has(hit)) {
      ui.pickSelection(hit)
      const p = g.bag.slots[hit]
      this.contact = {
        kind: 'item',
        key: hit,
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        sx: p.x,
        sy: p.y,
        rot: p.rot,
        startRot: p.rot,
        dx: 0,
        dy: 0,
      }
    } else if (!this.contact && (g.top === 'panel' || g.top === 'radio')) {
      this.contact = beginFixture(g, e, hit, rect)
    }
  }
  moveDrag(e) {
    const c = this.contact
    if (!c) return
    if (c.fixture) return moveFixture(this.g, c, e)
    const dx = e.clientX - c.x,
      dy = e.clientY - c.y
    if (c.kind === 'inspect') {
      if (!this.pointers.has(e.pointerId)) return
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.pointers.size > 1) {
        const next = this.pinching()
        this.zoom = clamp((this.zoom * next.d) / this.pinch.d, 0.43, 2.8)
        const twist = this.pinch.angle - next.angle
        this.orbit(0, 0, Math.atan2(Math.sin(twist), Math.cos(twist)))
        this.pinch = next
        this.scalePreview()
        this.velocity.set(0, 0, 0)
      } else {
        const k = Math.min(0.017, Math.max(0.005, 6 / Math.min(540, innerHeight)))
        const x = c.roll ? 0 : dx * k,
          y = c.roll ? 0 : dy * k,
          z = c.roll ? -dx * k : 0
        this.orbit(x, y, z)
        const dt = clamp((e.timeStamp - c.time) / 1000, 0.011, 0.12)
        this.velocity.set(x / dt, y / dt, z / dt).clampLength(0, 3.6)
      }
      Object.assign(c, { x: e.clientX, y: e.clientY, time: e.timeStamp })
    }
    if (c.kind === 'item' && c.pointer === e.pointerId) {
      c.dx = dx
      c.dy = dy
      this.positionItem(c)
    }
  }
  positionItem(c) {
    const [w, h] = size(c.key, c.rot),
      dx = c.dx / this.cell,
      dy = c.dy / this.cell
    c.dest = { x: c.sx + Math.round(dx), y: c.sy + Math.round(dy) }
    const o = this.bagItems.get(c.key)
    o.position.set(-COLS / 2 + c.sx + w / 2 + dx, ROWS / 2 - c.sy - h / 2 - dy, 2.079)
    o.rotation.z = c.rot ? -half : 0
    this.dirty = true
  }
  endDrag(cancel = false, event = null) {
    const c = this.contact
    if (!c) return false
    if (c.kind === 'inspect') {
      if (event && !this.pointers.delete(event.pointerId)) return false
      if (!event) this.pointers.clear()
      if (cancel || !event || event.timeStamp - c.time > 80) this.velocity.set(0, 0, 0)
      if (this.pointers.size) {
        const [pt] = this.pointers.values()
        Object.assign(c, pt, { time: event?.timeStamp || 0 })
        return true
      }
      this.contact = null
      return true
    }
    if (event && c.pointer !== event.pointerId) return false
    if (c.fixture) {
      this.contact = null
      return endFixture(this.g, c, cancel, event)
    }
    if (!cancel && event) this.moveDrag(event)
    this.contact = null
    const dest = c.dest || { x: c.sx, y: c.sy }
    if (!cancel && !this.g.bag.move(c.key, dest.x, dest.y, c.rot))
      this.g.say('位置重叠或超出箱沿，已放回原位')
    this.layout()
    return cancel || Math.hypot(c.dx, c.dy) > 7 || c.rot !== c.startRot
  }
  wheel(e) {
    if (this.g.top === 'inspect') {
      this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.0012), 0.43, 2.8)
      this.scalePreview()
    }
    if (this.g.top === 'radio') this.g.tune(this.g.s.frequency - Math.sign(e.deltaY) * 0.1)
  }
}
