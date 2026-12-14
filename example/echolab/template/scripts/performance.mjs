import { openLab } from './driver.mjs'
export async function performanceTest({ gl = false, width = 1440, height = 810 } = {}) {
  const { page, start, close, errors, read } = await openLab({ gl, width, height })
  try {
    const info = await start()
    await read(() => {
      qa.start(true)
      qa.o.engine.start()
    })
    await page.waitForFunction(() => qa.s.elapsed > 1.4, null, { timeout: 45000 })
    const record = {}
    for (const quality of ['ultra', 'high', 'medium', 'low']) {
      for (const light of ['none', 'torch']) {
        const key = quality + '-' + light
        await read(
          ([mode, tier]) => {
            const g = window.qa
            g.settings.quality = tier
            g.applySettings()
            if (g.s.kit.mode !== mode) g.equip(mode)
          },
          [light, quality],
        )
        await page.waitForTimeout(1485)
        const data = await read(
          () =>
            new Promise((resolve) => {
              const begin = performance.now()
              let prev = begin,
                steps = []
              function readStats() {
                const t = performance.now()
                steps.push(t - prev)
                prev = t
                if (t - begin < 2420) {
                  requestAnimationFrame(readStats)
                  return
                }
                steps.sort((a, b) => a - b)
                const r = qa.o.engine.renderer
                const p = qa.o.pipeline
                resolve({
                  viewport: [p.renderWidth, p.renderHeight],
                  realFrames: steps.length,
                  wallMs: Math.round(t - begin),
                  fps: +((steps.length * 1000) / (t - begin)).toFixed(1),
                  p95: +steps[Math.floor(0.95 * steps.length)].toFixed(2),
                  engine: qa.o.engine.stats.snapshot(steps.length),
                  draw: r.info.render.drawCalls,
                  triangles: r.info.render.triangles,
                  meshes: r.info.memory.geometries,
                  textures: r.info.memory.textures,
                })
              }
              requestAnimationFrame(readStats)
            }),
        )
        console.log(
          key,
          data.viewport,
          data.fps,
          'fps',
          data.p95,
          'ms p95',
          data.engine.draws,
          data.engine.tris,
          'tris',
          data.engine.cpuAvg.toFixed(2),
          'ms CPU',
          data.meshes,
          data.textures,
        )
        record[key] = data
      }
    }
    if (errors.length) throw new Error(errors.join('\n'))
    return { info, record }
  } finally {
    await close()
  }
}
if (process.argv[1]?.endsWith('performance.mjs')) {
  const data = await performanceTest({ gl: process.argv.includes('--gl') })
  const { writeFile } = await import('node:fs/promises')
  await writeFile('reports/performance-' + data.info.backend + '.json', JSON.stringify(data, null, 2))
}
