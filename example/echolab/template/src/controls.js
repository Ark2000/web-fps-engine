import { Input, GripInput, bodyCameraInput } from 'web-fps-engine'
export const BASE_LOOK = 0.00231

// A swipe across the short side covers about 124 degrees on a phone.
// Cap it at desktop-tablet sizes so a thumb-sized gesture stays effective.
export function touchLookScale(w, h, sensitivity = 1) {
  return (2.16 * sensitivity) / Math.max(300, Math.min(740, w, h))
}
export const actions = {
  camera: { keys: ['KeyV'], pad: [15] },
  replay: { keys: ['KeyT'], pad: [14] },
  next: { keys: ['KeyN'] },
  forward: { keys: ['KeyW'] },
  back: { keys: ['KeyS'] },
  left: { keys: ['KeyA'] },
  right: { keys: ['KeyD'] },
  sprint: { keys: ['ShiftLeft', 'ShiftRight'], pad: [10] },
  crouch: { keys: ['KeyC', 'ControlLeft'] },
  duck: { pad: [1] },
  low: { keys: ['ControlRight'] },
  zoom: { keys: ['KeyZ'], mouse: [2], pad: [6], mouseUnlocked: true },
  use: { keys: ['KeyE'], pad: [0] },
  gripTrigger: { pad: [7] },
  grab: { mouse: [0], mouseUnlocked: true },
  hold: { keys: ['KeyQ'], pad: [4] },
  impact: { keys: ['KeyX'], pad: [5] },
  skip: { keys: ['Space'], pad: [9] },
  bag: { keys: ['Tab', 'KeyI'], pad: [3] },
  guide: { keys: ['KeyG'], pad: [8] },
  light: { keys: ['KeyF'], pad: [2] },
  torch: { keys: ['Digit1'] },
  lantern: { keys: ['Digit2'] },
  lighter: { keys: ['Digit3'] },
  scope: { keys: ['Digit4'] },
  pause: { keys: ['KeyP'], pad: [12] },
}

export const actionNames = {
  forward: '向前',
  back: '后退',
  left: '左移',
  right: '右移',
  sprint: '奔跑',
  crouch: '蹲伏',
  zoom: '凝视',
  use: '操作',
  hold: '屏息',
  light: '光源开关',
  bag: '装备箱',
  guide: '实验手册',
  pause: '暂停',
  skip: '跳过记录',
}
const fixed = new Set([...Object.values(actions).flatMap((a) => a.keys || []), 'KeyR', 'KeyB', 'KeyM'])
export function keyName(code) {
  return (
    { ShiftLeft: 'Shift', ControlLeft: 'Ctrl', Space: '空格', Tab: 'Tab' }[code] ||
    code?.replace(/^(Digit|Key)/, '') ||
    '＋'
  )
}
export function allowedKey(code) {
  return (
    typeof code === 'string' &&
    /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|BracketLeft|BracketRight|Backquote|Minus|Equal)$/.test(code) &&
    !fixed.has(code)
  )
}
export function cleanKeys(map) {
  const out = {},
    seen = new Set()
  for (const name of Object.keys(actionNames)) {
    const k = map?.[name]
    if (!allowedKey(k) || seen.has(k)) continue
    out[name] = k
    seen.add(k)
  }
  return out
}
export class Controls extends Input {
  constructor(target) {
    super({
      target,
      actions,
      arrowLook: 631,
      padLook: 875,
      spikeClamp: 149,
      touch: navigator.maxTouchPoints > 0 ? { visual: false } : false,
      dragLook: true,
    })
    this.aliases = {}
    const release = this.releaseAll
    this.releaseAll = () => {
      this.grips?.releaseAll()
      release()
    }
    this.pointerPixels = { x: 0, y: 0 }
    this.pan = { dx: 0, dy: 0 }
    this.gain = 1
    this.geometry('body')
  }
  geometry(mode, w = innerWidth, h = innerHeight) {
    this.splitPan = mode === 'body'
    const r = (this.rates =
      mode === 'body'
        ? bodyCameraInput(w, h)
        : {
            mouse: BASE_LOOK,
            drag: BASE_LOOK,
            touch: touchLookScale(w, h),
            horizontal: 631 * BASE_LOOK,
            vertical: 631 * BASE_LOOK,
            stick: 875 * BASE_LOOK,
            radius: 56,
            deadzone: 0.12,
            fov: 61,
          })
    this.touch?.setStick(r.radius, r.deadzone)
    return r
  }
  look(out) {
    this.lookRadians(out, this.rates, this.gain, this.pointerPixels, this.pan)
    this.grips?.padGrip(this.pan, this.rates.stick * this.gain)
    if (!this.splitPan) {
      out.dx += this.pan.dx
      out.dy += this.pan.dy
    }
  }
  bindGrips(handler) {
    this.grips?.dispose()
    this.grips = new GripInput(this, handler)
  }
  cancelGrip() {
    this.grips?.cancelGrip()
  }
  canvasButton(name, phase, e) {
    return this.grips?.canvasButton(name, phase, e) ?? false
  }
  endFrame() {
    this.grips?.endFrame()
    super.endFrame()
  }
  dispose() {
    this.grips?.dispose()
    super.dispose()
  }
  applyKeys(keys) {
    for (const name of Object.keys(actionNames)) {
      if (this.aliases[name] === keys[name]) continue
      // Keep the engine's original state for hardware, touch and mouse.
      // Only keyboard-only aliases are rebound while the overlay has focus.
      const alias = 'alt.' + name
      this.unbind(alias)
      if (keys[name]) this.bind(alias, { keys: [keys[name]] })
    }
    this.aliases = { ...keys }
  }
  down(name) {
    return this.grips?.down(name) || super.down(name) || (!!this.aliases?.[name] && super.down('alt.' + name))
  }
  pressed(name) {
    return (
      this.grips?.pressed(name) ||
      super.pressed(name) ||
      (!!this.aliases?.[name] && super.pressed('alt.' + name))
    )
  }
  canonical(code) {
    for (const [name, k] of Object.entries(this.aliases)) if (k === code) return actions[name].keys[0]
    return code
  }
}
