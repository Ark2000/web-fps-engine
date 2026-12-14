import assert from 'node:assert/strict'
import { address, launch } from './chrome.mjs'

// Exercise the Android profile and both renderer paths on a desktop browser.
// Only device measurements can assess sustained frame pacing or thermal limits.
const browser = await launch()
try {
  for (const backend of ['webgpu', 'webgl2']) {
    const page = await browser.newPage({
      viewport: { width: 873, height: 393 },
      deviceScaleFactor: 2.75,
      hasTouch: true,
      isMobile: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/127.0.0.0 Mobile Safari/537.36',
    })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /GPUValidationError|shader error/i.test(msg.text()))
        errors.push(msg.text().slice(0, 500))
    })
    await page.goto(address() + (backend === 'webgl2' ? '?backend=gl' : ''))
    await page.waitForFunction(() => document.body.dataset.ready, undefined, { timeout: 90000 })
    assert.equal(await page.evaluate(() => document.body.dataset.ready), 'true')
    assert.equal(await page.evaluate(() => document.body.dataset.backend), backend)
    assert.equal(await page.evaluate(() => !!window.qa.o.fast), backend === 'webgpu')
    await page.evaluate(() => window.qa.start(true))
    await page.waitForFunction(() => window.qa.ui.performanceText?.includes('P99'), undefined, {
      timeout: 120000,
    })
    const report = await page.evaluate(async () => {
      const g = window.qa
      const stats = { ...g.o.engine.stats.snapshot(100) }
      const hud = g.ui.performanceText
      const modes = []
      const details = []
      for (const quality of ['medium', 'low', 'high', 'ultra', 'medium']) {
        g.settings.quality = quality
        g.applySettings()
        g.render(1 / 120, g.now)
        await g.o.engine.renderer.backend.device?.queue.onSubmittedWorkDone()
        modes.push([g.o.pipeline.renderWidth, g.o.pipeline.renderHeight, g.lab.floor.reflection.enabled])
        let bumps = 0
        g.o.scene.traverse((node) => {
          if (node.material?.bumpMap) bumps++
        })
        details.push([g.o.engine.tier.name, g.ui.surface.dpr, bumps])
      }
      return { stats, modes, details, hud }
    })
    console.log(backend, report)
    assert.deepEqual(report.modes, [
      [2400, 1080, false],
      [1600, 720, false],
      [2236, 1007, true],
      [2400, 1080, true],
      [2400, 1080, false],
    ])
    const bumps = report.details[0][2]
    assert.ok(bumps > 0)
    assert.deepEqual(
      report.details,
      ['low', 'low', 'high', 'high', 'low'].map((name) => [name, name === 'high' ? 2.5 : 1.5, bumps]),
    )
    assert.ok(report.hud.startsWith(backend.toUpperCase()))
    const changes = await page.evaluate(() => {
      const g = window.qa
      g.open('settings')
      const command = (key, value) => g.ui.command({ id: 'graphics:' + key, value })
      command('mirror', true)
      command('scale', 0.75)
      command('grain', 0.35)
      const saved = g.store.settings.load().graphics
      const active = [
        g.profile.direct,
        g.lab.floor.reflection.enabled,
        g.profile.bloom,
        g.o.pipeline.renderWidth,
      ]
      g.ui.command({ id: 'act:resetPicture' })
      return { saved, active, reset: g.profile.direct }
    })
    assert.deepEqual(changes, {
      saved: { mirror: true, scale: 0.75, grain: 0.35 },
      active: [false, true, false, 1800],
      reset: true,
    })
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
}
