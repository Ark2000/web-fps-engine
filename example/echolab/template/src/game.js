import {
  FirstPersonController,
  CameraRig,
  SequencePlayer,
  BodyCamera,
  OverlayManager,
  InteractionSystem,
  LinearTravel,
  GripMemory,
  RailStroke,
  SeamlessLoopSystem,
  clamp,
  damp,
  MASK_SIGHT,
} from 'web-fps-engine'
import { HeavyDoor } from './heavy-door.js'
import { HZ, BODY, REEL, SAVE, PLAYER, CAMERA } from './profile.js'
import { Lab } from './lab.js'
import { Controls } from './controls.js'
import { PRESET, ClassicCamera, configure, pipeShock } from './camera.js'
import { LabView, fixtures } from './view.js'
import { CameraComparison } from './comparison.js'
import { DoorGrip, SLIDE, DRAWER, doorLimit, doorFace, doorCenter, drawerLimit, drawerFront } from './door.js'
import { isRail, pickRail, projectedRail } from './grip.js'
import { DeviceMotion } from './device-motion.js'
import { Body } from './body.js'
import { Threat } from './threat.js'
import { Sound } from './sound.js'
import { V } from './art.js'
import { Captions, tracks } from './tracks.js'
import { HoldProgress } from './puzzles.js'
import {
  PuzzleBoard,
  CaseGrid,
  freshBag,
  freshState,
  snapshot,
  stores,
  cleanSettings,
  encodeSave,
  decodeSave,
  tickBody,
  tickKit,
  lightAction,
  LIGHTS,
  NOTES,
  ITEMS,
  PIN,
  validSave,
} from './state.js'
import { station, rehearsal, nextStation } from './guide.js'
import { Interface } from './interface.js'

import { resolveQuality } from './quality.js'

const sensoryModes = ['torch', 'lantern', 'lighter', 'scope']
const safePose = { x: 0.3, z: 5.44, yaw: 0, pitch: -0.06, crouch: false }
const freshMotion = () => ({
  forward: 0,
  right: 0,
  lookDx: 0,
  lookDy: 0,
  sprint: false,
  crouch: false,
  zoom: false,
})
export class Game {
  constructor(o) {
    this.o = o
    this.store = stores(__QA__ ? 'echo.lab.test' : SAVE.prefix, undefined, (snap) => this.canRestore(snap))
    const savedSettings = this.store.settings.load()
    this.settings = cleanSettings(savedSettings)
    // Migrate the earlier auto / low / medium / high menu once.
    if (!savedSettings?.graphics) {
      const old = savedSettings?.quality
      this.settings.quality = old === 'high' ? 'ultra' : old === 'low' ? 'low' : o.mobile ? 'medium' : 'high'
      if (old === 'medium') this.settings.graphics.scale = o.mobile ? 0.85 : 0.932
    }
    this.profile = resolveQuality(this.settings, o)
    if (o.mobile && savedSettings?.showPerformance == null) this.settings.showPerformance = true
    const checked = this.store.checks.load()
    this.checked = new Set(Array.isArray(checked) ? checked.filter(station) : [])
    this.sound = new Sound()
    this.lab = new Lab(o.scene, o.camera, o.quality)
    this.fp = new FirstPersonController(this.lab.world, { ...PLAYER })
    this.rig = new CameraRig(o.camera, {
      ...CAMERA,
      onFootstep: (side, speed) => {
        if (this.sequence?.isPlaying || this.hidden || this.top) return
        this.sound.footstep(side, this)
        this.body?.hit(speed * 0.105)
      },
    })
    this.originalTune = { ...this.fp.tune }
    this.bodyCamera = new BodyCamera(this.fp, this.rig)
    this.classicCamera = new ClassicCamera(this.fp, this.rig)
    this.body = new Body(o.camera)
    this.lab.floor.reflection.exclude(this.body.root)
    this.threat = new Threat(this.lab)
    this.coarse = matchMedia('(pointer:coarse)')
    this.input = new Controls(o.engine.canvas)
    this.overlays = new OverlayManager({ onChange: (id) => this.changed(id) })
    this.sequence = new SequencePlayer(o.camera, {
      rig: this.rig,
      onSfx: (name, at, gain) => this.sound.play(name, gain, at),
      onEvent: (e) => {
        if (e.type === 'caption') this.captions.cue(e.text, e.duration, e.channel)
      },
    })
    this.sequence.onComplete = (id) => {
      if (id === 'ending') {
        this.checkpoint()
        this.open('ending')
      }
      if (id === 'film') this.check('film')
      this.input.releaseAll()
    }
    this.dir = V(0, 0, -1)
    this.pickDir = V()
    this.move = { x: 0, y: 0 }
    this.look = { dx: 0, dy: 0 }
    this.now = 0
    this.desiredLock = false
    this.locked = false
    this.ui = new Interface(this)
    this.view = new LabView(this)
    this.applySettings()
    this.bind()
    this.reset(freshState(), freshBag())
    this.started = false
    this.open('title')
    o.engine.add({
      resize: (w, h) => {
        o.pipeline.resize(w, h)
        this.setGeometry(w, h)
        this.ui.resize()
      },
      update: (dt, t) => this.frame(dt, t),
      render: (dt, t) => this.render(dt, t),
    })
  }
  get top() {
    return this.overlays.top
  }
  get touch() {
    return this.input.touchMode || this.coarse.matches
  }
  get frozen() {
    return !!this.top || this.sequence.isPlaying
  }
  get enabled() {
    return this.started && !this.top && !this.sequence.isPlaying && !this.view.actionLocked
  }
  get goal() {
    return this.board.objective()
  }
  get holdCrouch() {
    return this.settings.crouchKey === 'auto'
      ? this.cameraMode === 'body'
      : this.settings.crouchKey === 'hold'
  }
  get cameraMode() {
    return this.compare?.mode ?? this.settings.camera
  }
  setGeometry(w = innerWidth, h = innerHeight) {
    const mode = this.settings.camera
    this.input.geometry(mode, w, h)
    configure(this.fp, this.originalTune, this.rig, mode, this.settings, w, h)
    if (this.activeCamera !== mode) {
      if (this.activeCamera && !this.compare) this.view.lens()
      const p = this.fp.state
      const { vx, vz } = p
      if (mode === 'body') this.bodyCamera.reset()
      else this.classicCamera.reset()
      p.vx = vx
      p.vz = vz
      this.activeCamera = mode
    }
    this.compare?.resize(this.settings, w, h)
  }
  swapCamera() {
    if (this.compare) {
      this.view.lens()
      return this.compare.swap()
    }
    if (this.drag || this.hidden || this.sequence.isPlaying) return
    this.settings.camera = this.settings.camera === 'body' ? 'classic' : 'body'
    this.setGeometry()
    this.store.settings.save(this.settings)
    this.say(PRESET[this.cameraMode] + '　·　V 切换镜头', 1.72)
  }
  applySettings() {
    const s = this.settings
    this.input.applyKeys(s.bindings)
    this.input.gain = s.sensitivity
    this.input.invertY = s.invert
    const previous = this.profile
    this.profile = resolveQuality(s, this.o)
    this.o.settings({ ...s, ...this.profile })
    this.sound.settings(s)
    this.setGeometry()
    if (this.profile.direct) this.o.prepareFast?.()
    if (previous && previous.hudDpr !== this.profile.hudDpr) this.ui.resize()
    const mirror = this.profile.mirror
    this.lab.floor.reflection.enabled = mirror
    this.lab.floor.strength.value = mirror ? 0.58 : 0
    this.store.settings.save(s)
  }
  reset(s, bag) {
    this.compare = null
    this.sequence.stop()
    this.sound.silence()
    this.s = s
    this.bag = bag
    this.board = new PuzzleBoard(s, bag)
    this.device = new DeviceMotion()
    this.interact = new InteractionSystem({
      world: this.lab.world,
      inventory: bag.inv,
      cooldown: 0.18,
      losMask: MASK_SIGHT,
      onUse: (t) => this.use(t.id),
    })
    for (const spec of this.lab.targets) this.interact.add({ ...spec })
    this.lab.sync(s, bag, this.interact)
    this.seam = new SeamlessLoopSystem()
    this.seam.add({
      id: 'hall',
      min: [-1.38, -0.2, -14.97],
      max: [1.38, 1, -14.417],
      direction: [0, 0, -1],
      offset: [0, 0, 2.52],
      cooldown: 0.37,
      onLoop: () => {
        s.progress.hall++
        this.sound.play('knock', 0.42)
        this.kick(0.32)
        this.flash = 0.34
        this.caption(s.progress.hall === 2 ? '[ 09 号门后，卷盘还在转 ]' : '[ 刚才那块牌子写的是 07 ]', 2.74)
        if (s.progress.hall >= 2) this.check('loop')
      },
    })
    this.heldLights = new Set()
    this.code = s.progress.power ? PIN.split('').map(Number) : [0, 0, 0]
    this.codeCursor = 0
    this.notesDown = [0, 0, 0, 0]
    this.playback = null
    this.captions = new Captions()
    this.wobble = 0
    this.flash = 0
    this.hidden = false
    this.hold = false
    this.breathSuccess = false
    this.heldFor = 0
    this.gasp = 0
    this.bath = new HoldProgress(2.62, 3.34)
    this.develop = s.progress.photo ? 1 : 0
    this.developHeld = false
    this.slidingDoor = new HeavyDoor(s.progress.door)
    this.drawer = new LinearTravel(
      { metres: DRAWER.travel, pixels: 179, follow: 29, assist: 6.89, loudSpeed: 1.17 },
      s.progress.drawer,
    )
    this.drag = null
    this.regrip = null
    this.releasedGrip = false
    this.monitor = false
    this.card = null
    this.alertText = ''
    this.alertTime = 0
    this.ui.notice('')
    this.shiverAt = 0
    this.bpm = 68
    this.ran = false
    this.didCrouch = false
    this.didImpact = false
    this.nextImpact = 0
    this.autoSaveAt = SAVE.interval
    this.threat.reset()
    this.lab.live.wheel.rotation.z = s.progress.unlocked ? -1.172 : 0
    this.place(s.pose)
    if (s.progress.reel && !s.progress.finished && s.pose.z < REEL.escapeThreshold) {
      if (this.demo === 'hide') this.threat.spawn(2.642, 1.48, 0.78)
      else this.threat.spawn(0.38, Math.max(-15.45, Math.min(3.39, s.pose.z - 4.39)), 3.9)
    }
  }
  place(pose) {
    this.view.relocate()
    this.regrip = null
    const p = this.fp.state
    this.fp.restore([pose.x, 0, pose.z, pose.yaw, pose.pitch])
    this.crouched = !!pose.crouch
    p.crouch = this.crouched
    p.sprint = false
    p.fov = this.fp.tune.fov
    this.classicCamera.reset()
    this.bodyCamera.reset()
    this.lab.motes.reset()
    this.lab.sparks.reset()
    this.lab.flash.resetAim()
    this.body.reset()
    if (this.cameraMode === 'body') this.bodyCamera.pose(0, this.s.elapsed)
    else {
      this.rig.state.eyeHeight = p.eyeHeight
      this.rig.update(0.016, p, this.s.elapsed)
    }
    this.o.camera.getWorldDirection(this.dir)
    this.input.releaseAll()
    this.interact.update(0.01, this.o.camera.position, this.dir, false)
    this.view.holdPrevious()
    this.body.root.visible = false
  }
  capture() {
    const p = this.fp.state
    this.s.pose = { x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch, crouch: p.crouch }
    return snapshot(this.s, this.bag)
  }
  canRestore(snap) {
    return validSave(snap) && this.lab.canOccupy(snap.state)
  }
  restore(snapshot) {
    if (!this.canRestore(snapshot)) return false
    const bag = new CaseGrid()
    bag.restore(snapshot.bag)
    this.reset(structuredClone(snapshot.state), bag)
    return true
  }
  checkpoint(manual = false) {
    if (
      !this.started ||
      this.top === 'caught' ||
      this.compare ||
      this.hidden ||
      (this.sequence.isPlaying && !this.s.progress.finished)
    )
      return false
    const data = this.capture()
    if (!this.canRestore(data)) {
      if (manual) this.say('当前位置无法存档，请退开半步。上一份记录已保留。')
      return false
    }
    if (this.demo) {
      if (manual) {
        this.rehearsalSave = data
        this.check('save')
        this.say('演示存档已记录 · 可在暂停菜单复原')
      }
      return manual
    }
    const slot = manual ? this.store.manual : this.store.save
    const ok = slot.save(data)
    if (manual) {
      this.check('save')
      this.say(slot.persistent && ok ? '手动存档已写入' : '当前进度保留在本次会话')
    }
    this.autoSaveAt = SAVE.interval
    return ok
  }
  readSlot(manual = false) {
    return this.demo ? this.rehearsalSave : (manual ? this.store.manual : this.store.save).load()
  }
  load(manual = false) {
    const snap = this.readSlot(manual)
    if (!snap || !this.restore(snap)) {
      this.say('这个位置还没有记录')
      return
    }
    this.started = true
    this.sound.unlock(this.settings)
    this.closeAll()
    this.lock()
    this.say(manual ? '已读取手动存档' : '已恢复检查点')
  }
  exportFile() {
    if (this.demo || this.sequence.isPlaying || this.hidden) return
    try {
      const data = this.capture()
      if (!this.lab.canOccupy(data.state)) return this.say('请离开障碍物再导出进度')
      if (this.o.native) {
        if (this.o.native.exportSave(encodeSave(data))) this.say('已导出当前主线进度')
        return
      }
      const blob = new Blob([encodeSave(data)], { type: 'application/json' })
      const a = document.createElement('a')
      a.download = 'EchoLab-07-' + new Date().toISOString().slice(0, 19).replaceAll(':', '-') + '.json'
      a.href = URL.createObjectURL(blob)
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 15000)
      this.say('已导出当前主线进度')
    } catch {
      this.say('导出失败，请回到现场再试')
    }
  }
  async importFile(file) {
    if (!file || this.demo) return
    const owner = this.top
    try {
      if (file.size > 128 * 1024) throw Error()
      const data = decodeSave(await file.text())
      if (this.top !== owner || this.demo) return
      if (!this.lab.canOccupy(data.state)) return this.say('存档落点与场景障碍物重叠，原有进度已保留', 4)
      this.imported = data
      this.open('import')
    } catch {
      this.say('无法读取这份进度文件，请使用本模板导出的 JSON', 4)
    }
  }
  acceptImport() {
    if (this.top !== 'import' || this.demo || !this.imported) return
    const ok = this.restore(this.imported)
    this.imported = null
    if (!ok) {
      this.back()
      this.say('读取失败，原有进度已保留')
      return
    }
    this.started = true
    this.sound.unlock(this.settings)
    this.closeAll()
    this.checkpoint()
    this.say('进度文件已载入')
  }
  start(skip = false) {
    this.sound.unlock(this.settings)
    this.demo = null
    this.backup = null
    this.started = true
    const initial = freshState()
    if (this.o.camera.aspect < 0.76) initial.pose.yaw = 0.389
    this.reset(initial, freshBag())
    this.closeAll()
    this.lock()
    this.checkpoint()
    if (!skip) this.play('intro')
    else this.say('记录台上有一盘黄色磁带。按 G 可查阅实验手册。', 5)
  }
  rehearse(id) {
    if (!station(id)) return
    this.sound.unlock(this.settings)
    if (!this.demo) this.backup = this.started ? this.capture() : null
    this.demo = id
    this.demoVerified = false
    this.rehearsalSave = null
    this.started = true
    const { state, bag } = rehearsal(id)
    this.reset(state, bag)
    this.closeAll()
    this.lock()
    this.ui.hintFor = 9.7
    if (id === 'case') {
      this.ui.selected = 'core'
      this.open('bag')
    }
  }
  beginComparison() {
    this.rehearse('walk')
    this.compare = new CameraComparison(this.lab.world, this.s.pose, this.settings, innerWidth, innerHeight, {
      reset: () => {
        if (this.compare) this.view.relocate()
        this.lab.motes.reset()
        this.lab.sparks.reset()
        this.lab.flash.resetAim()
        this.body.reset()
        this.captions.clear()
      },
      step: this.rig.onFootstep,
      impact: () => this.impactSound(),
      pose: (h, c) => {
        c.present(this.o.camera, this.fp, this.rig)
        this.view.present(h)
        this.s.elapsed = c.elapsed
        this.crouched = c.player.state.crouch
        const m = c.motion
        const look = c.body.look
        this.body.tick(
          h,
          c.elapsed,
          this,
          c.mode === 'body' ? { ...m, lookDx: look.dx / (60 * h), lookDy: look.dy / (60 * h) } : m,
        )
      },
    })
    this.compare.present(this.o.camera, this.fp, this.rig)
    this.view.holdPrevious()
    this.o.camera.getWorldDirection(this.dir)
  }
  endComparison() {
    this.rehearse('walk')
    this.say(this.touch ? '已回到自由操作 · 试试另一台镜头' : '自由操作　·　V 换镜头　T 重播', 2.9)
  }
  returnStory() {
    const before = this.backup
    if (!before) {
      this.title()
      return
    }
    const intact = this.canRestore(before)
    const target = intact ? before : this.store.save.load() || this.store.manual.load()
    if (!target) {
      this.title()
      this.say('主线落点受阻，请导入一份有效的进度文件。')
      return
    }
    this.demo = null
    this.rehearsalSave = null
    this.backup = null
    this.restore(target)
    this.started = true
    this.closeAll()
    this.lock()
    this.say((intact ? '已回到主线 · ' : '原位置受阻，已恢复最近的存档 · ') + this.goal, 4.5)
  }
  title() {
    if (this.started && !this.demo) this.checkpoint()
    this.demo = null
    this.rehearsalSave = null
    this.backup = null
    this.started = false
    this.reset(freshState(), freshBag())
    this.view.clear()
    this.closeAll(false)
    this.open('title')
  }
  check(id) {
    if (!this.checked.has(id)) {
      this.checked.add(id)
      this.store.checks.save([...this.checked])
    }
    if (this.demo === id && !this.demoVerified) {
      this.demoVerified = true
      this.say('已完成  ·  ' + station(id).title + (this.touch ? ' · 手册可切换项目' : '    N 下一项'), 3.3)
      this.ui.hintFor = 4.8
    }
  }
  get sub() {
    return this.captions.line(this.settings, this.top === 'radio')
  }
  caption(s, seconds) {
    this.captions.cue(s, seconds)
  }
  soundCue(s, seconds) {
    this.captions.cue(s, seconds, 'soundHints')
  }
  say(s, seconds = 2.73) {
    this.alertText = s
    this.alertTime = seconds
    this.ui.notice(s)
  }
  kick(t) {
    if (this.settings.motion > 0.01) this.rig.addTrauma(t)
  }
  pipeImpact() {
    if (this.demo !== 'walk' || this.s.elapsed < this.nextImpact) return
    this.nextImpact = this.s.elapsed + 0.84
    this.didImpact = true
    pipeShock(this.rig)
    this.impactSound()
  }
  impactSound() {
    this.sound.play('knock', 0.83, V(0.09, 3.24, this.fp.state.z - 0.45), 0.705)
    this.sound.play('scrape', 0.214, V(-1.22, 3.04, this.fp.state.z - 0.36), 1.56, 0.037)
    this.body.hit(0.95)
    this.soundCue('[ 顶管传来一记重击 ]', 1.26)
  }
  play(id) {
    this.captions.clear()
    this.input.releaseAll()
    this.bodyCamera.stop()
    this.sequence.play(tracks[id])
    this.view.sequenceBlend = true
    this.view.signal()
  }
  changed(id) {
    this.regrip = null
    this.device?.releasePull()
    if (!id) this.device?.cancel()
    if (id && id !== this.ui.previous && this.alertTime > 0) {
      this.alertTime = 0
      this.alertText = ''
      this.ui.notice('')
    }
    this.input.enabled = !id
    if (id) {
      if (!this.compare) this.bodyCamera.stop()
      this.desiredLock = false
      this.input.unlock()
      if (this.drag) this.endDrag(true)
      this.developHeld = false
      this.input.releaseAll()
      if (!fixtures.has(id)) this.body.root.visible = false
    }
    this.sound.pause(
      !!id &&
        [
          'pause',
          'settings',
          'guide',
          'title',
          'overwrite',
          'caught',
          'ending',
          'bag',
          'inspect',
          'memo',
          'archive',
          'import',
          'confirm',
          'saves',
          'controls',
        ].includes(id),
    )
    if (id === 'radio') this.sound.tune(true, this.s)
    else if (!this.overlays.has('radio')) {
      this.sound.tune(false, this.s)
      this.playback = null
    }
    this.ui.draw()
  }
  open(id) {
    this.overlays.push(id)
  }
  closeAll(relock = true) {
    this.overlays.clear()
    if (relock) this.lock()
  }
  back() {
    const top = this.top
    if (top === 'title') return
    if (top === 'caught') {
      this.retry()
      return
    }
    if (top === 'import') this.imported = null
    if (top === 'settings') this.check('prefs')
    if (top === 'memo' && !this.s.progress.memo) {
      this.s.progress.memo = true
      this.check('lore')
      this.closeAll()
      this.play('memory')
      return
    }
    if (top === 'inspect' && this.ui.inspectID === 'tape' && this.ui.seenBack) this.check('inspect')
    if (top === 'photo') {
      this.developHeld = false
      this.bath.value = 0
      this.develop = this.s.progress.photo ? 1 : 0
    }
    if (top === 'radio') {
      this.board.resetSequence()
      this.captions.soundHints = null
    }
    this.overlays.pop()
    if (!this.top) {
      this.lock()
      if (!this.threat.active) this.checkpoint()
    }
  }
  lock() {
    if (!this.started || this.top || this.touch || !this.settings.pointer || this.input.locked) return
    this.desiredLock = true
    void this.input.lock().catch(() => {})
  }
  bind() {
    const input = this.input,
      canvas = this.o.engine.canvas
    input.bindGrips({
      start: (source, event, centered) => this.beginDrag(source, event, centered),
      move: (x, y) => this.drag?.stroke.move(x, y),
      end: (cancel, stamp) => this.endDrag(cancel, stamp),
    })
    input.onLock((isLocked) => {
      const prev = this.locked
      this.locked = isLocked
      if (isLocked && this.top) {
        this.desiredLock = false
        this.input.unlock()
        return
      }
      if (prev && !isLocked && this.desiredLock && !this.top && this.started) this.open('pause')
    })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    canvas.addEventListener('click', () => {
      if (!this.top && !input.locked) this.lock()
    })
    document.addEventListener('keydown', (e) => {
      if (e.isComposing) return
      if (e.repeat && !(this.top === 'radio' && e.code.startsWith('Arrow'))) return
      const k = e.code,
        top = this.top
      if (top) {
        // Keep the event that dismisses a menu out of the window gameplay bindings.
        e.stopPropagation()
        if (['Escape', 'Space'].includes(k) || (k === 'Tab' && ['bag', 'inspect'].includes(top)))
          e.preventDefault()
        this.ui.key(e)
      } else if (k === 'Escape' && this.started) {
        e.preventDefault()
        this.open('pause')
      }
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.started) {
        this.checkpoint()
        if (!this.top || ['panel', 'radio', 'photo', 'peek'].includes(this.top)) this.open('pause')
      }
    })
    window.addEventListener('pagehide', () => this.checkpoint())
    window.addEventListener('blur', () => {
      this.device.releasePull()
      this.developHeld = false
      if (!this.top && this.started && !document.hidden) this.open('pause')
    })
  }
  equip(id) {
    const kit = this.s.kit
    const msg = lightAction(kit, id)
    if (msg) {
      this.say(msg)
      this.sound.play('ui_locked')
      return
    }
    if (kit.mode !== 'none') {
      this.heldLights.add(id)
      if (this.heldLights.size === 4) this.check('light')
    }
    this.sound.play(kit.mode === 'lighter' ? 'ui_switch' : 'ui_flashlight', 0.34)
    this.say(kit.mode === 'none' ? '光源已熄灭' : LIGHTS[id], 1.36)
  }
  resupply() {
    const kit = this.s.kit
    Object.assign(kit, { battery: 1, fuel: 1, matches: 4, scope: 1 })
    for (const k of ['cell', 'oil']) if (!this.bag.has(k) && !this.bag.add(k)) this.bag.pack(k)
    this.say('已补满电量、煤油和火柴')
    this.sound.play('ui_pickup')
  }
  pick(id, autosave = true) {
    if (this.bag.has(id)) return true
    if (!this.bag.add(id) && !this.bag.pack(id)) {
      this.say('装备箱已满 · 请先整理')
      return false
    }
    this.say('已收取 · ' + ITEMS[id][0])
    this.sound.play('ui_pickup', 0.45)
    if (id === 'cap') this.check('drawer')
    this.lab.sync(this.s, this.bag, this.interact)
    if (autosave) this.checkpoint()
    return true
  }
  useItem(id) {
    if (['core', 'cap'].includes(id)) {
      if (!this.board.combine()) {
        this.say('拼合需要陶瓷熔芯和铜帽')
        return
      }
      this.sound.play('ui_interact', 0.58)
      this.ui.selected = 'fuse'
      this.check('case')
      this.say('保险管已拼合')
    } else if (['cell', 'oil'].includes(id)) {
      if (!this.bag.remove(id)) return
      const kit = this.s.kit
      if (id === 'cell') {
        kit.battery = 1
        kit.scope = 1
      } else {
        kit.fuel = 1
        kit.matches += 4
      }
      this.sound.play('ui_pickup')
      this.say(id === 'cell' ? '手电筒和夜视仪已充满' : '煤油已加满 · 火柴 +4')
      this.ui.selected = 'torch'
    } else if (sensoryModes.includes(id)) {
      this.equip(id)
      this.closeAll()
    } else {
      this.ui.inspect(id)
      return
    }
    this.ui.draw()
    this.checkpoint()
  }
  use(id) {
    if (!this.enabled || this.drag) return
    const t = this.interact.get(id)?.use
    if (!t) return
    const p = this.s.progress
    if (id === 'guide') {
      this.open('guide')
      return
    }
    this.body.reach(
      (id === 'door' || id === 'passage') && !p.unlocked && this.bag.has('key') ? 'unlock' : id,
      t,
      id === 'door' || id === 'passage' ? 0.975 : 0.744,
    )
    // Apply the action on its input edge. The tool follows the moving
    // contact point independently and never delays the next operation.
    this.contact(id)
  }
  contact(id) {
    const p = this.s.progress
    this.sound.play('ui_interact', 0.217)
    switch (id) {
      case 'drawer':
        this.drawer.toggle()
        break
      case 'cap':
      case 'core':
        this.pick(id)
        break
      case 'tape':
        if (this.pick('tape')) this.ui.inspect('tape')
        break
      case 'memo':
        if (!this.s.notes.includes('memo')) this.s.notes.push('memo')
        this.open('memo')
        break
      case 'panel':
        this.codeCursor = 0
        this.open('panel')
        break
      case 'radio':
        this.board.resetSequence()
        this.open('radio')
        this.sound.tune(true, this.s)
        break
      case 'lights':
        this.s.blackout = !this.s.blackout
        this.sound.play('ui_switch', 0.692)
        if (this.s.blackout) this.caption('照明回路已断。', 1.754)
        break
      case 'door':
      case 'passage':
        if (!p.unlocked) {
          if (!this.board.turnKey()) {
            this.wobble = 1
            this.kick(0.252)
            this.sound.play('ui_locked', 0.51)
            this.soundCue(
              p.power ? '[ 锁芯空转，调音台里有金属碰撞声 ]' : '[ 锁芯回弹，配电箱上的红灯亮着 ]',
              3.052,
            )
          } else {
            this.sound.play('ui_switch', 0.573)
            this.kick(0.154)
            if (!this.drag) this.soundCue('[ 锁舌收进门里 ]', 1.53)
            this.checkpoint()
          }
        } else {
          this.slidingDoor.toggle()
        }
        break
      case 'monitor':
        this.monitor = !this.monitor
        this.sound.toggleMonitor(this.monitor)
        this.say(this.monitor ? '监听已开 · 走到任一隔墙背后' : '监听已关')
        break
      case 'movie':
        this.play('film')
        break
      case 'photo':
        if (p.photo) this.ui.inspect('photo')
        else this.open('photo')
        break
      case 'peek':
        p.peek = true
        this.open('peek')
        break
      case 'reel':
        if (this.pick('spool', false)) {
          p.reel = true
          this.kick(0.772)
          this.flash = 0.32
          this.sound.play('door_metal_slam', 0.634)
          this.caption('“快回去！南边的值班室还有灯。”', 3.45)
          this.threat.spawn(0.951, -14.48, REEL.graceSeconds)
          this.threat.ai.yaw = Math.atan2(this.fp.state.x - 0.951, this.fp.state.z + 14.48)
          this.checkpoint()
        }
        break
      case 'locker':
        this.bodyCamera.stop()
        this.view.locker(true)
        this.hidden = true
        this.s.kit.mode = 'none'
        this.breathSuccess = false
        this.heldFor = 0
        // Keep a held controller button down so the next poll will not
        // synthesize another press and immediately reverse this move.
        this.sound.play('door_metal_open', 0.24)
        break
      case 'archive':
        this.open('archive')
        break
    }
  }
  // A short grace window lets the pointer find a moving edge after a
  // partial pull. It never steals a different target or reaches around walls.
  railTarget() {
    const current = this.interact.hovered?.id
    if (current) return isRail(current) ? current : null
    return (
      this.regrip?.resolve(this.interact, this.fp.state, this.o.camera.position, this.s.elapsed)?.id ?? null
    )
  }
  get gripHint() {
    if (!this.enabled || this.hidden || this.compare) return null
    const d = this.drag
    const id = d?.id ?? this.railTarget()
    if (!id) return null
    const axis = id === 'drawer' ? this.drawer : this.slidingDoor
    const dir = d?.stroke.direction ?? projectedRail(id, this.o.camera, this.interact.get(id).use)
    return {
      id,
      held: !!d,
      blocked: axis.blocked || (id !== 'drawer' && !this.s.progress.unlocked),
      axisX: dir.axisX,
      axisY: dir.axisY,
      value: axis.value,
      source: d?.stroke.source ?? (this.touch ? 'touch' : 'mouse'),
    }
  }
  beginDrag(source, e, centered) {
    if (!this.enabled || this.compare || this.hidden || this.drag) return false
    const cam = this.o.camera,
      fp = this.fp.state
    const shortSide = Math.min(innerWidth, innerHeight)
    let id = this.railTarget()
    if (!centered) {
      const x = e.clientX,
        y = e.clientY
      const near =
        Math.hypot(x - innerWidth * 0.5, y - innerHeight * 0.5) <=
        shortSide * (source === 'touch' ? 0.075 : 0.13)
      const dir = this.pickDir
        .set((2 * x) / innerWidth - 1, 1 - (2 * y) / innerHeight, 0.5)
        .unproject(cam)
        .sub(cam.position)
        .normalize()
      const actual = pickRail(cam.position, dir, this.s.progress, source === 'touch', (point) =>
        this.lab.world.lineOfSight(cam.position, point, MASK_SIGHT, 0.12),
      )
      id = actual || (near ? id : null)
    }
    if (!id) return false
    const t = this.interact.get(id).use
    const isDoor = id !== 'drawer'
    const axis = isDoor ? this.slidingDoor : this.drawer
    const keyTurn = isDoor && !this.s.progress.unlocked
    const stroke = new RailStroke(axis, projectedRail(id, cam, t), {
      source,
      stamp: e?.timeStamp,
      pixels: source === 'touch' ? clamp(shortSide * 0.33, 90, 182) * (isDoor ? 1 : 0.68) : axis.pixels,
    })
    this.bodyCamera.stop()
    this.regrip = null
    this.drag = {
      id,
      axis,
      isDoor,
      stroke,
      keyTurn,
      handoff: 0,
      grip: isDoor ? new DoorGrip(doorFace(fp.z), axis.value, id === 'door', t) : null,
      contact: V(t.x, t.y, t.z),
    }
    this.body.reach(keyTurn && this.bag.has('key') ? 'unlock' : id, t, 0.81)
    if (keyTurn) this.contact(id)
    else this.sound.play('ui_interact', 0.237)
    return true
  }
  endDrag(cancel = false, stamp) {
    const d = this.drag
    if (!d) return
    d.stroke.finish(cancel || d.keyTurn, stamp, d.handoff > 0)
    if (!cancel && d.stroke.moved && !d.keyTurn) {
      this.regrip = new GripMemory(d.isDoor ? 'passage' : 'drawer', this.fp.state, this.s.elapsed, {
        margin: 0.12,
      })
    }
    this.releasedGrip = true
    this.drag = null
  }
  motionSound(axis, door) {
    const id = door ? 'door' : 'drawer'
    if (!axis.sound && axis.level < 0.011 && !this.sound.tracks.has(id)) return
    const at = door ? (this.doorSource ??= V()) : (this.drawerSource ??= V())
    if (door) at.set(clamp(doorCenter(axis.value) + 0.7, -1.2, 1.42), 1.15, SLIDE.depth)
    else at.set(drawerFront(axis.value), 0.74, DRAWER.z)
    this.sound.travel(id, axis.level, at)
    if (!axis.sound) return
    const { kind, level } = axis.sound
    if (kind === 'blocked') {
      this.sound.play('ui_locked', 0.146, at, 0.78)
      this.body.hit(0.26)
      this.soundCue(door ? '[ 门挡在身侧，退开一步 ]' : '[ 抽屉抵住身体，退后半步 ]', 1.67)
      return
    }
    if (kind === 'stop') {
      this.sound.play(
        door ? 'door_metal_slam' : 'ui_switch',
        0.051 + (door ? 0.298 : 0.168) * level,
        at,
        0.82 + level * 0.26,
      )
      this.kick((door ? 0.326 : 0.149) * level)
      this.body.hit(0.08 + level * 0.4)
    } else {
      if (door && level > 0.56) this.body.hit(level * 0.17)
    }
    // A light pull can escape notice. Fast hardware motion is localized
    // to the source even for an assisted action triggered from a distance.
    if (level > 0.14) this.threat.hear(at, (door ? 10.2 : 5.3) * level)
  }
  mechanics(dt) {
    const p = this.s.progress,
      fp = this.fp.state,
      d = this.drag
    if (d) {
      if (d.keyTurn && p.unlocked) {
        d.handoff += dt
        if (d.handoff >= 0.125) {
          d.keyTurn = false
          this.body.reach(d.id, d.contact, 0.686)
          this.body.hit(0.11)
        }
      }
      d.stroke.advance(dt, !d.keyTurn)
    }
    const minDoor = Math.abs(fp.z - SLIDE.depth) < 0.477 ? doorLimit(fp.x) : 0
    const prev = p.door
    p.door = this.slidingDoor.step(dt, minDoor, 1)
    p.drawer = this.drawer.step(dt, 0, drawerLimit(fp.x, fp.z))
    this.motionSound(this.slidingDoor, true)
    this.motionSound(this.drawer, false)
    if (prev <= 0.55 && p.door > 0.55) {
      this.check('door')
      this.checkpoint()
    }
    if (d?.grip) d.grip.advance(dt, p.door, d.contact)
    else if (d) d.contact.set(drawerFront(p.drawer) + DRAWER.grip, 0.764, DRAWER.z)
    this.lab.sync(this.s, this.bag, this.interact)
    this.wobble = Math.max(0, this.wobble - 2.544 * dt)
  }
  panelInstall() {
    if (this.s.progress.fuse) return
    if (!this.board.install()) {
      this.sound.play('ui_locked')
      this.say('少一支保险管。把陶瓷熔芯与铜帽拼在一起。')
      return
    }
    this.sound.play('ui_switch')
    this.device.insert = 0
    this.say('回路已接入 · 对照磁带 B 面调节中间一行')
    this.lab.sparks.emit(2.99, 1.367, -4.65, 16, 0.095, 1.536, 0.947, 0.499)
    this.ui.draw()
    this.checkpoint()
  }
  setDigit(i, n) {
    if (this.s.progress.power) return
    this.code[i] = ((n % 10) + 10) % 10
    this.codeCursor = (i + 1) % 3
    this.sound.play('ui_keypad', 0.344, null, 1 + 0.029 * i)
    this.ui.panelFeedback()
  }
  panelTest() {
    if (this.device.panel || this.s.progress.power) return
    if (!this.s.progress.fuse) {
      this.panelInstall()
      return
    }
    if (this.board.enter(this.code.join(''))) {
      this.lab.sparks.emit(3.05, 1.391, -4.514, 26, 0.14, 1.72, 0.56, 0.761)
      this.sound.play('spark_arc', 0.423)
      this.sound.play('transformer_hum', 0.131)
      this.check('panel')
      this.flash = 0.24
      this.device.start('panel')
      this.ui.panelFeedback()
      this.sound.play('ui_switch', 0.57, null, 0.79, 0.182)
      this.checkpoint()
    } else {
      this.codeCursor = 0
      this.device.trip = 0
      this.sound.play('ui_locked', 0.411)
      this.sound.play('ui_switch', 0.23, null, 0.84, 0.286)
      this.say('继电器弹回。检查磁带 B 面的刻号。')
    }
  }
  tune(frequency) {
    if (this.device.panel) return
    const old = this.s.frequency
    this.s.frequency = clamp(Math.round(frequency * 10) / 10, 88, 108)
    if (old !== this.s.frequency && this.now >= (this.tuningTick || 0)) {
      this.sound.play('ui_keypad', 0.062, null, this.board.tuned ? 1.12 : 0.832)
      this.tuningTick = this.now + 0.074
    }
    this.sound.tune(true, this.s)
    this.ui.radioFeedback()
  }
  tapePlay() {
    if (this.device.panel) return
    if (!this.board.canPlay) {
      this.sound.play('ui_locked', 0.47)
      this.say(
        !this.s.progress.power
          ? '表针没动。先修好北墙配电箱。'
          : !this.bag.has('tape')
            ? '还缺一盘校准磁带。'
            : '噪声盖住了信号。对照墙上的 ' + HZ.toFixed(1) + ' 调谐。',
      )
      return
    }
    this.board.resetSequence()
    this.playback = { i: 0, next: 0.1 }
    this.sound.play('ui_switch', 0.485)
    this.ui.radioFeedback()
  }
  strike(n, example = false) {
    if (this.device.panel) return
    if (!example && this.playback) return
    this.notesDown[n - 1] = 0.238
    this.sound.play('tone' + n, 0.443)
    if (example) {
      this.soundCue('♪  ' + n, 0.491)
      return
    }
    const repeat = this.s.progress.radio
    const result = this.board.tone(n)
    if (result === 'wrong') {
      this.sound.play('ui_locked', 0.32, null, 1, 0.19)
      this.say('磁带倒回起点 · 再听一次')
    }
    if (result === 'blocked') this.say('先接通电源，装好磁带并调到 ' + HZ.toFixed(1))
    if (result === 'full') this.say('先在装备箱里腾出两个格子')
    if (result === 'solved') {
      if (!repeat) {
        this.sound.play('ui_switch', 0.428, null, 0.781, 0.061)
        this.sound.play('ui_pickup', 0.431, null, 1.079, 0.28)
        this.device.start('radio')
      } else this.say('音序正确 · 钥匙已取出')
      this.check('radio')
      this.checkpoint()
    }
    this.ui.radioFeedback()
  }
  caught() {
    if (this.top === 'caught') return
    this.view.clear()
    this.hidden = false
    this.hold = false
    this.kick(0.9)
    this.sound.play('door_metal_slam', 0.52)
    this.open('caught')
  }
  retry() {
    if (this.demo) {
      this.rehearse(this.demo)
      return
    }
    if (this.readSlot()) {
      this.load()
      return
    }
    this.place(safePose)
    this.threat.reset()
    this.closeAll()
  }
  finish() {
    if (!this.s.progress.reel) return
    this.s.progress.finished = true
    this.threat.reset()
    this.closeAll()
    this.play('ending')
    this.checkpoint()
  }
  movePlayer(dt) {
    const i = this.input,
      p = this.fp.state,
      s = this.s,
      v = s.vitals
    i.move(this.move)
    // Latch once before advancing either the rig or the pursuer. The
    // transition may release the feet midway through the current tick.
    this.feetLocked = this.view.lockFeet
    const blocked = this.hidden || this.sequence.isPlaying || this.feetLocked
    const handling = !!this.drag || this.releasedGrip
    this.releasedGrip = false
    const m = freshMotion()
    if (!blocked) {
      m.forward = this.move.y * (handling ? 0.58 : 1)
      m.right = this.move.x * (handling ? 0.58 : 1)
      m.lookDx = handling ? 0 : this.look.dx
      m.lookDy = handling ? 0 : this.look.dy
      m.sprint = !handling && i.down('sprint') && !v.worn && (this.cameraMode === 'body' || m.forward > -0.25)
      if (i.pressed('duck')) this.crouched = !this.crouched
      if (i.pressed('crouch')) this.crouched = this.holdCrouch ? false : !this.crouched
      m.zoom = i.down('zoom')
    }
    m.crouch =
      this.crouched ||
      (!blocked && (i.down('low') || (this.holdCrouch && (i.down('crouch') || i.pressed('crouch')))))
    if (m.crouch) this.didCrouch = true
    this.view.aim(m.zoom)
    const x = p.x,
      z = p.z
    const body = this.cameraMode === 'body'
    const distance = this.bodyCamera.distance
    if (body)
      this.bodyCamera.advance(dt, m, {
        stress: v.stress,
        holdBreath: this.hold,
        pan: blocked || handling ? undefined : i.pan,
      })
    else this.classicCamera.advance(dt, m)
    const d = this.drag
    if (d && !d.keyTurn) {
      const reach = Math.hypot(d.contact.x - p.x, d.contact.z - p.z)
      if (reach > 2.77 || (d.isDoor && doorFace(p.z) !== d.grip.face)) i.cancelGrip()
      else d.stroke.walk((p.x - x) * (d.isDoor ? -1 : 1))
    }
    const vx = (p.x - x) / dt,
      vz = (p.z - z) / dt
    const realSpeed = body ? (this.bodyCamera.distance - distance) / dt : Math.hypot(vx, vz)
    this.seam.setEnabled('hall', s.progress.hall < 2 && !s.progress.reel)
    if (this.seam.update(dt, p, { x: vx, y: 0, z: vz })) {
      this.view.relocate('loop')
      this.checkpoint()
    }
    if (p.sprint && realSpeed > 2.53) this.ran = true
    if (this.ran && this.didCrouch && (this.demo !== 'walk' || this.didImpact)) this.check('walk')
    // Pose after resolving the room and portal, then use the final camera
    // matrix for both the forward pick ray and the equipped tool.
    if (body) {
      this.bodyCamera.pose(dt, s.elapsed)
      m.lookDx = this.bodyCamera.look.dx / (dt * 60)
      m.lookDy = this.bodyCamera.look.dy / (dt * 60)
    } else this.classicCamera.pose(dt, s.elapsed, m, vx, vz, v.stress, this.hold)
    if (this.sequence.isPlaying) this.sequence.update(dt)
    this.view.present(dt)
    this.body.tick(dt, s.elapsed, this, m)
    return realSpeed
  }
  updateBody(dt, speed) {
    const p = this.fp.state,
      s = this.s,
      v = s.vitals
    const dark = (p.z < -5.676 || s.blackout) && p.z < 4.85 && s.kit.mode === 'none' && !this.hidden
    const safe = p.z > 4.849
    if (tickKit(s.kit, dt)) this.say('光源已耗尽 · 打开装备箱补充')
    this.gasp = Math.max(0, this.gasp - dt)
    this.hold = this.input.down('hold') && !this.gasp && v.breath > 0.003
    if (this.hold && this.hidden) {
      this.heldFor += dt
      if (this.heldFor >= 2) {
        this.breathSuccess = true
        this.check('hide')
      }
    } else this.heldFor = 0
    this.bpm = tickBody(v, dt, {
      sprint: p.sprint && speed > 1.99,
      dark,
      safe,
      danger: this.threat.danger,
      hold: this.hold,
      hiding: this.hidden,
    })
    if (this.hold && v.breath <= 0.006) {
      this.gasp = BODY.gaspSeconds
      this.hold = false
      this.threat.hear(p, 8)
    }
    if (this.bpm >= 110 && dark) this.check('stress')
    if (dark && v.darkness > BODY.hallucinationAt && s.elapsed > this.shiverAt) {
      this.shiverAt = s.elapsed + BODY.hallucinationInterval
      this.threat.glimpse(this)
      this.sound.play('distant_groan', 0.36, V(p.x - 1.24, 1.358, p.z + 1.33))
      this.flash = 0.359
      this.kick(0.315)
      this.soundCue('[ 一阵呼吸从身后贴近 ]', 2)
    }
    if (dark && v.darkness > BODY.investigateAt && !this.threat.active) {
      // Always spawn beyond arm's reach, on the player's side of a closed door.
      const spawn = p.z < -5 ? (p.z < -12 ? -6.74 : -16.67) : p.z < -0.72 ? 3.87 : -4.16
      this.threat.spawn(0.245, spawn, 2.56, 'investigate')
      this.threat.ai.setTarget(p.x, 0, p.z)
      v.darkness = 5.86
      this.soundCue('[ 拖行声正向你移动 ]', 3.342)
    }
    if (!this.sequence.isPlaying) this.threat.update(dt, this)
  }
  updateFocus(dt) {
    const complete = this.device.advance(dt, this.top)
    if (complete) {
      this.closeAll()
      this.say(complete === 'panel' ? '电源指示灯变绿 · 去东侧调音台' : '校准完成 · 铜钥匙已收入装备箱', 3.8)
      return
    }
    const p = this.s.progress
    if (this.playback && this.top === 'radio') {
      const a = this.playback
      a.next -= dt
      if (a.next <= 0) {
        if (a.i >= NOTES.length) {
          this.playback = null
          this.ui.radioFeedback()
        } else {
          this.strike(NOTES[a.i++], true)
          a.next = 0.629
        }
      }
    }
    if (this.top === 'photo' && !p.photo) {
      this.develop = this.bath.update(dt, this.developHeld)
      if (this.develop >= 1) {
        p.photo = true
        if (!this.bag.add('photo') && !this.bag.pack('photo')) {
          p.photo = false
          this.bath.value = 0
          this.say('请先整理装备箱')
          return
        }
        this.sound.play('ui_pickup', 0.392)
        this.check('photo')
        this.checkpoint()
        this.ui.draw()
      }
    }
    this.ui.stage.update(dt)
  }
  frame(dt, elapsed) {
    if (!Number.isFinite(dt) || dt <= 0) return
    this.now = elapsed
    const input = this.input
    const { s, o, settings } = this
    input.update(dt)
    input.look(this.look)
    if (this.alertTime > 0) {
      this.alertTime -= dt
      if (this.alertTime <= 0) this.ui.notice('')
    }
    const exploring = !this.top
    if (exploring || ['radio', 'photo', 'panel', 'peek'].includes(this.top)) {
      this.captions.advance(dt)
      this.flash = Math.max(0, this.flash - dt * 0.754)
      for (let i = 0; i < 4; i++) this.notesDown[i] = Math.max(0, this.notesDown[i] - dt)
    }
    if (exploring) {
      if (input.pressed('pause')) this.open('pause')
      else if (this.sequence.isPlaying && input.pressed('skip')) {
        this.captions.clear()
        this.sequence.skip()
      } else if (this.compare) {
        if (input.pressed('replay') || input.pressed('skip')) {
          this.endComparison()
          input.endFrame()
          return
        }
        if (input.pressed('camera')) this.swapCamera()
        if (input.pressed('guide')) this.open('guide')
      } else if (this.enabled) {
        if (input.pressed('replay') && this.demo === 'walk' && !this.drag) {
          this.beginComparison()
          input.endFrame()
          return
        }
        if (this.demo && this.demoVerified && input.pressed('next')) {
          this.rehearse(nextStation(this.demo).id)
          input.endFrame()
          return
        }
        if (input.pressed('guide')) this.open('guide')
        else if (input.pressed('bag') && !this.hidden) this.open('bag')
        else if (!this.hidden) {
          if (input.pressed('camera')) this.swapCamera()
          if (input.pressed('impact')) this.pipeImpact()
          if (input.pressed('light')) this.equip(s.kit.mode === 'none' ? s.kit.lastMode : s.kit.mode)
          for (const mode of sensoryModes) if (input.pressed(mode)) this.equip(mode)
        }
      }
    }
    if (!this.top && this.compare) {
      if (!this.compare.tick(dt)) {
        this.endComparison()
        input.endFrame()
        return
      }
      this.sound.update(dt, this)
    } else if (!this.top) {
      s.elapsed += dt
      this.mechanics(dt)
      const speed = this.movePlayer(dt)
      if (!this.top && !this.sequence.isPlaying) {
        this.updateBody(dt, speed)
        if (this.hidden) {
          if ((input.pressed('use') || input.pressed('grab')) && this.view.inside > 0) {
            this.hidden = false
            this.view.locker(false)
            this.hold = false
            this.gasp = 0
            this.sound.play('door_metal_open', 0.26)
          }
        } else if (!this.top && !this.drag) {
          // Advance release and cooldown during the camera return, even
          // while interaction is blocked. A fresh press then works on arrival.
          const locked = this.view.actionLocked
          const use =
            !locked &&
            (input.pressed('use') ||
              input.pressed('grab') ||
              (this.interact.progress > 0 && (input.down('use') || input.down('grab'))))
          this.interact.update(dt, o.camera.position, this.dir, !!use)
          this.card = locked ? null : this.lab.readCard(o.camera.position, this.dir)
        } else this.card = null
        this.autoSaveAt -= dt
        if (this.autoSaveAt < 0 && !this.demo && !this.drag && !this.hidden && !this.threat.active)
          this.checkpoint()
      }
      if (!this.top) this.sound.update(dt, this)
    } else {
      if (!this.view.paused) {
        this.view.present(dt)
        if (fixtures.has(this.top) && (this.body.root.visible || this.view.lowered < 1))
          this.body.tick(dt, s.elapsed, this, freshMotion())
      }
      this.updateFocus(dt)
    }
    if (!this.top || fixtures.has(this.top)) {
      this.lab.update(dt, this.s.elapsed, this)
    }
    const memory = this.sequence.id === 'memory' && this.sequence.isPlaying
    o.fx.memory.value = damp(
      o.fx.memory.value,
      memory ? 0.895 : this.top === 'peek' ? 0.7 : this.flash * (settings.reducedFlash ? 0.21 : 1),
      6,
      dt,
    )
    o.fx.night.value = damp(o.fx.night.value, s.kit.mode === 'scope' && !this.top ? 1 : 0, 12, dt)
    this.view.optics()
    o.fx.stress.value = this.top ? 0 : s.vitals.stress
    o.fx.pulse.value =
      this.top || settings.reducedFlash ? 0 : Math.pow(1 - this.sound.phase, 5) * s.vitals.stress
    this.ui.frame(dt)
    input.endFrame()
  }
  render(dt, t) {
    const top = this.top
    if (top === 'title' || this.view.holding) return
    if (top === 'inspect' || top === 'bag') {
      this.ui.stage.render()
      return
    }
    const inRoom = !top || fixtures.has(top)
    if (!inRoom && !this.ui.needRender) return
    this.ui.needRender = false
    const o = this.o
    if (o.fast && this.profile?.direct) {
      o.fast.render()
      return
    }
    o.cameraLight(this.lab.flash)
    this.lab.floor.render(
      o,
      !!this.view.focus ||
        this.view.motion.active ||
        Math.abs(this.slidingDoor.target - this.s.progress.door) > 0.005,
    )
    o.pipeline.render(dt, t)
  }
}
