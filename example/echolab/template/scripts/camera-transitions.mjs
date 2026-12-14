import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { openLab } from './driver.mjs'
import { logicOnly } from './chrome.mjs'
import { foregroundPixels } from './foreground.mjs'
import { readyLight } from './comparison.mjs'
import { PIN } from './inputs.mjs'

// Read the scene camera, including the projection actually used by Three.
// Never derive the view from the controller pose or the transition clock.
function sample([step, observeStage, relocation]) {
  const g = window.qa
  if (step) advance(1 / 60)
  const c = g.o.camera,
    v = g.view,
    b = g.body
  // The orthographic stage can retain the previous framebuffer. Record which
  // camera actually draws, carrying it forward when the stage is clean.
  if ((observeStage || relocation) && step) g.render(1 / 60, g.now)
  // A load handler may restore the simulation immediately. During the
  // shutter only a draw of the room replaces the previously displayed pose.
  const shown = relocation ? window.drawnRoom : null
  const q = c.getWorldQuaternion(c.quaternion.clone())
  return {
    scene: observeStage ? window.drawnScene : undefined,
    p: shown?.p ?? c.getWorldPosition(c.position.clone()).toArray(),
    q: shown?.q ?? q.toArray(),
    fov: shown?.fov ?? (360 / Math.PI) * Math.atan(1 / c.projectionMatrix.elements[5]),
    draw: relocation ? shown?.serial : undefined,
    top: g.top,
    hidden: g.hidden,
    mode: g.cameraMode,
    film: g.sequence.isPlaying && g.sequence.id === 'film',
    filmTime: g.sequence.isPlaying ? g.sequence.time : null,
    contacts: window.contacts.length,
    held: b.root.visible && b.held.root.visible && Object.values(b.tools).some((o) => o.visible),
    toolY: b.held.pivot.getWorldPosition(g.dir.clone()).project(c).y,
    tool: b.active,
    emitterY: b.emitter.clone().project(c).y,
    spotPower: g.lab.flash.spot.visible ? g.lab.flash.spot.intensity : 0,
    flamePower: g.lab.flame.visible ? g.lab.flame.intensity : 0,
    active: !!v?.active,
    kind: v?.kind,
    progress: v?.progress,
    cover: v?.cover ?? 0,
    lower: v?.lowered ?? 0,
    door: v?.door ?? 0,
    hinge: g.lab.live.locker?.rotation.y ?? 0,
    stageZoom: g.ui.stage.cam.zoom,
    inside: v?.inside ?? 0,
    slats: v?.slats ?? 0,
    busy: document.getElementById('scene').getAttribute('aria-busy') === 'true',
  }
}

const round = (n) => +n.toFixed(5)
const delta = (a, b) => [
  Math.hypot(...a.p.map((x, i) => x - b.p[i])),
  (360 / Math.PI) * Math.acos(Math.min(1, Math.abs(a.q.reduce((s, x, i) => s + x * b.q[i], 0)))),
  Math.abs(a.fov - b.fov),
]
const peak = (rows) => [0, 1, 2].map((i) => Math.max(0, ...rows.map((r) => r[i])))
const between = (x) => x > 0.04 && x < 0.96
const targets = {
  panel: [3.433, 1.35, -3.413, 52],
  radio: [4.216, 1.285, -1.629, 46],
  photo: [-1.77, 1.787, -8.069, 57],
  peek: [0.068, 1.424, -12.39, 54],
  locker: [5.779, 1.549, 1.687, 59],
}

function measure(frames, masked) {
  const moves = frames.slice(1).map((b, i) => delta(frames[i], b))
  const visible = moves.filter((_, i) => !masked || Math.max(frames[i].cover, frames[i + 1].cover) < 0.995)
  const samples = new Set([0, 1, frames.length - 1])
  for (const [axis, high] of peak(moves).entries()) {
    const i = moves.findIndex((m) => m[axis] === high)
    if (i >= 0) {
      samples.add(i)
      samples.add(i + 1)
    }
  }
  for (const field of ['held', 'scene']) {
    const i = frames.findIndex((f) => f[field] !== frames[0][field])
    if (i > 0) {
      samples.add(i - 1)
      samples.add(i)
    }
  }
  for (const field of ['cover', 'door', 'inside', 'lower']) {
    const high = Math.max(...frames.map((f) => f[field]))
    if (high > 0) samples.add(frames.findIndex((f) => f[field] === high))
  }
  for (const t of [0.15, 0.35, 0.5, 0.7, 0.9]) samples.add(Math.round(t * (frames.length - 1)))
  return {
    frames: frames.length,
    peak: peak(moves).map(round),
    visiblePeak: peak(visible).map(round),
    moving: [0, 1, 2].map((i) => visible.filter((r) => r[i] > [0.001, 0.08, 0.08][i]).length),
    keys: [...samples].sort((a, b) => a - b).map((i) => ({ i, ...frames[i] })),
  }
}

function continuous(name, frames, m, partial = false) {
  const a = frames[0],
    b = frames.at(-1),
    total = delta(a, b)
  const locker = name.includes('locker'),
    peek = name.includes('peek')
  const limits = locker ? [0.145, 17, 5] : [0.105, 8, 5]
  for (const [i, v] of m.visiblePeak.entries()) {
    assert.ok(
      Number.isFinite(v) && v <= limits[i],
      name + ' single-frame jump [m, degrees, FOV] ' + m.visiblePeak,
    )
    // A fully masked archive load has no visible travel. Its draw order,
    // shutter curve and saved endpoint are asserted separately.
    if (!partial && !peek && name !== 'manual-load' && total[i] > [0.045, 3, 4][i]) {
      assert.ok(
        v <= total[i] * 0.32 && m.moving[i] >= 6,
        name + ' compressed motion on axis ' + i + ' ' + m.moving,
      )
    }
  }
  if (!partial) assert.ok(!b.active && !b.busy && b.cover < 0.01, name + ' did not release the view')
  for (const f of frames) {
    assert.ok(
      [...f.p, ...f.q, f.fov].every(Number.isFinite) && f.fov > 0 && f.fov < 170,
      name + ' invalid camera',
    )
    assert.ok(
      [f.cover, f.lower, f.door, f.inside, f.slats].every((v) => v >= 0 && v <= 1),
      name + ' invalid blend',
    )
  }
}

function covered(name, frames) {
  const peak = frames.findIndex((f) => f.cover >= 0.995)
  assert.ok(
    peak > 0 &&
      frames.slice(0, peak).some((f) => between(f.cover)) &&
      frames.slice(peak + 1).some((f) => between(f.cover)),
    name + ' missing opaque handoff or fade',
  )
  assert.ok(
    frames.slice(1).every((f, i) => Math.abs(f.cover - frames[i].cover) < 0.55),
    name + ' abrupt cover',
  )
}

// The housing moves in screen space. Check radiance separately, including
// the last frames after the housing leaves the camera's field of view.
function checkStow(enter, carried) {
  const mode = enter[0].tool
  assert.ok(
    carried.every((f) => f.tool === mode),
    'tool changed during descent',
  )
  const steps = (values) => values.slice(1).map((x, i) => values[i] - x)
  const fall = steps(carried.map((f) => f.toolY))
  const peakDrop = Math.max(...fall.map(Math.abs))
  assert.ok(
    peakDrop < 0.48 && fall.filter((x) => x > 0.005).length >= 3,
    'discontinuous tool descent ' + peakDrop,
  )
  const tip = carried.map((f) => f.emitterY)
  assert.ok(
    tip.every(Number.isFinite) && Math.min(...tip) < tip[0] - 0.035,
    'physical emitter did not descend',
  )
  const key = mode === 'torch' ? 'spotPower' : 'flamePower'
  const power = enter.map((f) => f[key])
  assert.ok(
    power[0] > 0 &&
      power.at(-1) === 0 &&
      enter.every((f) => f[mode === 'torch' ? 'flamePower' : 'spotPower'] === 0),
    'wrong locker light',
  )
  const levels = power.map((x) => x / power[0])
  const changes = steps(levels)
  const peakFade = Math.max(...changes.map(Math.abs))
  assert.ok(
    levels.every((x) => x >= 0) && peakFade < 0.25 && changes.every((x) => x >= -0.06),
    'abrupt light change ' + peakFade,
  )
  assert.ok(
    levels.filter((x) => x > 0.05 && x < 0.95).length >= 3 &&
      carried.some((f) => f[key] > 0 && f[key] < power[0] * 0.7),
    'missing intermediate light levels',
  )
  const off = levels.indexOf(0)
  assert.ok(enter[off].inside < 1 && levels.slice(off).every((x) => x === 0), 'late fade or relight')
  return { mode, peakDrop, peakFade, off }
}

export async function cameraTransitions({ gl = false, screenshot = !gl } = {}) {
  const d = await openLab({ gl, screenshot, width: 1280, height: 720 })
  let info
  const cases = {},
    failures = []
  const frame = (step = false, stage = false, relocation = false) => d.read(sample, [step, stage, relocation])
  const check = (name, fn) => {
    try {
      fn()
    } catch (e) {
      failures.push(name + ': ' + e.message)
    }
  }
  // Frame 0 precedes the browser event. Frame 1 catches synchronous changes
  // in key handlers, even if another pose replaces them on the next tick.
  async function record(name, key, reached, { partial = false, shots = false, until, masked = false } = {}) {
    const stage = !logicOnly && /^(bag|inspect)-/.test(name)
    const relocation = !logicOnly && name === 'manual-load'
    if (stage || relocation) await d.read(() => qa.render(1 / 60, qa.now))
    const frames = [await frame(false, stage, relocation)],
      pictures = []
    const capture = async () => {
      if (!shots || !screenshot || logicOnly) return
      const id = 'camera-' + name + '-' + (frames.length - 1)
      if (frames.length > 1 && pictures.length === 1 && ['panel-in', 'locker-in'].includes(name)) {
        info.foreground.push(await foregroundPixels(d.page, id, () => d.snap(id)))
      } else await d.snap(id)
      pictures.push(id)
    }
    await capture()
    if (typeof key === 'function') await key()
    else if (key) await d.page.keyboard.press(key)
    let stable = 0,
      last = -1
    let repeated = false
    const limit = name === 'film-end' ? 600 : 150
    for (let i = 0; i <= limit; i++) {
      const f = await frame(i > 0, stage, relocation)
      if (logicOnly && name === 'manual-load' && !i) continue
      frames.push(f)
      // Check that a stray second E during egress cannot re-enter the locker.
      if (name === 'reduced-locker-out' && !repeated && !f.hidden && f.active && f.progress >= 0.35) {
        repeated = true
        await d.page.keyboard.press('e')
        frames.push(await frame())
      }
      const progress = name === 'film-skip' ? 1 - f.progress : f.progress
      if ((f.active && progress >= 0.22 && last < 0) || (f.active && progress >= 0.62 && last === 0)) {
        await capture()
        last++
      }
      if (until && until(f)) break
      stable = reached(f) && !f.active ? stable + 1 : 0
      if (stable >= 9) break
    }
    await capture()
    const m = measure(frames, masked)
    cases[name] = { ...m, pictures }
    check(name, () => {
      continuous(name, frames, m, partial)
      if (!until)
        assert.ok(
          !frames.at(-1).active && !frames.at(-1).busy && frames.at(-1).cover < 0.01,
          'scene still busy',
        )
      if (relocation) {
        assert.ok(frames[0].draw && frames.at(-1).draw > frames[0].draw, 'room draw missing')
        const first = frames.find((f) => f.draw !== frames[0].draw)
        assert.ok(first.cover >= 0.995, 'room redrawn before shutter closed')
      }
      if (name === 'reduced-locker-out') {
        assert.ok(repeated, 'no egress window for repeated input')
        assert.ok(
          frames.slice(frames.findIndex((f) => !f.hidden)).every((f) => !f.hidden),
          're-entered during egress',
        )
      }
      if (stage) {
        const target = name.endsWith('-in') ? 'stage' : 'room'
        assert.equal(frames.at(-1).scene, target, 'wrong rendered camera')
        if (target === 'stage') {
          assert.ok(
            frames.some((f) => f.scene === 'stage' && f.stageZoom < 0.98),
            'no stage approach',
          )
          assert.ok(Math.abs(frames.at(-1).stageZoom - 1) < 0.001, 'stage zoom not restored')
        }
        const swaps = frames.slice(1).flatMap((f, i) => (f.scene !== frames[i].scene ? [i] : []))
        assert.equal(swaps.length, 1, 'expected a single rendered scene change')
        const i = swaps[0]
        assert.ok(Math.max(frames[i].cover, frames[i + 1].cover) >= 0.995, 'visible scene cut')
      }
      assert.ok(until ? until(frames.at(-1)) : stable >= 9, 'target timed out')
    })
    return frames
  }
  const free = (f) => !f.top && !f.hidden
  const ready = (id) => (f) => (id === 'locker' ? f.hidden : f.top === id)
  const station = async (id) => {
    await d.demo({ peek: 'loop', locker: 'walk', tape: 'inspect', movie: 'film' }[id] ?? id)
    // Use the normal locker in a quiet room so a pursuing NPC cannot
    // terminate the reverse path. The hide exercise still covers pursuit.
    if (id === 'locker') await d.place(4.26, 2.01, -Math.PI / 2, -0.159)
    assert.equal((await d.state()).hover, id)
  }
  const restored = (a, b, faceOut = false) => {
    const [pos, angle, fov] = delta(a, b)
    assert.ok(
      pos < 0.055 && fov < 0.8 && (faceOut ? angle > 165 : angle < 2.5),
      'return pose ' + [pos, angle, fov],
    )
    assert.ok(b.lower < 0.05 && free(b), 'view not restored')
  }
  async function roundTrip(id, prefix = '') {
    await station(id)
    if (prefix === 'near-') {
      await d.place(5.02, 1.69, -Math.PI / 2, -0.48)
      assert.equal((await d.state()).hover, 'locker')
    }
    if (id === 'locker') {
      const mode = prefix === 'near-' ? 'lantern' : prefix === 'reduced-' ? 'lighter' : 'torch'
      if (mode !== 'torch') await d.page.keyboard.press(mode === 'lantern' ? '2' : '3')
      await readyLight(d.read, mode)
    }
    const locker = id === 'locker',
      peek = id === 'peek'
    const name = prefix + id,
      shots = !prefix && ['panel', 'locker', 'peek'].includes(id)
    const enter = await record(name + '-in', 'e', ready(id), { shots, masked: peek })
    const start = enter[0],
      end = enter.at(-1)
    const exit = await record(name + '-out', locker ? 'e' : 'Escape', free, { shots, masked: peek })
    check(name, () => {
      const target = targets[id]
      assert.ok(Math.hypot(...end.p.map((x, i) => x - target[i])) < 0.08, 'wrong focus point ' + end.p)
      assert.ok(Math.abs(end.fov - target[3]) < 0.6, 'wrong focus FOV ' + end.fov)
      const [yaw, pitch] = {
        panel: [0, 0],
        radio: [-Math.PI / 2, -0.002],
        photo: [Math.PI / 2, -0.686],
        peek: [0, -0.036],
        locker: [Math.PI / 2, -0.048],
      }[id]
      const sx = Math.sin(pitch / 2),
        cx = Math.cos(pitch / 2),
        sy = Math.sin(yaw / 2),
        cy = Math.cos(yaw / 2)
      const aim = { ...end, q: [sx * cy, cx * sy, -sx * sy, cx * cy] }
      assert.ok(delta(aim, end)[1] < 3, 'wrong focus direction ' + end.q)
      assert.ok(!end.held, 'tool remained in close-up')
      assert.equal(end.contacts - start.contacts, 1, 'duplicate or missing contact')
      const first = enter.findIndex((f) => ready(id)(f) && f.contacts > start.contacts)
      assert.ok(first >= 1 && first <= 4, 'no interaction response within three frames: ' + first)
      assert.equal(exit.at(-1).contacts, end.contacts, 'exit retriggered contact')
      restored(start, exit.at(-1), locker)
      if (locker) {
        assert.ok(delta(end, exit.at(-1))[1] < 4, 'exit facing away from room')
        assert.ok(
          enter.some((f) => f.hidden && f.held && between(f.lower)),
          'tool disappeared before lowering',
        )
        const carried = enter.filter((f) => f.hidden && f.held)
        assert.ok(
          carried.length >= 3 && carried.at(-1).toolY < carried[0].toolY - 0.08,
          'tool did not descend',
        )
        cases[name + '-in'].stow = checkStow(enter, carried)
      }
      for (const path of [enter, exit]) {
        assert.ok(
          path.some((f) => between(f.lower)),
          'no intermediate lowering',
        )
        assert.ok(
          path.slice(1).every((f, i) => Math.abs(f.lower - path[i].lower) < 0.48),
          'abrupt lowering',
        )
        assert.ok(path.filter((f, i) => i && f.held !== path[i - 1].held).length <= 1, 'tool flicker')
      }
      for (const path of [enter, exit]) {
        if (peek) {
          covered(name, path)
          assert.ok(
            path
              .slice(1)
              .some((f, i) => delta(path[i], f)[0] > 0.5 && Math.max(f.cover, path[i].cover) >= 0.995),
            'unmasked peephole relocation',
          )
          assert.ok(measure(path, true).moving[0] >= 3, 'no visible approach')
        }
        if (locker) {
          assert.ok(
            path.some((f) => Math.abs(f.hinge) > 1.2) && Math.abs(path.at(-1).hinge) < 0.05,
            'physical door did not cycle',
          )
          for (const f of path) {
            if (f.p[0] > 5.56)
              assert.ok(
                Math.abs(f.p[2] - 1.687) < 0.281 && f.p[0] < 6.35,
                'camera crossed side or rear panel',
              )
            if (Math.abs(f.p[0] - 5.588) < 0.05)
              assert.ok(Math.abs(f.hinge) > 1.2, 'camera crossed closed door')
          }
          assert.ok(
            path.some((f) => between(f.inside)) &&
              path.some((f) => between(f.door)) &&
              path.some((f) => f.door > 0.45) &&
              path.some((f) => between(f.slats)),
            'locker geometry static',
          )
          assert.ok(
            path
              .slice(1)
              .every(
                (f, i) =>
                  Math.abs(f.inside - path[i].inside) < 0.24 &&
                  Math.abs(f.door - path[i].door) < 0.42 &&
                  Math.abs(f.slats - path[i].slats) < 0.42,
              ),
            'locker geometry popped',
          )
        }
      }
      if (locker)
        assert.ok(end.inside > 0.95 && end.slats > 0.9 && exit.at(-1).inside < 0.05, 'locker endpoints')
    })
  }
  async function film(skip) {
    await station('movie')
    const intro = await record(
      skip ? 'film-replay' : 'film-start',
      'e',
      (f) => f.film && f.filmTime >= 0.84,
      { shots: !skip },
    )
    const end = await record(
      skip ? 'film-skip' : 'film-end',
      skip ? 'Space' : null,
      (f) => free(f) && !f.film,
      { shots: skip },
    )
    check(skip ? 'skip' : 'film', () => {
      const start = intro[0],
        takeover = intro.at(-1)
      assert.ok(takeover.film && !takeover.held && delta(start, takeover)[2] > 15, 'no cinematic takeover')
      // A skip may seek the narrative clock to its last cue. Count elapsed
      // simulation frames independently of that clock.
      if (skip) assert.ok(end.length < 100, 'skip failed to shorten the sequence')
      else assert.ok(end.length > 390 && end.some((f) => f.filmTime > 7.5), 'normal playback truncated')
      const tail = end.slice(end.findLastIndex((f) => f.film && f.filmTime < 7.25 && !skip) + 1)
      const path = skip ? end : tail
      assert.ok(path.filter((f) => f.fov > 49 && f.fov < 71).length >= 5, 'cinematic return cut')
      restored(start, end.at(-1))
    })
  }

  async function reloadPose() {
    // Follow the archive exercise, but bracket the actual canvas click.
    await d.demo('save')
    await d.use('archive')
    await d.act('save')
    await d.press('Escape')
    const saved = await frame()
    await d.hold('s', 0.56)
    if (!logicOnly) await d.read(() => qa.render(1 / 60, qa.now))
    await d.press('Escape')
    if (!(await d.visible('act:manualLoad'))) await d.act('saves')
    const { px, py } = await d.box('act:manualLoad')
    const path = await record('manual-load', () => d.page.mouse.click(px, py), free, {
      masked: true,
      shots: true,
    })
    check('manual-load', () => {
      assert.ok(delta(saved, path[0])[0] > 0.35, 'load started too close to archive')
      covered('manual-load', path)
      restored(saved, path.at(-1))
      assert.ok(
        path.slice(1).some((f, i) => delta(path[i], f)[0] > 0.3 && Math.max(f.cover, path[i].cover) >= 0.995),
        'load relocation outside opaque cover',
      )
    })
    await d.done('save')
  }

  async function cancel(id) {
    await station(id)
    const name = id + '-cancel'
    const enter = await record(name + '-start', 'e', ready(id), {
      partial: true,
      until: (f) => ready(id)(f) && (!f.active || f.progress >= 0.42),
    })
    const exit = await record(name, id === 'locker' ? 'e' : 'Escape', free, { partial: true })
    check(name, () => {
      const halfway = enter.at(-1)
      assert.ok(halfway.active && delta(enter[0], halfway)[0] > 0.012, 'no intermediate pose')
      restored(enter[0], exit.at(-1))
      assert.ok(exit.slice(1).filter((f, i) => delta(exit[i], f)[0] > 0.001).length >= 3, 'instant reversal')
      if (id === 'locker') {
        assert.ok(
          Math.max(...exit.map((f) => f.inside)) <= halfway.inside + 0.08,
          'entry continued after cancellation',
        )
      }
    })
    await d.hold('s', 0.32)
    assert.ok(delta(enter[0], await frame())[0] > 0.08, name + ' movement stayed locked')
  }
  try {
    info = await d.start()
    if (!logicOnly)
      await d.read(() => {
        const g = qa
        for (const [name, scene, camera] of [
          ['room', g.o.scene, g.o.camera],
          ['stage', g.ui.stage.scene, g.ui.stage.cam],
        ]) {
          const original = scene.onBeforeRender
          scene.onBeforeRender = function (...args) {
            if (args[2] === camera) {
              window.drawnScene = name
              if (name === 'room')
                window.drawnRoom = {
                  serial: (window.drawnRoom?.serial ?? 0) + 1,
                  p: camera.getWorldPosition(camera.position.clone()).toArray(),
                  q: camera.getWorldQuaternion(camera.quaternion.clone()).toArray(),
                  fov: (360 / Math.PI) * Math.atan(1 / camera.projectionMatrix.elements[5]),
                }
            }
            return original.apply(this, args)
          }
        }
      })
    await d.act('guide')
    for (const id of Object.keys(targets)) await roundTrip(id)
    await roundTrip('locker', 'near-')
    await film(false)
    await film(true)
    await reloadPose()
    await cancel('panel')
    await cancel('locker')

    await station('panel')
    await d.use('panel')
    await d.press('e')
    for (const k of PIN) await d.press(k)
    const solved = await record('panel-solved', 'Enter', free)
    assert.ok((await d.state()).board.power)
    check('panel-solved', () => assert.ok(delta(solved[0], solved.at(-1))[2] > 8, 'no automatic return'))

    await station('locker')
    const entering = await record('locker-interrupt', 'e', ready('locker'), {
      partial: true,
      until: (f) => f.hidden && (!f.active || f.progress >= 0.36),
    })
    await d.page.keyboard.press('p')
    await d.tick(1 / 60)
    await d.top('pause')
    const paused = await frame()
    await d.tick(0.7)
    const frozen = await frame()
    check('pause', () => {
      assert.ok(paused.active && paused.progress === frozen.progress, 'transition clock did not freeze')
      assert.deepEqual(frozen.p, paused.p)
      assert.deepEqual(frozen.q, paused.q)
      assert.equal(frozen.fov, paused.fov)
    })
    const resumed = await record('locker-resume', 'p', ready('locker'), { partial: true })
    check('resume', () => {
      const path = [...entering, paused, frozen, ...resumed]
      continuous('resume', path, measure(path, false))
      assert.ok(resumed.at(-1).inside > 0.95)
    })
    await d.press('e')

    await d.demo('walk')
    {
      const key = 'Tab',
        id = 'bag'
      const enter = await record(id + '-in', key, ready(id), { shots: true, masked: true })
      const exit = await record(id + '-out', 'Escape', free, { masked: true })
      check(id, () => {
        covered(id, enter)
        covered(id, exit)
        restored(enter[0], exit.at(-1))
        assert.ok(enter[0].held && !enter.at(-1).held && exit.at(-1).held, 'held torch ownership')
      })
    }
    await station('tape')
    const inspect = await record('inspect-in', 'e', ready('inspect'), { masked: true, shots: true })
    const back = await record('inspect-out', 'Escape', free, { masked: true })
    check('inspect', () => {
      covered('inspect', inspect)
      covered('inspect', back)
      restored(inspect[0], back.at(-1))
    })

    await d.demo('walk')
    for (const mode of ['classic', 'body']) {
      const lens = await record('lens-' + mode, 'v', (f) => f.mode === mode, { shots: mode === 'classic' })
      check(mode, () => assert.ok(delta(lens[0], lens.at(-1))[2] > 1, 'unchanged lens'))
    }
    await d.press('p')
    await d.act('settings')
    await d.act('tab:body')
    await d.setting('motion', 0)
    await d.act('back')
    await d.act('back')
    assert.equal(await d.read(() => qa.settings.motion), 0)
    await roundTrip('panel', 'reduced-')
    await roundTrip('locker', 'reduced-')
    assert.deepEqual(d.errors, [])
    assert.equal(failures.length, 0, failures.join('\n'))
    info.geometry = await d.read(() => window.foregroundStats)
    return { info, cases, warnings: d.warnings }
  } catch (err) {
    if (!failures.length || d.errors.length) failures.push(err.message)
    throw err
  } finally {
    await d.close()
    await writeFile(
      'reports/camera-transitions' + (logicOnly ? '-logic' : gl ? '-gl' : '') + '.json',
      JSON.stringify(
        { info: d.messages[0], cases, failures },
        (k, v) => (typeof v === 'number' ? round(v) : v),
        2,
      ) + '\n',
    )
  }
}
if (process.argv[1]?.endsWith('camera-transitions.mjs'))
  await cameraTransitions({ gl: process.argv.includes('--gl'), screenshot: true })
