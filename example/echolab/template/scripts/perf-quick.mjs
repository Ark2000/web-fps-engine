// Quick performance check, about 5 seconds of measurement.
//
//   npm run perf            all four quality tiers with the flashlight on
//   npm run perf -- --light both tiers, with and without the flashlight
//   npm run perf -- --strict exit with code 1 when any issue is found
//   npm run perf -- --gl     WebGL backend instead of WebGPU
//
// Reports frame rate, median and p95 frame time, the freeze when switching
// into each setting, and resource growth after returning to the first one.
// Use it after every change. The long benchmark (scripts/performance.mjs) is
// only for comparing two versions within a few percent on an idle machine.
import { execFileSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openLab } from './driver.mjs'
import { engineDir } from './distribution.mjs'

// Rebuild the diagnostic page only when the game or engine changed since it was built.
const newest = (dir) => {
  let t = 0
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs)
  }
  return t
}
const built = (() => {
  try {
    return statSync('build/qa.html').mtimeMs
  } catch {
    return 0
  }
})()
if (built < Math.max(newest('src'), newest(join(engineDir(), 'dist'))))
  execFileSync(process.execPath, ['scripts/build.mjs', '--qa'], { stdio: 'inherit' })

const argv = new Set(process.argv.slice(2))
const wall = Date.now()
const { start, read, close, errors } = await openLab({ gl: argv.has('--gl'), screenshot: false, log: false })
let report
try {
  const info = await start()
  report = await read(async (light) => {
    const g = window.qa
    g.start(true)
    g.o.engine.start()
    const setting = (tier, mode) => ({
      name: tier + (light ? '-' + mode : ''),
      apply: async () => {
        g.settings.quality = tier
        g.applySettings()
        if (g.s.kit.mode !== mode) g.equip(mode)
        if (g.o.prepareFast && !g.o.fast && g.profile.direct) await g.o.prepareFast()
      },
    })
    const tiers = ['ultra', 'high', 'medium', 'low']
    const scenarios = light
      ? ['high', 'medium'].flatMap((t) => [setting(t, 'none'), setting(t, 'torch')])
      : tiers.map((t) => setting(t, 'torch'))
    const r = await window.wfePerf.quickPerf(scenarios, {
      sampleMs: light ? 900 : 1000,
      renderer: g.o.engine.renderer,
      stats: g.o.engine.stats,
    })
    return { ...r, text: window.wfePerf.formatPerf(r) }
  }, argv.has('--light'))
  report.backend = info.backend
  report.browser = info.browser
} finally {
  await close()
}
console.log(`EchoLab quick performance (${report.backend})`)
console.log(report.text)
console.log(`Total including browser start: ${((Date.now() - wall) / 1000).toFixed(1)} s`)
if (errors.length) console.log('Console errors:\n' + errors.join('\n'))
delete report.text
await writeFile('reports/perf-quick.json', JSON.stringify(report, null, 2) + '\n')
if (argv.has('--strict') && (report.issues.length || errors.length)) process.exit(1)
