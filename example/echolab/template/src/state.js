import { qualityLabels, cleanGraphics } from './quality.js'
import { Inventory, SaveStore, clamp, damp } from 'web-fps-engine'
import { PIN, HZ, NOTES, SIGNAL, LIGHT_SECONDS, BODY, SAVE } from './profile.js'
export { PIN, HZ, NOTES }
import { cleanKeys } from './controls.js'
import { PuzzleRules, SequenceLock } from './puzzles.js'

// Coordinates are in metres. A positive yaw turns towards -X. One small
// data set feeds the physical props, inspection viewer and packing grid.
export const ITEMS = {
  torch: ['手电筒', '防潮铝壳，两节一号电池。按 1 开关，耗尽后可使用备用电池。', 3, 1, 'tool', '铝'],
  lantern: ['煤油灯', '按 2 点灯。每次点亮消耗一根火柴，燃烧时持续消耗灯油。', 2, 2, 'tool', '油'],
  lighter: ['打火机', '按 3 点燃。火苗很小，适合在黑暗中辨读近处的标记，可重复使用。', 1, 1, 'tool', '火'],
  scope: ['夜视仪', '按 4 切换增像管。暗处可见度大幅提高，成像伴有噪点，独立供电。', 2, 2, 'tool', '镜'],
  cell: ['备用电池', '为手电筒和夜视仪补满电量。可在值班室领取。', 1, 2, 'consumable', '电'],
  oil: ['煤油瓶', '补满煤油并获得四根火柴。可在值班室领取。', 1, 2, 'consumable', '补'],
  tape: ['校准磁带', 'B 面有三位手刻数字。在配电箱输入这串数字，然后在调音台播放磁带。', 2, 1, 'key', '带'],
  core: ['陶瓷熔芯', '保险管断成两截。找到西侧抽屉里的铜帽，在箱内拼合。', 1, 2, 'misc', '芯'],
  cap: ['铜制端帽', '检修抽屉里的零件。与记录台上的陶瓷熔芯配套。', 1, 1, 'misc', '帽'],
  fuse: ['保险管', '两端接触良好。可以装入北墙的配电箱。', 2, 1, 'key', '管'],
  key: ['隔音门钥匙', '频率校准通过后从调音台弹出。转动锁芯后可推开隔音门。', 2, 1, 'key', '钥'],
  spool: ['原始母盘', '隔音廊尽头留下的原始记录。带回南侧的值班室交给归档机。', 2, 2, 'key', '盘'],
  photo: ['显影照片', '底片里的走廊多出一段。背面标了返回值班室的方向。', 2, 1, 'document', '照'],
}
export const COLS = 8,
  ROWS = 5
export const defs = Object.entries(ITEMS).map(([id, [name, description, , , category]]) => ({
  id,
  name,
  description,
  category,
  stackable: false,
  equippable: category === 'tool',
}))

export function size(id, rot = false) {
  const [, , w, h] = ITEMS[id]
  return rot ? [h, w] : [w, h]
}
export class CaseGrid {
  constructor() {
    this.inv = new Inventory({ items: defs })
    this.slots = {}
  }
  has(id) {
    return this.inv.has(id)
  }
  fits(id, x, y, rot) {
    if (!Object.hasOwn(ITEMS, id) || !Number.isInteger(x) || !Number.isInteger(y)) return false
    const [w, h] = size(id, rot)
    if (x < 0 || y < 0 || x + w > COLS || y + h > ROWS) return false
    return !Object.entries(this.slots).some(([k, p]) => {
      if (k === id) return false
      const [a, b] = size(k, p.rot)
      return x < p.x + a && p.x < x + w && y < p.y + b && p.y < y + h
    })
  }
  move(id, x, y, rot = false) {
    if (!this.has(id) || !this.fits(id, x, y, rot)) return false
    this.slots[id] = { x, y, rot: !!rot }
    return true
  }
  add(id) {
    if (!Object.hasOwn(ITEMS, id) || this.has(id)) return false
    for (let rot of [false, true])
      for (let y = 0; y < ROWS; y++)
        for (let x = 0; x < COLS; x++) {
          if (this.fits(id, x, y, rot)) {
            if (!this.inv.add(id)) return false
            this.slots[id] = { x, y, rot }
            return true
          }
        }
    return false
  }
  remove(id) {
    if (!this.inv.remove(id)) return false
    delete this.slots[id]
    return true
  }
  // Packing is atomic. A failed placement or recipe never destroys a part.
  pack(extra = null) {
    const copy = new CaseGrid()
    const ids = Object.keys(this.slots)
    if (extra && !Object.hasOwn(ITEMS, extra)) return false
    if (extra && !this.has(extra)) ids.push(extra)
    ids.sort((a, b) => ITEMS[b][2] * ITEMS[b][3] - ITEMS[a][2] * ITEMS[a][3])
    if (!ids.every((id) => copy.add(id))) return false
    if (extra && !this.has(extra)) this.inv.add(extra)
    this.slots = copy.slots
    return true
  }
  combine(inputs, output) {
    if (
      !Object.hasOwn(ITEMS, output) ||
      !inputs.length ||
      new Set(inputs).size !== inputs.length ||
      this.has(output) ||
      !inputs.every((id) => this.has(id))
    )
      return false
    const prev = this.serialize()
    inputs.forEach((id) => this.remove(id))
    if (this.add(output) || this.pack(output)) return true
    this.restore(prev)
    return false
  }
  serialize() {
    return { items: this.inv.serialize(), slots: structuredClone(this.slots) }
  }
  restore(data) {
    const tmp = new CaseGrid()
    const rows = data?.items?.items
    if (
      data?.items?.v !== 1 ||
      !Array.isArray(rows) ||
      rows.length > Object.keys(ITEMS).length ||
      !data.slots ||
      rows.length !== Object.keys(data.slots).length ||
      !rows.every(
        (pair) =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          typeof pair[0] === 'string' &&
          Object.hasOwn(ITEMS, pair[0]) &&
          pair[1] === 1 &&
          typeof data.slots[pair[0]]?.rot === 'boolean',
      ) ||
      new Set(rows.map(([k]) => k)).size !== rows.length ||
      data.items.active !== null ||
      !Array.isArray(data.items.docs) ||
      data.items.docs.length
    )
      throw Error('无效的物品清单')
    tmp.inv.deserialize(data.items)
    for (const { def } of tmp.inv.list()) {
      const p = data.slots[def.id]
      if (!p || !tmp.move(def.id, p.x, p.y, p.rot)) throw Error('无效的装备箱布局')
    }
    this.inv.deserialize(data.items)
    this.slots = tmp.slots
  }
}
export const DEFAULT_SETTINGS = {
  sensitivity: 1,
  camera: 'body',
  crouchKey: 'auto',
  bodyFov: 74,
  lens: 1,
  motion: 1,
  volume: 0.62,
  ambient: 0.65,
  brightness: 1,
  autoExposure: true,
  bloom: true,
  grain: 0.62,
  quality: 'high',
  graphics: {},
  fov: 61,
  subtitles: true,
  hints: true,
  film: true,
  showPerformance: false,
  invert: false,
  reducedFlash: false,
  soundHints: true,
  subtitlesSize: 1,
  pointer: true,
  bindings: {},
}

export function freshState() {
  return {
    pose: { x: 0.28, z: 3.357, yaw: 0.074, pitch: -0.042, crouch: false },
    progress: {
      drawer: 0,
      fuse: false,
      power: false,
      radio: false,
      unlocked: false,
      door: 0,
      photo: false,
      hall: 0,
      reel: false,
      finished: false,
      memo: false,
      peek: false,
    },
    kit: { mode: 'none', lastMode: 'torch', battery: 1, fuel: 1, matches: 4, scope: 1 },
    vitals: { stamina: 1, stress: 0.05, sanity: 1, breath: 1, worn: false, darkness: 0 },
    frequency: SIGNAL.start,
    blackout: false,
    elapsed: 0,
    notes: [],
    evidence: [],
    serial: 1,
  }
}
export function freshBag() {
  const g = new CaseGrid()
  ;['torch', 'scope', 'lantern', 'lighter', 'cell', 'oil'].forEach((id) => g.add(id))
  g.move('cell', 3, 2, false)
  g.move('oil', 4, 2, false)
  return g
}
export const LIGHTS = { torch: '手电筒', lantern: '煤油灯', lighter: '打火机', scope: '夜视仪', none: '关闭' }
export function lightAction(kit, id) {
  if (typeof id !== 'string' || !Object.hasOwn(LIGHTS, id)) return '未知的光源'
  if (id === 'none' || kit.mode === id) {
    kit.mode = 'none'
    return ''
  }
  if (id === 'torch' && kit.battery <= 0) return '电量耗尽，打开装备箱更换电池'
  if (id === 'scope' && kit.scope <= 0) return '夜视仪缺电，打开装备箱更换电池'
  if (id === 'lantern') {
    if (kit.matches === 0 || kit.fuel <= 0) return '缺少火柴或煤油，使用煤油瓶补充'
    kit.matches--
  }
  kit.mode = id
  kit.lastMode = id
  return ''
}
const cycle = ['none', 'torch', 'lantern', 'lighter', 'scope']
export function nextLight(kit) {
  const i = cycle.indexOf(kit.mode)
  for (let j = 1; j <= cycle.length; j++) {
    const id = cycle[(i + j) % cycle.length]
    if (!lightAction({ ...kit }, id)) return id
  }
  return 'none'
}
export function tickKit(kit, dt) {
  const k = { torch: 'battery', scope: 'scope', lantern: 'fuel' }[kit.mode]
  if (!k) return false
  kit[k] = Math.max(0, kit[k] - dt / LIGHT_SECONDS[k])
  if (kit[k] <= 0) {
    kit.mode = 'none'
    return true
  }
  return false
}
export function tickBody(
  v,
  dt,
  { sprint = false, dark = false, safe = false, danger = 0, hold = false, hiding = false } = {},
) {
  v.stamina = clamp(
    v.stamina + dt * (sprint ? -BODY.sprintCost : safe ? BODY.safeRecovery : BODY.recovery),
    0,
    1,
  )
  if (v.stamina <= BODY.exhaustedAt) v.worn = true
  if (v.stamina >= BODY.resumeAt) v.worn = false
  v.darkness = dark ? v.darkness + dt : Math.max(0, v.darkness - 2 * dt)
  v.sanity = clamp(
    v.sanity +
      dt *
        (safe
          ? BODY.sanityRecovery
          : dark
            ? -BODY.darknessCost
            : danger > 0.6
              ? -BODY.dangerCost
              : BODY.lightRecovery),
    0,
    1,
  )
  v.breath = clamp(v.breath + dt * (hold ? -BODY.breathCost : BODY.breathRecovery), 0, 1)
  const target = clamp(
    0.045 +
      danger * 0.78 +
      Math.min(0.46, v.darkness * 0.055) +
      (1 - v.sanity) * 0.35 +
      (1 - v.stamina) * 0.47 +
      (sprint ? 0.17 : 0) +
      (hiding ? 0.04 : 0),
    0,
    1,
  )
  v.stress = damp(v.stress, safe ? 0.035 : target, safe ? 1.7 : target > v.stress ? 0.95 : 0.46, dt)
  return Math.round(BODY.pulse + v.stress * BODY.stressPulse + (sprint ? BODY.sprintPulse : 0))
}

// Conditions can be reused by scene actions, panels and the demonstration guide.
export const RECIPE = { inputs: ['core', 'cap'], output: 'fuse' }
export const LAB_PUZZLES = {
  breaker: { take: ['fuse'], once: 'fuse' },
  mains: { requires: ['fuse'], code: PIN, once: 'power' },
  receiver: { requires: ['power'], items: ['tape'], test: (hz) => Math.abs(hz - HZ) <= SIGNAL.tolerance },
  releaseKey: { requires: ['power'], items: ['tape'], give: ['key'], once: 'radio' },
  door: { requires: ['radio'], take: ['key'], once: 'unlocked' },
}
const passed = (status) => status === 'solved' || status === 'done'
export class PuzzleBoard {
  constructor(state, bag) {
    this.state = state
    this.bag = bag
    this.rules = new PuzzleRules(state.progress, bag, LAB_PUZZLES)
    this.lock = new SequenceLock(NOTES)
  }
  get sequence() {
    return this.lock.entered
  }
  resetSequence() {
    this.lock.reset()
  }
  combine() {
    return this.bag.combine(RECIPE.inputs, RECIPE.output)
  }
  install() {
    return passed(this.rules.resolve('breaker'))
  }
  enter(code) {
    return passed(this.rules.resolve('mains', code))
  }
  get tuned() {
    return LAB_PUZZLES.receiver.test(this.state.frequency)
  }
  get canPlay() {
    return this.rules.check('receiver', this.state.frequency) === 'ready'
  }
  tone(n) {
    if (!this.canPlay) {
      this.resetSequence()
      return 'blocked'
    }
    const result = this.lock.push(n)
    if (result !== 'solved') return result
    const reward = this.rules.resolve('releaseKey')
    return passed(reward) ? 'solved' : reward
  }
  turnKey() {
    return passed(this.rules.resolve('door'))
  }
  objective() {
    const p = this.state.progress,
      has = (id) => this.bag.has(id)
    if (p.finished) return '母盘已归档 · 可继续自由检查'
    if (p.reel) return '向南撤回值班室，在归档机封存母盘'
    if (p.door > 0.65) return '进入隔音廊，到尽头找回原始母盘'
    if (p.unlocked) return '向左推开北侧隔音门'
    if (p.radio) return '用铜钥匙开启北侧隔音门'
    if (!has('tape')) return '检查中央记录台上的磁带，翻看 B 面'
    if (!p.fuse && !has('fuse')) {
      if (!has('core')) return '拿取磁带旁的白色陶瓷熔芯'
      if (!has('cap')) return '拉开西侧检修抽屉，取出铜帽'
      return '打开装备箱，选择熔芯或铜帽进行拼合'
    }
    if (!p.fuse) return '在北墙的配电箱装入保险管'
    if (!p.power) return '在配电箱输入磁带背面的三位数字'
    return '在东侧调音台校准频率，复现磁带音序'
  }
}
export function snapshot(s, bag) {
  return { state: structuredClone(s), bag: bag.serialize() }
}
const within = (v, a, b) => Number.isFinite(v) && v >= a && v <= b
const unit = (v) => within(v, 0, 1)
const boolean = (v) => typeof v === 'boolean'
const options = {
  sensitivity: [0.15, 2.35],
  motion: [0, 1.5],
  bodyFov: [52, 90],
  lens: [0, 1],
  volume: [0, 1],
  ambient: [0, 1],
  brightness: [0.55, 1.85],
  grain: [0, 1],
  fov: [52, 90],
  subtitlesSize: [0.75, 1.5],
}
export function cleanSettings(s) {
  const clean = { ...DEFAULT_SETTINGS }
  for (const k in clean) {
    const value = s?.[k]
    if (
      k === 'crouchKey'
        ? ['auto', 'hold', 'toggle'].includes(value)
        : k === 'camera'
          ? value === 'body' || value === 'classic'
          : k === 'quality'
            ? typeof value === 'string' && Object.hasOwn(qualityLabels, value)
            : options[k]
              ? within(value, ...options[k])
              : boolean(value)
    )
      clean[k] = value
  }
  clean.graphics = cleanGraphics(s?.graphics)
  clean.bindings = cleanKeys(s?.bindings)
  return clean
}
export function validSave(data) {
  try {
    const s = data.state,
      p = s.pose,
      k = s.kit,
      v = s.vitals,
      q = s.progress
    if (
      s.serial !== 1 ||
      !boolean(s.blackout) ||
      !within(s.elapsed, 0, 1e9) ||
      !Array.isArray(s.evidence) ||
      !Array.isArray(s.notes) ||
      s.notes.length > 1 ||
      !s.notes.every((n) => n === 'memo')
    )
      return false
    if (
      !within(p.x, -6.5, 6.5) ||
      !within(p.z, -18.63, 8.27) ||
      !within(p.yaw, -1e8, 1e8) ||
      !within(p.pitch, -1.571, 1.571) ||
      !boolean(p.crouch)
    )
      return false
    if ((p.z < -10.56 && Math.abs(p.x) > 1.4) || ((p.z < -5.3 || p.z > 4.86) && Math.abs(p.x) > 3.21))
      return false
    if (!unit(q.door) || !unit(q.drawer) || !Number.isInteger(q.hall) || !within(q.hall, 0, 2)) return false
    if (
      !['fuse', 'power', 'radio', 'unlocked', 'photo', 'reel', 'finished', 'memo', 'peek'].every((f) =>
        boolean(q[f]),
      )
    )
      return false
    if (
      (q.power && !q.fuse) ||
      (q.radio && !q.power) ||
      (q.unlocked && !q.radio) ||
      (!q.unlocked && (q.door > 0 || q.hall > 0 || q.reel || q.peek || q.photo || p.z < -5.3)) ||
      (q.finished && !q.reel)
    )
      return false
    if (
      typeof k.mode !== 'string' ||
      typeof k.lastMode !== 'string' ||
      !Object.hasOwn(LIGHTS, k.mode) ||
      !Object.hasOwn(LIGHTS, k.lastMode) ||
      k.lastMode === 'none' ||
      !within(s.frequency, 88, 108)
    )
      return false
    if (
      ![k.battery, k.fuel, k.scope, v.stamina, v.stress, v.sanity, v.breath].every(unit) ||
      !boolean(v.worn) ||
      !within(v.darkness, 0, 1e9) ||
      !Number.isSafeInteger(k.matches) ||
      k.matches < 0 ||
      k.matches > 8
    )
      return false
    if (k.mode !== 'none' && k.mode !== k.lastMode) return false
    if (
      (k.mode === 'torch' && !k.battery) ||
      (k.mode === 'lantern' && !k.fuel) ||
      (k.mode === 'scope' && !k.scope)
    )
      return false
    const g = new CaseGrid()
    g.restore(data.bag)
    if (((q.fuse || g.has('fuse')) && (g.has('core') || g.has('cap'))) || (q.fuse && g.has('fuse')))
      return false
    if (g.has('key') !== (q.radio && !q.unlocked) || g.has('spool') !== q.reel || g.has('photo') !== q.photo)
      return false
    if (q.radio && !g.has('tape')) return false
    return ['torch', 'lantern', 'lighter', 'scope'].every((id) => g.has(id))
  } catch {
    return false
  }
}
export function encodeSave(data) {
  if (!validSave(data)) throw Error('存档状态不完整')
  return JSON.stringify({ format: 'echo-lab', version: 1, created: Date.now(), data }, null, 2)
}
export function decodeSave(text) {
  if (typeof text !== 'string' || text.length > 128 * 1024) throw Error('存档过大')
  const doc = JSON.parse(text)
  if (doc?.format !== 'echo-lab' || doc?.version !== 1 || !validSave(doc.data))
    throw Error('存档格式或版本不匹配')
  return doc.data
}
export function stores(prefix = SAVE.prefix, storage = undefined, validate = validSave) {
  return {
    save: new SaveStore(prefix + '.checkpoint', 1, {}, { storage, validate }),
    manual: new SaveStore(prefix + '.manual', 1, {}, { storage, validate }),
    settings: new SaveStore(prefix + '.preferences', 1, {}, { storage }),
    checks: new SaveStore(prefix + '.checks', 1, {}, { storage }),
  }
}
