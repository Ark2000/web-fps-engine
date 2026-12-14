const fs = require('fs')
const trace = (...args) => fs.writeSync(2, args.join(' ') + '\n')
process.on('uncaughtException', (err) => {
  trace(err.stack)
  setTimeout(() => process.exit(1), 1500)
})
process.on('unhandledRejection', (err) => {
  trace(err?.stack || err)
})
trace('boot', process.cwd(), process.version)
const bridge = { exports: {} }
process.dlopen(bridge, process.env.ECHO_LIB + '/libecho.so')
const api = bridge.exports
trace('bridge ready', api.poll().length)
const canvas = require(__dirname + '/canvas.cjs')
trace('Skia', canvas.createCanvas(32, 32).data().length)
const platform = require('./platform.cjs')
const poll = () => {
  const b = api.poll()
  return new Float32Array(b.buffer, b.byteOffset, b.length / 4)
}
async function start() {
  const [width, height] = poll()
  if (!width || !height) return setTimeout(start, 60)
  const h = 432,
    w = Math.round((width * h) / height)
  const p = platform.setup(canvas, w, h, api)
  const lab = await import(require('url').pathToFileURL(__dirname + '/lab.mjs').href)
  const g = await lab.createLab(p)
  trace('Lab ready', g.top, w, h, g.settings.quality)
  const renderer = api.draw ? require('./renderer.cjs')(api, canvas, lab, g, p) : null
  let last = performance.now(),
    since = last,
    n = 0
  function tick() {
    const ev = poll()
    for (let j = 4; j < ev.length; j += 4)
      if (ev[j] === 6)
        g.importFile({
          size: fs.statSync('import.json').size,
          text: () => fs.promises.readFile('import.json', 'utf8'),
        })
      else p.handle(ev[j], ev[j + 1], (ev[j + 2] * w) / (ev[0] || width), (ev[j + 3] * h) / (ev[1] || height))
    if (!ev[2] || !ev[0]) return setTimeout(tick, 50)
    const t = performance.now(),
      dt = Math.min(0.08, (t - last) / 1000)
    last = t
    if (t - since > 1000) {
      const fps = Math.round((n * 1000) / (t - since))
      g.ui.performanceText =
        'Vulkan  ' + fps + ' FPS  ' + g.o.pipeline.renderWidth + '×' + g.o.pipeline.renderHeight
      if (n < 60 || g.settings.showPerformance)
        trace('frame', g.top || 'play', g.ui.performanceText, g.settings.quality)
      n = 0
      since = t
    }
    g.frame(dt, g.now + dt)
    platform.audio(api)
    renderer?.(ev)
    n++
    if (renderer && !g.top) setImmediate(tick)
    else setTimeout(tick, renderer && lab.fixtures.has(g.top) ? 1 : 20)
  }
  tick()
}
start().catch((e) => {
  trace('startup', e.stack)
  api.action(4)
})
