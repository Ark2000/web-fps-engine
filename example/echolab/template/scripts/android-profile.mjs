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
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(address() + (backend === 'webgl2' ? '?backend=gl' : ''))
    await page.waitForFunction(() => document.body.dataset.ready, undefined, { timeout: 90000 })
    assert.equal(await page.evaluate(() => document.body.dataset.ready), 'true')
    assert.equal(await page.evaluate(() => document.body.dataset.backend), backend)
    await page.evaluate(() => window.qa.start(true))
    await page.waitForFunction(() => window.qa.ui.performanceText?.includes('P99'), undefined, { timeout: 120000 })
    const report = await page.evaluate(() => {
      const g = window.qa
      const stats = { ...g.o.engine.stats.snapshot(100) }
      const modes = ['auto', 'low', 'medium', 'high'].map(quality => {
        g.settings.quality = quality
        g.applySettings()
        return [g.o.pipeline.renderWidth, g.o.pipeline.renderHeight, g.lab.floor.reflection.enabled]
      })
      return { stats, modes, hud: g.ui.performanceText }
    })
    console.log(backend, report)
    assert.deepEqual(report.modes, [
      [2400, 1080, false], [1600, 720, false], [2040, 918, false], [2400, 1080, true],
    ])
    assert.ok(report.hud.startsWith(backend.toUpperCase()))
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
}
