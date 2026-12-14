// Tests share the same exposure even across settings changes. Return to
// the incoming metering state before exercising normal adaptation.
export async function lockLightExposure(d) {
  const initial = await d.read(() => {
    const meter = qa.o.pipeline.autoExposure
    if (!meter) return null
    const previous = meter.snapshot()
    meter.lock(1)
    return { locked: previous.locked, multiplier: previous.multiplier }
  })
  return async () => {
    if (initial)
      await d.read((previous) => {
        const meter = qa.o.pipeline.autoExposure
        if (previous.locked) meter.lock(previous.multiplier)
        else meter.unlock()
      }, initial)
  }
}

// Run in the QA page. The visible tool has its own physical emitter. The
// room light starts from a separate eye-relative mount, aims at the view
// target and may lag by a small angle as the player turns.
export function installLampProbe() {
  window.lampProbe = (mode) => {
    const {
      body,
      lab,
      o: { camera },
    } = qa
    const torch = mode === 'torch'
    const tool = body.tools[mode]
    const light = torch ? lab.flash.spot : lab.flame
    const p = camera.position.clone()
    if (torch) tool.localToWorld(p.set(0, 0, -0.17))
    else if (mode === 'lantern') body.wick.localToWorld(p.set(0, 0.024, 0))
    else body.fire.localToWorld(p.set(0, 0.021, 0))
    const anchor = body.emitter.distanceTo(p)
    const forward = camera.getWorldDirection(p.clone())
    const barrel = tool.getWorldDirection(p.clone()).negate()
    const axis = torch ? barrel.angleTo(p.clone().sub(tool.getWorldPosition(p.clone()))) : 0
    const forwardAngle = torch ? barrel.angleTo(forward) : 0
    const mount = lab.handLight.mount
    const source = light.getWorldPosition(p.clone())
    const offset = mount?.origin ? source.distanceTo(mount.origin) : 1
    const target = forward.multiplyScalar(mount?.distance ?? 1).add(camera.position)
    const aim = torch ? light.target.getWorldPosition(p.clone()).sub(source).angleTo(target.sub(source)) : 0
    p.project(camera)
    const onScreen = Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1
    return { onScreen, anchor, axis, forwardAngle, offset, aim }
  }
}

// Use the QA renderer directly so the model and the HUD cannot contaminate
// the wall signal. Only the root visibility changes during this render.
// Gameplay, lamp drivers and view coordinates are held at the same instant.
export function installLightView() {
  const scene = document.getElementById('scene')
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 180
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const vector = qa.o.camera.position.clone()
  window.beamFrame = (mode, format = 'image') => {
    const { o, body, lab, s } = qa,
      cam = o.camera,
      pipeline = o.pipeline
    if (s.kit.mode !== mode || !s.blackout || qa.top || qa.hidden || qa.threat.active || qa.view?.active)
      throw Error(
        'Uncontrolled light scene ' + JSON.stringify([s.kit.mode, mode, s.blackout, qa.top, qa.view?.kind]),
      )
    const light = mode === 'torch' ? lab.flash.spot : lab.flame
    // The spotlight has a translated rig, the point light sits in the
    // scene directly. Compare both in world coordinates.
    const pos = light.getWorldPosition(vector).toArray()
    const visible = body.root.visible
    try {
      body.root.visible = false
      qa.render(1 / 60, qa.now)
      ctx.drawImage(scene, 0, 0, 320, 180)
    } finally {
      body.root.visible = visible
    }
    if (light.getWorldPosition(vector).distanceTo(cam.position.clone().fromArray(pos)) > 1e-6)
      throw Error('Drawing the room changed the light transform')
    const exposure = pipeline.effectiveExposure ?? pipeline.uniforms.exposure.value
    const meter = pipeline.autoExposure?.snapshot()
    if (format !== 'auto' && meter && (!meter.locked || Math.abs(meter.multiplier - 1) > 1e-5 || meter.error))
      throw Error('Uncontrolled meter ' + JSON.stringify(meter))
    if (format !== 'auto' && (!Number.isFinite(exposure) || Math.abs(exposure - 1.14) > 1e-5))
      throw Error('Scene exposure changed ' + exposure)
    const model = body.emitter.toArray()
    const target = cam.getWorldDirection(vector)
    const mount = lab.handLight.mount
    const chosen = mode === 'torch' ? light.target.getWorldPosition(cam.position.clone()) : null
    const source = light.getWorldPosition(cam.position.clone())
    const blocked =
      mode !== 'none' &&
      lab.world.raycast(
        cam.position,
        source.clone().sub(cam.position).normalize(),
        Math.max(0.0001, source.distanceTo(cam.position) - 0.001),
        1,
      )
    const data = {
      eye: cam.position.toArray(),
      fov: cam.fov,
      dir: target.toArray(),
      pos,
      model,
      blocked,
      exposure,
      multiplier: meter?.multiplier,
      locked: meter?.locked,
      scale: body.clearance.scale,
      watts: mode === 'none' ? 0 : light.intensity,
      depth: mount?.origin ? mount.distance : null,
      origin: mount?.origin?.toArray() ?? null,
      axis: chosen ? chosen.sub(source).normalize().toArray() : null,
    }
    if (format === 'image') data.rgb = canvas.toDataURL('image/png').split(',')[1]
    else {
      const rgba = ctx.getImageData(148, 78, 24, 24).data
      let y = 0
      for (let i = 0; i < rgba.length; i += 4) y += 54 * rgba[i] + 183 * rgba[i + 1] + 19 * rgba[i + 2]
      data.y = +(y / (256 * 24 * 24)).toFixed(3)
    }
    return data
  }
}

// Same optical pose, physical tool moved and retracted. A second render
// after dropping half the carry scale catches brightness coupled to fit().
export async function perturbLamp(mode) {
  const {
      body,
      lab,
      s: { elapsed: now },
    } = qa,
    model = body.tools[mode],
    space = body.clearance
  const origin = model.position.clone(),
    scale = body.root.scale.clone()
  const clearance = space.scale
  const source = body.emitter.clone()
  const render = () => {
    lab.handLight.update(0, now, qa)
    return window.beamFrame(mode)
  }
  await new Promise(requestAnimationFrame)
  const before = render()
  try {
    model.position.x += 0.076
    model.position.y += 0.036
    body.root.scale.multiplyScalar(0.57)
    space.scale *= 0.57
    body.root.updateWorldMatrix(true, true)
    if (mode === 'torch') model.localToWorld(body.emitter.set(0, 0, -0.17))
    if (mode === 'lantern') body.wick.localToWorld(body.emitter.set(0, 0.024, 0))
    if (mode === 'lighter') body.fire.localToWorld(body.emitter.set(0, 0.021, 0))
    await new Promise(requestAnimationFrame)
    return [before, render()]
  } finally {
    model.position.copy(origin)
    space.scale = clearance
    body.root.scale.copy(scale)
    body.root.updateWorldMatrix(true, true)
    body.emitter.copy(source)
    lab.handLight.update(0, now, qa)
  }
}

// Synthetic camera clearance probe. Keep the player at the W stop and
// move the eye alone to 11 cm from the plaster. This placement is outside
// the walking envelope. Restore the view before accepting further input.
export async function pressureFrame(mode) {
  const {
    o: { camera },
    body,
    lab,
    s,
  } = qa
  const initial = camera.position.clone()
  if (initial.x > -6.15 || initial.x < -6.19) throw Error('Unexpected wall stop ' + initial.x)
  const motion = { forward: 0, right: 0, lookDx: 0, lookDy: 0, sprint: false, crouch: false, zoom: false }
  const update = () => {
    camera.updateMatrixWorld()
    for (let i = 0; i < 32; i++) {
      body.tick(1 / 60, s.elapsed, qa, motion)
      lab.handLight.update(1 / 60, s.elapsed, qa)
    }
  }
  try {
    camera.position.x = -6.39
    update()
    await new Promise(requestAnimationFrame)
    return window.beamFrame(mode)
  } finally {
    camera.position.copy(initial)
    update()
  }
}
