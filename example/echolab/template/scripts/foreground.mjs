import assert from 'node:assert/strict'
import sharp from 'sharp'
import { MASK_SIGHT } from 'web-fps-engine'

// Installed only on the diagnostic page. Walk hidden branches too: hiding
// a sleeve while leaving its geometry on the camera is a regression.
export function installForegroundAudit() {
  const g = window.qa,
    b = g.body
  const old = ['left', 'right', 'lArm', 'rArm', 'lWrist', 'rWrist', 'syncGrip']
  const tools = ['torch', 'lantern', 'lighter'].map((id) => b.tools[id])
  const stats = (window.foregroundStats = { frames: 0, visibleFrames: 0 })
  const contact = g.contact
  window.contacts = []
  g.contact = function (id, ...args) {
    window.contacts.push(id)
    return contact.call(this, id, ...args)
  }
  window.auditForeground = () => {
    const stale = old.filter((k) => k in b)
    let extra = 0,
      visible = 0,
      attached = 0
    function visit(o, shown, tool) {
      if (tools.includes(o)) {
        tool = o
        attached++
      }
      shown = shown && o.visible
      if (o.isMesh || o.isSprite || o.isLine || o.isPoints) {
        if (!tool) extra++
        if (shown) visible++
      }
      for (const child of o.children) visit(child, shown, tool)
    }
    visit(g.o.camera, true, null)
    if (stale.length || extra || attached !== tools.length)
      throw Error(
        'Unexpected first-person geometry ' +
          JSON.stringify({ stale, extra, attached, top: g.top, demo: g.demo }),
      )
    stats.frames++
    if (visible) stats.visibleFrames++
  }
}

// Frozen time, same lighting, same HUD. Removing the tools individually
// must give the same pixels as removing the complete foreground hierarchy.
export async function foregroundPixels(page, label, original) {
  const draw = async (mode) => {
    await page.evaluate((mode) => {
      const b = qa.body
      const nodes = mode === 'tools' ? Object.values(b.tools) : mode === 'all' ? [b.root] : []
      const original = nodes.map((o) => o.visible)
      try {
        nodes.forEach((o) => (o.visible = false))
        qa.render(1 / 60, qa.now)
      } finally {
        nodes.forEach((o, i) => (o.visible = original[i]))
      }
    }, mode)
    return sharp(await page.screenshot({ timeout: 25000 }))
      .removeAlpha()
      .raw()
      .toBuffer()
  }
  // Own only a lock acquired here. Older fixed-exposure builds have no meter.
  const before = await page.evaluate(() => {
    const meter = qa.o.pipeline.autoExposure
    const state = meter?.snapshot()
    const owned = !!(state?.enabled && !state.locked && !state.paused)
    if (owned) meter.lock()
    return {
      time: qa.now,
      multiplier: state?.multiplier,
      effective: qa.o.pipeline.effectiveExposure,
      owned,
      locked: state?.locked,
      paused: state?.paused,
      enabled: state?.enabled,
    }
  })
  const verify = async (restored = false) => {
    const [time, state, effective] = await page.evaluate(() => [
      qa.now,
      qa.o.pipeline.autoExposure?.snapshot(),
      qa.o.pipeline.effectiveExposure,
    ])
    assert.equal(time, before.time, label + ' simulation time drift')
    assert.equal(effective, before.effective, label + ' effective exposure drift')
    assert.equal(state?.multiplier, before.multiplier, label + ' exposure drift')
    assert.equal(state?.locked, !restored && before.owned ? true : before.locked, label + ' exposure lock')
    assert.equal(state?.enabled, before.enabled, label + ' exposure enabled')
    assert.equal(state?.paused, before.paused, label + ' exposure pause')
  }
  let bare, room
  try {
    if (typeof original === 'function') original = await original()
    await verify()
    bare = await draw('tools')
    await verify()
    room = await draw('all')
    await verify()
  } finally {
    await page.evaluate((owned) => {
      try {
        qa.render(1 / 60, qa.now)
      } finally {
        if (owned) qa.o.pipeline.autoExposure.unlock()
      }
    }, before.owned)
    await verify(true)
  }
  assert.equal(bare.length, room.length)
  const visible = original ? await sharp(original).removeAlpha().raw().toBuffer() : null
  let toolPixels = 0,
    changed = 0
  for (let i = 0; i < bare.length; i += 3) {
    if (
      visible &&
      Math.max(
        Math.abs(visible[i] - bare[i]),
        Math.abs(visible[i + 1] - bare[i + 1]),
        Math.abs(visible[i + 2] - bare[i + 2]),
      ) > 12
    )
      toolPixels++
    if (
      Math.max(
        Math.abs(bare[i] - room[i]),
        Math.abs(bare[i + 1] - room[i + 1]),
        Math.abs(bare[i + 2] - room[i + 2]),
      ) > 12
    )
      changed++
  }
  const fraction = changed / (bare.length / 3)
  assert.ok(fraction < 0.0006, label + ' residual foreground pixels ' + changed + ' (' + fraction + ')')
  if (['light-torch', 'light-lantern', 'light-lighter', 'camera-portrait'].includes(label))
    assert.ok(toolPixels > 80, label + ' missing rendered tool (' + toolPixels + ' pixels)')
  return {
    label,
    changed,
    fraction,
    multiplier: before.multiplier,
    lockAcquired: before.owned,
    lockedAfter: before.locked,
    paused: before.paused,
    enabled: before.enabled,
    effective: before.effective,
    toolPixels: visible ? toolPixels : undefined,
  }
}

// Derive an independent anchor from the moving scene nodes. The wheel
// rotates, but the contact stays on its rim in the door's coordinate frame.
export async function contactProjection(read, expected) {
  const sample = await read((mask) => {
    const { body, drag, lab, o, dir } = qa
    if (!drag) return null
    const c = o.camera,
      v = lab.live,
      target = body.worldTarget.clone()
    const project = (p) => p.clone().project(c)
    const anchor = v.drawer.localToWorld(dir.clone().set(0, 0.022, 0.105))
    if (drag.isDoor) {
      const wheel = v.wheel.getWorldPosition(dir.clone())
      const pull = v.door.localToWorld(dir.clone().set(1.432, 1.165, 0.229))
      const t = drag.grip.transfer
      anchor.copy(wheel).add(dir.clone().set(0.267 * Math.cos(-0.468), 0.267 * Math.sin(-0.468), 0.013))
      anchor.lerp(pull, t * t * (3 - 2 * t))
      anchor.x = Math.max(-1.259, Math.min(1.63, anchor.x))
    }
    const hit = project(drag.contact),
      point = project(target),
      object = project(anchor)
    const ray = point.clone().setZ(0.5).unproject(c).sub(c.position).normalize()
    const range = c.position.distanceTo(target)
    const onRay = c.position.clone().addScaledVector(ray, range)
    return {
      id: drag.id,
      hit: hit.toArray(),
      target: point.toArray(),
      object: object.toArray(),
      error: Math.hypot(hit.x - point.x, hit.y - point.y),
      projectionError: Math.hypot(object.x - point.x, object.y - point.y),
      worldError: target.distanceTo(anchor),
      rayError: onRay.distanceTo(drag.contact),
      clear: lab.world.lineOfSight(c.position, target, mask, 0.12),
      range,
    }
  }, MASK_SIGHT)
  const detail = JSON.stringify(sample)
  assert.equal(sample?.id, expected, detail)
  assert.ok(sample.error < 0.14 && sample.projectionError < 0.14, detail)
  assert.ok(sample.worldError < 0.035 && sample.rayError < 0.035 && sample.clear, detail)
  assert.ok(sample.range > 0.1 && sample.range < 2.77 && sample.target.every((x) => Math.abs(x) <= 1), detail)
  return sample
}
