import { Euler, Quaternion, Vector3 } from 'three/webgpu'
import { CameraPose, CameraTransition, clamp, mix } from 'web-fps-engine'
import { theme } from './ui/theme.js'
import { clearEye } from './hardware-clearance.js'

const half = Math.PI / 2
const smooth = (a, b, n) => {
  const t = clamp((n - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const objectView = (id) => id === 'bag' || id === 'inspect'
const stations = {
  panel: [3.433, 1.35, -3.413, 0, 0, 52],
  radio: [4.216, 1.285, -1.629, -half, -0.002, 46],
  photo: [-1.77, 1.787, -8.069, half, -0.686, 57],
  peek: [0.068, 1.424, -12.39, 0, -0.036, 54],
}
export const fixtures = new Set(Object.keys(stations))

function pose(x, y, z, yaw, pitch, fov) {
  const p = new CameraPose()
  p.position.set(x, y, z)
  p.quaternion.setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'))
  p.fov = fov
  return p
}

const ocular = pose(2.74, 1.565, -9.291, -half, 0, 48)
const bay = pose(5.779, 1.549, 1.687, half, -0.046, 59)
const roll = new Vector3(0, 0, 1)

// The controller and the sequence always compute their own full pose first.
// Only this final layer owns the hand-off. Menus suspend it in place.
export class LabView {
  constructor(game) {
    this.g = game
    this.cam = game.o.camera
    this.motion = new CameraTransition(this.cam)
    this.entry = new CameraPose()
    this.delta = new Vector3()
    this.tilt = new Quaternion()
    this.hud = document.createElement('canvas')
    this.clear()
  }
  get reduced() {
    return theme.reducedMotion || this.g.settings.motion < 0.05
  }
  get paused() {
    const t = this.g.top
    return !!t && !fixtures.has(t) && !objectView(t)
  }
  get active() {
    return (
      !!this.cut ||
      (!objectView(this.g.top) && (this.motion.active || this.sequenceBlend || this.zoomTime > 0))
    )
  }
  get kind() {
    if (!this.active) return null
    if (this.cut) return this.cut.kind
    if (this.motion.active) return this.route
    if (this.sequenceBlend) return 'sequence:' + this.g.sequence.id
    if (this.zoomTime > 0) return 'zoom'
    return null
  }
  get progress() {
    if (!this.active) return 1
    if (this.cut) return this.cut.t
    if (this.motion.active) return this.motion.progress
    if (this.sequenceBlend) return this.g.sequence.weight
    if (this.zoomTime > 0) return 1 - this.zoomTime / 0.22
    return 1
  }
  get holding() {
    return this.cut?.t < 0.5 && !this.paused
  }
  get actionLocked() {
    return this.holding || (this.motion.active && this.route !== 'lens')
  }
  get leavingLocker() {
    return this.motion.active && this.route === 'locker:out'
  }
  get lockFeet() {
    return (this.leavingLocker && this.inside > 0.3) || (this.route === 'return:peek' && this.remote)
  }
  signal() {
    const busy = this.active && !this.paused
    if (busy === this.busy) return
    this.busy = busy
    const canvas = this.g.o.engine.canvas
    if (busy) canvas.setAttribute('aria-busy', 'true')
    else canvas.removeAttribute('aria-busy')
  }
  clear() {
    this.motion.cancel()
    this.eyeOffset = null
    this.cut = this.focus = this.route = null
    this.sequenceBlend = this.remote = this.zoom = false
    this.zoomTime = this.cover = this.depth = this.inside = this.door = this.slats = this.lowered = 0
    this.g.lab.live.locker.rotation.y = 0
    this.signal()
  }
  // Disjoint worlds: keep the last presented framebuffer until the shutter
  // is fully closed. Copy only the 2D HUD, never read back a WebGPU texture.
  shutter(kind, duration = 0.25) {
    if (this.g.ui.suspended) return
    // The D3D12 compositor retains its previous HUD and HDR targets.
    if (!this.g.o?.native?.gpuOverlay) {
      const s = this.g.ui.surface
      this.hud.width = Math.min(s.canvas.width, 1600)
      this.hud.height = Math.round((this.hud.width * s.height) / s.width)
      this.hud.getContext('2d').drawImage(s.canvas, 0, 0, this.hud.width, this.hud.height)
    }
    this.cut = { kind, t: 0, duration: this.reduced ? 0.16 : duration, before: new CameraPose(this.cam) }
    this.cover = 0
    this.signal()
  }
  relocate(kind = 'place') {
    this.clear()
    this.shutter(kind)
  }
  holdPrevious() {
    const c = this.cut
    if (c?.t < 0.5 && (c.kind === 'place' || c.kind === 'loop')) {
      c.before.apply(this.cam)
      this.cam.getWorldDirection(this.g.dir)
    }
  }
  start(route, duration, path) {
    this.route = route
    this.zoomTime = 0
    this.toolStart = this.lowered
    this.lensStart = this.g.o.fx.lens.value
    this.motion.start({ duration, path })
    this.signal()
  }
  lens() {
    if (this.actionLocked || this.focus || this.g.hidden || this.g.sequence.isPlaying) return
    this.start('lens', this.reduced ? 0.18 : 0.31)
  }
  optics() {
    if (this.paused) return
    const g = this.g
    const target = g.cameraMode === 'body' && !this.focus && !g.hidden ? g.settings.lens : 0
    g.o.fx.lens.value = this.motion.active
      ? mix(this.lensStart, target, this.motion.weight)
      : target * (1 - g.sequence.weight)
  }
  aim(zoom) {
    if (this.zoom === zoom) return
    this.zoom = zoom
    if (this.actionLocked || this.g.hidden || this.g.sequence.isPlaying) return
    this.zoomStart = this.cam.fov
    this.zoomTime = 0.22
    this.signal()
  }
  prepare(id) {
    this.target = pose(...stations[id])
    this.resize()
  }
  resize() {
    if (!this.focus) return
    const base = stations[this.focus][5]
    this.target.fov =
      (360 / Math.PI) * Math.atan(Math.tan((base * Math.PI) / 360) * Math.max(1, 1.479 / this.cam.aspect))
  }
  show(id, old) {
    const g = this.g
    if (id && !fixtures.has(id) && !this.motion.active) this.lowered = 1
    if (!this.paused) {
      const returning = this.focus && !g.overlays.has(this.focus)
      if (returning || (fixtures.has(id) && this.focus !== id)) {
        const device = returning ? this.focus : id
        this.focus = returning ? null : id
        if (!returning) this.prepare(id)
        const viaGlass = device === 'peek' && (!returning || this.remote)
        const depth = this.depth
        const cover = this.cover
        const duration = viaGlass ? 0.78 * (returning ? depth : 1) : returning ? 0.41 : 0.52
        this.start(
          (returning ? 'return:' : 'focus:') + device,
          this.reduced ? duration * 0.72 : duration,
          (out, w, a, b, t) => {
            if (viaGlass) this.glass(out, returning ? b : a, returning ? depth * (1 - t) : t)
            else {
              this.cover = cover * (1 - w)
              if (!this.reduced)
                out.position.y -= Math.sin(Math.PI * w) * (device === 'photo' ? 0.016 : 0.032)
            }
          },
        )
      }
      const changeStage = objectView(old) || objectView(id)
      if (changeStage && (objectView(old) || !old || fixtures.has(old)) && this.cut?.kind !== 'place')
        this.shutter(id || 'return:' + old, 0.31)
    }
    this.signal()
  }
  // The ocular is on the east wall. Its other end looks down a different
  // corridor. Move up to the glass and exchange views only at zero aperture.
  glass(out, outside, u) {
    this.depth = u
    const remote = u >= 0.6
    this.cover = remote !== this.remote ? 1 : smooth(0.29, 0.58, u) * (1 - smooth(0.64, 1, u))
    this.remote = remote
    if (remote) {
      out.copy(this.target)
      out.fov -= 10 * (1 - smooth(0.6, 1, u))
    } else out.blend(outside, ocular, smooth(0, 0.6, u))
  }
  locker(entering) {
    const start = this.inside
    if (entering) this.entry.copy(this.cam)
    const cancel = !entering && start < 1
    if (!entering && !cancel) {
      this.g.fp.state.yaw = half
      this.g.fp.state.pitch = -0.073
    }
    const duration = entering ? 1.02 : Math.max(0.14, start * 0.76)
    this.start(entering ? 'locker:in' : 'locker:out', duration, (out, w, a, b, t) => {
      const u = entering ? t : start * (1 - t)
      const outside = entering || cancel ? this.entry : b
      const p = outside.position
      const sidestep = smooth(0, 0.43, u)
      const through = smooth(0.23, 0.83, u)
      out.blend(outside, bay, this.reduced ? smooth(0, 1, u) : smooth(0.18, 0.9, u))
      // Clear the swing radius first, align with the narrow opening, then
      // cross the sill. Backing out retraces this same collision-free path.
      out.position.x = mix(mix(p.x, 4.76, sidestep), bay.position.x, through)
      out.position.z = mix(p.z, bay.position.z, sidestep)
      if (!this.reduced) {
        const duck = Math.sin(Math.PI * smooth(0.05, 0.96, u)) ** 2 * this.g.settings.motion
        out.position.y -= 0.142 * duck
        out.quaternion.multiply(this.tilt.setFromAxisAngle(roll, -0.061 * duck))
      }
      if (cancel) {
        out.position.addScaledVector(this.delta.subVectors(b.position, this.entry.position), w)
        out.quaternion.slerp(b.quaternion, w * (1 - smooth(0, 0.3, u)))
        out.fov += (b.fov - this.entry.fov) * w
      }
      this.setDoor(u)
    })
  }
  setDoor(u) {
    this.inside = u
    const opens = this.entry.position.x > 4.82 ? 0.24 : 0.055
    this.slats = smooth(0.76, 1, u)
    this.door = smooth(opens, 0.49, u) * (1 - this.slats)
    this.g.lab.live.locker.rotation.y = this.door * 1.81
  }
  // Called after the live player pose or by the real-time device clock.
  present(dt) {
    const g = this.g
    const cam = this.cam
    const c = this.cut
    if (c) {
      // Comparison playback may run several 120 Hz steps per display
      // frame. Hold at full closure for the rest of that display frame.
      if (c.closedAt !== g.now) {
        const next = c.t + dt / c.duration
        c.t = c.t < 0.5 ? Math.min(0.5, next) : Math.min(1, next)
        if (c.t === 0.5) c.closedAt = g.now
      }
      this.cover = smooth(0, 0.5, c.t) * (1 - smooth(0.5, 1, c.t))
      if (objectView(g.top)) {
        const stage = g.ui.stage
        stage.cam.zoom = 1 - (this.reduced ? 0 : 0.19) * (1 - smooth(0.5, 1, c.t))
        stage.cam.updateProjectionMatrix()
        stage.dirty = true
      }
      if (c.t === 1) {
        this.cut = null
        g.ui.refresh()
      }
    }
    const objects = objectView(g.top)
    if (!objects) {
      if (this.motion.active) {
        const cover = this.cover
        const dest = this.focus ? this.target : g.hidden ? bay : cam
        if (!this.motion.update(dt, dest)) {
          if (this.route.startsWith('locker:')) this.setDoor(g.hidden ? 1 : 0)
          this.remote = this.focus === 'peek'
          this.depth = this.remote ? 1 : 0
          if (!this.cut) this.cover = 0
        }
        if (c) this.cover = Math.max(cover, this.cover)
      } else if (this.focus) this.target.apply(cam)
      else if (g.hidden) bay.apply(cam)
      if (this.zoomTime > 0) {
        this.zoomTime = Math.max(0, this.zoomTime - dt)
        cam.fov = mix(this.zoomStart, cam.fov, smooth(0, 0.22, 0.22 - this.zoomTime))
        cam.updateProjectionMatrix()
      }
      if (!g.top && !g.hidden && !g.sequence.isPlaying) {
        const key = g.s.progress.unlocked || g.bag.has('key')
        this.eyeOffset = clearEye(cam.position, g.lab.live, key, g.fp.state.z, this.eyeOffset, dt)
      } else this.eyeOffset = null
      this.holdPrevious()
      cam.getWorldDirection(g.dir)
    }
    const seq = g.sequence
    this.sequenceBlend = seq.isPlaying && seq.weight < 1
    if (this.motion.active && this.route !== 'lens' && !objects) {
      const entering = !!(this.focus || g.hidden)
      const weight = entering
        ? smooth(g.hidden ? 0.16 : 0, 0.66, this.motion.progress)
        : smooth(0.42, 1, this.motion.progress)
      this.lowered = mix(this.toolStart, entering ? 1 : 0, weight)
    } else if (g.hidden || g.top) this.lowered = 1
    else if (seq.isPlaying) this.lowered = seq.weight
    else if (this.actionLocked) this.lowered = 1 - smooth(0.54, 1, this.progress)
    else this.lowered = Math.max(0, this.lowered - dt * 5.5)
    this.signal()
  }
  paint(surface) {
    if (this.paused || this.g.o?.native?.gpuOverlay) return
    const { ctx, width: w, height: h } = surface
    if (this.holding) {
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(this.hud, 0, 0, w, h)
    }
    if (!(this.cover > 0)) return
    ctx.save()
    ctx.fillStyle = '#050a0d'
    if (this.reduced) {
      ctx.globalAlpha = this.cover
      ctx.fillRect(0, 0, w, h)
    } else if (!this.cut) {
      ctx.beginPath()
      ctx.rect(0, 0, w, h)
      ctx.arc(w / 2, h / 2, Math.hypot(w, h) * 0.5 * (1 - this.cover), 0, Math.PI * 2)
      ctx.fill('evenodd')
    } else {
      const d = Math.ceil((this.cover * h) / 2)
      ctx.fillRect(0, 0, w, d)
      ctx.fillRect(0, h - d, w, d)
    }
    ctx.restore()
  }
}
