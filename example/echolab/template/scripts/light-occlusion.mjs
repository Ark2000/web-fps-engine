import assert from 'node:assert/strict'
import { decode, sample, round } from './light-pixels.mjs'

// Freeze on the real pause page and check the resources and light drivers,
// then re-enter the scene. This path uses keyboard controls throughout.
export async function pauseTool(d, mode, expect) {
  const { read, press, top, tick } = d
  const state = () =>
    read(() => ({
      mode: qa.s.kit.mode,
      model: qa.body.active,
      battery: qa.s.kit.battery,
      fuel: qa.s.kit.fuel,
      beam: qa.lab.flash.spot.intensity,
      flame: qa.lab.flame.intensity,
    }))
  const before = await state()
  assert.equal(before.mode, mode)
  await press('p', 0.22)
  await top('pause')
  await tick(2)
  const paused = await state()
  assert.deepEqual(paused, before, 'Pause changed ' + mode)
  await press('p', 0.6)
  await top(null)
  const resumed = await state()
  assert.equal(resumed.mode, mode)
  assert.equal(resumed.model, mode)
  expect(
    mode === 'torch' ? resumed.beam > 0 && !resumed.flame : !resumed.beam && resumed.flame > 0,
    'Resume lost ' + mode + ' ' + JSON.stringify(resumed),
  )
  return { before, paused, resumed }
}

// Diagnostic render only. Keep the source and player on the lab side, move
// the observer behind the door and measure direct light on a diffuse card.
// Opening the actual door mesh is the positive control for every light.
export async function doorShadow(d, modes, save, expect) {
  const { read, press, place, tick, page } = d
  const report = {}
  await place(0.2, -4.29, 0, 0)
  const settings = await read(() => {
    const { quality, grain } = qa.settings
    qa.settings.quality = 'high'
    qa.settings.grain = 0
    qa.applySettings()
    return { quality, grain }
  })
  try {
    for (const [i, mode] of modes.entries()) {
      if (i) await press(String(i), 0.74)
      await tick(0.42)
      assert.equal((await d.state()).kit.mode, mode)
      const row = (report[mode] = {})
      for (const side of ['closed', 'open']) {
        await read((open) => {
          const { lab, body, o } = qa
          const c = o.camera,
            door = lab.live.door
          let card
          lab.static.traverse((m) => {
            if (!card && m.geometry?.type === 'PlaneGeometry' && m.material?.isMeshStandardMaterial)
              card = m.clone()
          })
          if (!card) throw Error('No diffuse reference geometry')
          const material = (card.material = card.material.clone())
          material.color.setHex(0xd0d0d0)
          material.map = material.bumpMap = material.roughnessMap = material.emissiveMap = null
          material.emissiveIntensity = 0
          material.roughness = 0.96
          material.metalness = 0
          material.transparent = false
          material.opacity = 1
          card.matrixAutoUpdate = true
          card.visible = true
          card.receiveShadow = true
          card.castShadow = false
          card.position.set(0.2, 1.58, -6.24)
          card.rotation.set(0, 0, 0)
          card.scale.set(0.65, 0.52, 1)
          const pos = c.position.clone(),
            orientation = c.quaternion.clone(),
            visible = body.root.visible,
            x = door.position.x
          const beam = o.fx.beam.value
          lab.scene.add(card)
          try {
            c.position.set(0.2, 1.58, -5.62)
            c.rotation.set(0, 0, 0)
            c.updateMatrixWorld()
            body.root.visible = false
            door.position.x = open ? -2.586 : 0.2
            lab.flash.spot.shadow.needsUpdate = lab.flame.shadow.needsUpdate = true
            o.fx.beam.value = 0
            o.pipeline.render(1 / 60, qa.now)
          } finally {
            c.position.copy(pos)
            c.quaternion.copy(orientation)
            c.updateMatrixWorld()
            body.root.visible = visible
            door.position.x = x
            o.fx.beam.value = beam
            lab.scene.remove(card)
            material.dispose()
          }
        }, side === 'open')
        const png = await page.screenshot({ timeout: 25000 })
        await save('probe-' + mode + '-' + side + '.png', png)
        row[side] = sample(await decode(png), [450, 245, 60, 50]).y
      }
      if (i) {
        row.closedGain = round(row.closed - report.none.closed)
        row.openGain = round(row.open - report.none.open)
        expect(Math.abs(row.closedGain) < 3, mode + ' leaks through closed door ' + row.closedGain)
        expect(row.openGain > 10, mode + ' did not reach open door ' + row.openGain)
      }
    }
    await press('f', 0.66)
    return report
  } finally {
    await read((settings) => {
      Object.assign(qa.settings, settings)
      qa.applySettings()
    }, settings)
  }
}
