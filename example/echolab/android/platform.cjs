const { Endpoint, route } = require('../native/events.mjs')
const fs = require('fs')
const audio = require('web-audio-engine')
const channel = [new Float32Array(256), new Float32Array(256)]
let current
class AudioContext extends audio.RenderingAudioContext {
  constructor() {
    super({ sampleRate: 24000, blockSize: 256, channels: 2 })
    current = this
    this.voices = []
    for (const k of ['position', 'forward', 'up']) for (const a of 'XYZ') this.listener[k + a] = { value: 0 }
  }
  createPanner() {
    const source = this.createGain(),
      pan = this.createStereoPanner()
    source.connect(pan)
    source.connect = pan.connect.bind(pan)
    source.disconnect = pan.disconnect.bind(pan)
    for (const a of 'XYZ') source['position' + a] = { value: 0 }
    this.voices.push([source, pan])
    return source
  }
  render(api) {
    const l = this.listener
    for (const [s, p] of this.voices) {
      const x = s.positionX.value - l.positionX.value,
        y = s.positionY.value - l.positionY.value,
        z = s.positionZ.value - l.positionZ.value
      const d = Math.max(0.1, Math.hypot(x, y, z)),
        r = s.refDistance || 1
      p.pan.value = Math.max(-1, Math.min(1, (z * l.forwardX.value - x * l.forwardZ.value) / d))
      s.gain.value = r / (r + (s.rolloffFactor ?? 1) * Math.max(0, d - r))
    }
    for (let i = 0; i < 6 && api.audio() < 1024; i++) {
      this._impl.process(channel, 0)
      api.audio(...channel)
    }
  }
}
exports.audio = (api) => {
  if (current?.state === 'running' && api.audio) current.render(api)
}
exports.setup = (canvas, w, h, api) => {
  const { Image, ImageData, Path2D, DOMMatrix, createCanvas, GlobalFonts } = canvas
  for (const [file, name] of [
    ['NotoSansCJK-Regular.ttc', 'Noto Sans SC'],
    ['NotoSerifCJK-Regular.ttc', 'Noto Serif CJK SC'],
    ['Roboto-Regular.ttf', 'Consolas'],
  ]) {
    const path = '/system/fonts/' + file
    if (fs.existsSync(path)) GlobalFonts.registerFromPath(path, name)
  }
  const win = new Endpoint(),
    doc = new Endpoint(),
    scene = new Endpoint(),
    hud = createCanvas(w, h)
  const attrs = new Set(),
    captured = new Set(),
    chain = [win, doc, scene]
  Object.assign(doc, {
    defaultView: win,
    body: { dataset: {} },
    hidden: false,
    visibilityState: 'visible',
    getElementById: (id) => (id === 'hud' ? hud : scene),
    createElement: () => createCanvas(1, 1),
    exitPointerLock() {},
  })
  Object.assign(scene, {
    tagName: 'CANVAS',
    ownerDocument: doc,
    style: {},
    width: w,
    height: h,
    clientWidth: w,
    clientHeight: h,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h }),
    focus() {},
    setAttribute: (k) => attrs.add(k),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    setPointerCapture: (id) => captured.add(id),
    releasePointerCapture: (id) => captured.delete(id),
    hasPointerCapture: (id) => captured.has(id),
  })
  hud.getBoundingClientRect = scene.getBoundingClientRect
  const file = (k) => 'save-' + encodeURIComponent(k) + '.json'
  const localStorage = {
    getItem: (k) => (fs.existsSync(file(k)) ? fs.readFileSync(file(k), 'utf8') : null),
    setItem(k, v) {
      const f = file(k)
      fs.writeFileSync(f + '.tmp', v)
      fs.renameSync(f + '.tmp', f)
    },
    removeItem: (k) => fs.rmSync(file(k), { force: true }),
  }
  const globals = {
    document: doc,
    innerWidth: w,
    innerHeight: h,
    devicePixelRatio: 1,
    Image,
    ImageData,
    Path2D,
    DOMMatrix,
    localStorage,
    navigator: { maxTouchPoints: 10, getGamepads: () => [], userAgent: 'Android' },
    AudioContext,
    AudioBuffer: audio.api.AudioBuffer,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: (q) => ({ matches: q.includes('coarse'), addEventListener() {}, removeEventListener() {} }),
  }
  Object.assign(win, globals)
  Object.assign(globalThis, globals, { window: win, self: win })
  return {
    backend: 'vulkan',
    gpuStick: true,
    scene,
    hud,
    doc,
    hudRevision: 0,
    reuseHUD: () => false,
    setLock() {},
    exportSave(data) {
      fs.writeFileSync('export.json', data)
      api.action(2)
      return false
    },
    importSave() {
      api.action(3)
    },
    handle(a, id, x, y) {
      if (a === 5) {
        route([win], 'blur', {})
        route([win], 'pagehide', {})
        return
      }
      if (a === 4) {
        for (const kind of ['keydown', 'keyup']) route(chain, kind, { code: 'Escape', key: 'Escape' })
        return
      }
      route(chain, 'pointer' + ['down', 'up', 'move', 'cancel'][a], {
        pointerType: 'touch',
        pointerId: id + 1,
        isPrimary: id === 0,
        clientX: x,
        clientY: y,
        button: a === 2 ? -1 : 0,
        buttons: a === 1 || a === 3 ? 0 : 1,
        detail: 1,
        movementX: 0,
        movementY: 0,
      })
    },
  }
}
