import assert from 'node:assert/strict'
import sharp from 'sharp'
import { openLab } from './driver.mjs'

// Keep the original cropped view and a 204 x 203 image-space patch under
// the left cabinets. Lighting the floor through the doorway is intentional.
// Exposure and animation are frozen so that only the duty lamp can change.
export async function dutyLight({ gl = false } = {}) {
  const d = await openLab({ gl, width: 1438, height: 1104 })
  const { page, read } = d
  try {
    const info = await d.start()
    const sources = await read(() => {
      const g = qa,
        o = g.o,
        c = o.camera
      Object.assign(g.settings, {
        pointer: false,
        autoExposure: false,
        brightness: 1.55,
        grain: 0,
        film: false,
        motion: 0,
      })
      g.applySettings()
      g.start(true)
      for (let i = 0; i < 45; i++) g.frame(1 / 60, g.now + 1 / 60)
      g.ui.surface.canvas.style.visibility = 'hidden'
      c.position.set(4.427, 1.182, 0.565)
      c.rotation.set(-0.10012, Math.PI - 0.53547, 0, 'YXZ')
      c.fov = (2 * Math.atan(552 / 970.6) * 180) / Math.PI
      c.setViewOffset(1438, 1104, 139, -15, 1438, 1104)
      c.updateProjectionMatrix()
      o.fx.lens.value = 0
      g.lab.motes.mesh.visible = g.lab.sparks.mesh.visible = false
      const actor = g.threat.model.root
      actor.visible = true
      actor.position.set(-0.48, 0, 3.07)
      actor.rotation.y = 2
      return { duty: g.lab.duty.intensity, wet: g.lab.floor.strength.value }
    })
    assert.ok(sources.duty > 0 && sources.wet > 0)
    const samples = {}
    for (const mode of ['on', 'off', 'dry', 'dryOff', 'inside', 'insideOff', 'open', 'openOff']) {
      await read(
        async ({ mode, sources }) => {
          const g = qa,
            o = g.o,
            c = o.camera,
            l = g.lab
          if (mode === 'inside') {
            c.clearViewOffset()
            c.position.set(-0.56, 1.42, 5.17)
            c.rotation.set(-0.206, Math.PI + 0.339, 0, 'YXZ')
            g.threat.model.root.visible = false
          }
          if (mode === 'open') {
            c.position.set(0, 1.27, 2.11)
            c.rotation.set(-0.31, Math.PI, 0, 'YXZ')
          }
          c.updateMatrixWorld(true)
          l.duty.intensity = mode.toLowerCase().endsWith('off') ? 0 : sources.duty
          l.floor.strength.value = mode.startsWith('dry') ? 0 : sources.wet
          o.cameraLight(l.flash)
          l.floor.render(o, true)
          o.pipeline.render(0, 1)
          await o.engine.renderer.backend.device?.queue.onSubmittedWorkDone()
        },
        { mode, sources },
      )
      const path = 'reports/duty-' + (gl ? 'gl-' : 'gpu-') + mode + '.png'
      samples[mode] = await sharp(await page.screenshot({ path, timeout: 25000 }))
        .removeAlpha()
        .raw()
        .toBuffer()
    }
    function compare(a, b, x, y, w, h) {
      const left = samples[a],
        right = samples[b]
      let sum = 0,
        max = 0,
        changed = 0,
        significant = 0
      for (let j = y; j < y + h; j++)
        for (let i = x; i < x + w; i++) {
          const k = (j * 1438 + i) * 3
          const delta =
            Math.abs(left[k] - right[k]) +
            Math.abs(left[k + 1] - right[k + 1]) +
            Math.abs(left[k + 2] - right[k + 2])
          if (delta > 0) changed++
          if (delta > 3) significant++
          sum += delta
          max = Math.max(max, delta)
        }
      return { rect: [x, y, w, h], total: w * h, changed, significant, max, sum }
    }
    const cabinet = compare('on', 'off', 395, 724, 204, 203)
    const noMirror = compare('dry', 'dryOff', 395, 724, 204, 203)
    const room = compare('inside', 'insideOff', 230, 180, 980, 800)
    const through = compare('open', 'openOff', 404, 686, 530, 310)
    const mirror = compare('on', 'dry', 770, 682, 350, 324)
    assert.deepEqual(d.errors, [])
    assert.equal(cabinet.changed, 0, 'Duty lamp leaked under the cabinet')
    assert.equal(noMirror.changed, 0, 'Direct specular crossed the archive wall')
    assert.ok(room.significant > 180000, 'Desk lamp was lost inside the room')
    assert.ok(through.significant > 30000, 'Doorway was sealed')
    assert.ok(mirror.significant > 5000, 'Wet floor reflection disappeared')
    return { backend: info.backend, sources, cabinet, noMirror, room, through, mirror }
  } finally {
    await d.close()
  }
}
