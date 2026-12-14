import assert from 'node:assert/strict'
import { openLab } from './driver.mjs'
import { contactProjection } from './foreground.mjs'
import { HZ, RUN_FRAMES } from '../src/comparison.js'

export function readView() {
  const g = window.qa,
    c = g.o.camera,
    p = g.fp.state,
    rig = g.rig.state
  const target = g.dir.clone().multiplyScalar(1.7).add(c.position).project(c)
  const point = g.body.held.pivot.getWorldPosition(g.dir.clone()).project(c)
  const emit = g.body.emitter.clone().project(c)
  const b = g.body,
    mode = b.active,
    tool = b.tools[mode]
  const physical = g.dir.clone()
  if (mode === 'torch') tool.localToWorld(physical.set(0, 0, -0.17))
  else if (mode === 'lantern') b.wick.localToWorld(physical.set(0, 0.024, 0))
  else if (mode === 'lighter') b.fire.localToWorld(physical.set(0, 0.021, 0))
  const { mount } = g.lab.handLight
  const light = mode === 'torch' ? g.lab.flash.spot : g.lab.flame
  const origin = light.getWorldPosition(g.dir.clone())
  const forward = c.getWorldDirection(g.dir.clone())
  const lamp = mode === 'torch' ? light.target.getWorldPosition(g.dir.clone()).sub(origin).normalize() : null
  const intended = c.position.clone().addScaledVector(forward, mount.distance).sub(origin)
  // Independently intersect the centre ray with solid scenery (MASK_SOLID).
  const hit = {}
  const wall = g.lab.world.raycast(c.position, forward, 8, 1, hit)
  const surface = wall ? c.position.clone().addScaledVector(forward, hit.t - 0.005) : null
  const path = surface?.clone().sub(origin)
  const snap = (v) => +v.toFixed(6)
  return {
    mode: g.cameraMode,
    frame: g.compare?.frame,
    round: g.compare?.round,
    foot: [p.x, p.z, p.yaw, p.pitch, p.vx, p.vz].map(snap),
    eye: c.position.toArray().map(snap),
    orientation: c.quaternion.toArray().map(snap),
    fov: snap(c.fov),
    lens: g.o.fx.lens.value,
    aimError: Math.hypot(target.x, target.y),
    visible: g.body.root.visible && g.body.held.root.visible && !!g.body.tools[g.body.active]?.visible,
    clearance: g.body.clearance.scale,
    tool: mode,
    depth: mount.distance,
    near: mount.near,
    power: light.visible ? light.intensity : 0,
    anchorError: tool ? physical.distanceTo(b.emitter) : null,
    mountError: origin.distanceTo(mount.origin),
    wall: wall ? hit.t : null,
    reachesWall:
      wall &&
      path.dot(forward) > 0 &&
      (!light.distance || path.length() < light.distance) &&
      g.lab.world.lineOfSight(c.position, origin, 1, 0.001) &&
      g.lab.world.lineOfSight(origin, surface, 1, 0.001) &&
      (!lamp || lamp.angleTo(path) < light.angle),
    pivot: point.toArray().slice(0, 2).map(snap),
    emitter: emit.toArray().slice(0, 2).map(snap),
    sourceOffset: g.body.emitter.distanceTo(origin),
    axisSeparation: lamp?.angleTo(forward) ?? null,
    lampError: lamp?.angleTo(intended) ?? null,
    pressure: snap(rig.trauma),
    low: p.crouch,
    footsteps: rig.footsteps,
  }
}

export function assertViewLight(v, mode, tolerance = 1e-7) {
  assert.equal(v.tool, mode)
  assert.ok(v.visible && v.anchorError !== null && v.anchorError < tolerance, JSON.stringify(v))
  assert.ok(
    v.mountError < tolerance &&
      v.power > 0 &&
      Number.isFinite(v.depth) &&
      v.depth > 0 &&
      Number.isFinite(v.near) &&
      v.near >= 0 &&
      v.near <= 1,
    JSON.stringify(v),
  )
}

export async function readyLight(read, mode) {
  await read((mode) => {
    for (let i = 0; i < 90; i++) {
      const { body: b, view, lab, s } = qa
      const light = mode === 'torch' ? lab.flash.spot : lab.flame
      if (
        !view.active &&
        view.lowered < 0.001 &&
        s.kit.mode === mode &&
        b.active === mode &&
        b.held.root.visible &&
        b.held.lower.value < 0.01 &&
        b.lamps.phase === 1 &&
        light.intensity > 0
      )
        return
      advance(1 / 60)
    }
    throw Error('Light did not settle: ' + mode)
  }, mode)
}

export async function comparison({ gl = false, screenshot = false } = {}) {
  const {
    start,
    read,
    act,
    setting,
    press,
    tick,
    hold,
    top,
    demo,
    place,
    snap,
    close,
    errors,
    warnings,
    page,
    use,
  } = await openLab({ gl, screenshot })
  const view = () => read(readView)
  const passA = [],
    passB = []
  try {
    const info = await start()
    await act('comparison', 0.75)
    await top(null)
    for (const [name, pass] of [
      ['classic', passA],
      ['body', passB],
    ]) {
      let at = 0.75
      for (const [point, second, shot] of [
        ['walking', 1.49, true],
        ['turn', 3.62, true],
        ['crouch', 6.04, false],
        ['hurry', 8.01, true],
        ['wall', 9.53, false],
        ['impact', 11.1, false],
      ]) {
        await tick(second - at)
        at = second
        const v = await view()
        pass.push({ point, ...v })
        assert.equal(v.mode, name)
        assert.ok(v.aimError < 1e-8, JSON.stringify(v))
        assertViewLight(v, 'torch')
        assert.ok(v.lens === (name === 'body' ? 1 : 0))
        if (point === 'crouch') assert.ok(v.low && v.eye[1] < 1.16)
        if (point === 'wall')
          assert.ok(v.clearance > 0 && v.clearance < 1 && v.wall > 0 && v.reachesWall, JSON.stringify(v))
        if (point === 'wall') assert.ok(v.foot[1] < -4.72 && Math.abs(v.foot[5]) < 0.001, JSON.stringify(v))
        if (point === 'impact') assert.ok(v.pressure > 0.5)
        if (shot) await snap('camera-' + name + '-' + point)
        if (point === 'turn') {
          await press('p', 0.2)
          await top('pause')
          await tick(1.2)
          assert.equal((await view()).frame, v.frame)
          await press('p', 0.05)
          at += 0.05
        }
      }
      if (name === 'classic') await tick(RUN_FRAMES / HZ - at + 0.75)
    }
    assert.deepEqual(
      passA.map((v) => v.frame),
      passB.map((v) => v.frame),
    )
    assert.deepEqual(
      passA.map((v) => v.foot),
      passB.map((v) => v.foot),
    )
    assert.ok(passA[0].fov === 61 && passB[0].fov === 74)
    assert.notDeepEqual(passA[0].orientation, passB[0].orientation)
    await tick(1.54)
    assert.equal(await read(() => qa.compare), null)
    assert.equal(await read(() => qa.demoVerified), false)
    assert.equal(await read(() => qa.readSlot()), null)
    await press('t', 0.6)
    assert.equal((await view()).mode, 'classic')
    await press('v', 0.08)
    assert.equal((await view()).mode, 'body')
    assert.equal((await view()).round, 0)
    await press('Space', 0.85)
    assert.equal(await read(() => qa.compare), null)
    const stable = await view()
    assertViewLight(stable, 'torch')
    assert.ok(stable.lampError < 0.01, JSON.stringify(stable))
    await page.keyboard.down('ControlRight')
    await tick(0.53)
    assert.ok((await view()).low)
    await page.keyboard.up('ControlRight')
    await tick(0.71)
    assert.equal((await view()).low, false)
    // A drag without pointer lock, then a fast move into a menu: no tail
    // from either mouse source may be replayed after the overlay closes.
    const before = await view()
    await page.mouse.move(745, 385)
    await page.mouse.down()
    await page.mouse.move(845, 335)
    await tick(0.25)
    await page.mouse.up()
    const after = await view()
    assert.ok(Math.abs(after.foot[2] - before.foot[2] + 0.34) < 0.001, JSON.stringify(after))
    assert.ok(Math.abs(after.foot[3] - before.foot[3] - 0.17) < 0.001)
    await page.mouse.down()
    await page.mouse.move(870, 335)
    await tick(0.004)
    await press('p', 0.1)
    await page.mouse.up()
    const paused = await view()
    await press('p', 0.45)
    assert.equal((await view()).foot[2], paused.foot[2])
    await hold('z', 0.8, 0.7)
    assert.ok(Math.abs((await view()).fov - 74) < 0.06)
    await press('v', 0.93)
    assert.equal((await view()).mode, 'classic')
    await press('c', 0.54)
    assert.ok((await view()).low)
    await press('c', 0.65)
    assert.equal((await view()).low, false)
    await press('p')
    await act('settings')
    await act('tab:body')
    await setting('camera', 'body')
    await setting('crouchKey', 'toggle')
    assert.equal(await read(() => qa.holdCrouch), false)
    await setting('crouchKey', 'auto')
    assert.equal(await read(() => qa.holdCrouch), true)
    await setting('motion', 0)
    await act('tab:optics')
    await setting('lens', 0)
    await act('back')
    await act('back', 1.1)
    await press('x', 0.12)
    const reduced = await view()
    assert.ok(
      reduced.pressure === 0 && reduced.lens === 0 && Math.abs(reduced.eye[1] - 1.58) < 1e-4,
      JSON.stringify(reduced),
    )
    await hold('w', 0.82)
    assert.ok((await view()).footsteps > reduced.footsteps)
    await press('p')
    await act('settings')
    await act('tab:body')
    await setting('motion', 1)
    await act('tab:optics')
    await setting('lens', 1)
    await act('back')
    await act('back')
    await demo('door')
    await use('door', 0.99)
    await page.mouse.move(743, 394)
    await page.mouse.down()
    await tick(0.32)
    await page.mouse.move(699, 394)
    await tick(0.35)
    const contact = await contactProjection(read, 'door')
    assert.ok(contact.error < 0.14, JSON.stringify(contact))
    await page.mouse.up()
    await tick(0.55)
    await demo('film')
    await use('movie', 1.6)
    assert.ok(
      await read(
        () =>
          qa.sequence.isPlaying &&
          !(qa.body.root.visible && qa.body.held.root.visible) &&
          qa.o.fx.lens.value === 0,
      ),
    )
    await press('Space', 0.82)
    const stop = await view()
    assert.equal(stop.lens, 1)
    assert.ok(Math.abs(stop.fov - 74) < 0.08 && stop.aimError < 1e-8)
    // Keep these inputs outside both timed replays. Use the same near wall
    // for all three tools so point lights also have a real surface to reach.
    await demo('walk')
    await place(-6.15, -2.86, Math.PI / 2, 0)
    const wallLights = []
    for (const [key, mode] of [
      ['', 'torch'],
      ['2', 'lantern'],
      ['3', 'lighter'],
    ]) {
      if (key) await page.keyboard.press(key)
      await readyLight(read, mode)
      let v = await view()
      // The spotlight can lag behind the turn to the wall.
      for (let i = 0; mode === 'torch' && v.lampError >= 0.01 && i < 30; i++) {
        await tick(1 / 60)
        v = await view()
      }
      assertViewLight(v, mode)
      assert.ok(
        v.wall > 0 &&
          v.wall < 0.36 &&
          Math.abs(v.depth - v.wall) < 0.01 &&
          v.near > 0.95 &&
          v.reachesWall &&
          v.sourceOffset > 0.01 &&
          v.emitter.every((x) => Math.abs(x) < 1),
        JSON.stringify(v),
      )
      if (mode === 'torch') assert.ok(v.lampError < 0.01, JSON.stringify(v))
      wallLights.push(v)
    }
    assert.deepEqual(errors, [])
    return {
      info,
      passA,
      passB,
      stable,
      wallLights,
      reduced,
      contact,
      dragRadians: after.foot[2] - before.foot[2],
      warnings,
    }
  } finally {
    await close()
  }
}
