// Run from the template directory after build:qa. Only the QA build exposes
// the live Game object. Serve to a USB-connected phone via adb reverse.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'

async function measure() {
  const report = (info) => fetch('/sample', { method: 'POST', body: JSON.stringify(info) })
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  let errors = 0
  const error = console.error
  console.error = (...args) => {
    if (++errors < 4) report({ error: args.join(' ').slice(0, 512) })
    error(...args)
  }
  while (!document.body.dataset.ready) await sleep(250)
  const g = window.qa
  if (document.body.dataset.ready !== 'true' || !g?.o.fast) throw Error('Android WebGPU required')
  const { engine, fast, pipeline } = g.o
  const { device, context } = fast
  g.start(true)
  g.settings.quality = 'medium'
  g.settings.graphics = {}
  g.settings.showPerformance = true
  g.applySettings()
  await report({ ready: true, message: 'Tap the game to enter fullscreen' })
  while (!document.fullscreenElement || innerWidth < innerHeight) await sleep(200)
  const lock = await navigator.wakeLock?.request('screen').catch(() => null)
  const width = pipeline.renderWidth,
    height = pipeline.renderHeight
  const check = () => {
    if (
      document.hidden ||
      !document.fullscreenElement ||
      g.top ||
      errors ||
      width !== engine.canvas.width ||
      height !== engine.canvas.height
    )
      throw Error('Interrupted run or rendering failure')
  }
  const move = g.input.move.bind(g.input)
  let origin = g.now
  g.input.move = (out) => {
    const t = g.now - origin
    out.x = 0.38 * Math.cos(t * 1.4)
    out.y = 0.32 * Math.cos(t * 1.7)
    g.fp.state.yaw = 1.08 * Math.sin(t * 0.7)
    return out
  }
  const reset = () => {
    g.place({ x: 0.28, z: 3.35, yaw: 0, pitch: -0.04 })
    origin = g.now
  }
  const describe = () => ({ width, height, mode: g.s.kit.mode, fast: !!g.o.fast, errors })
  const samples = []
  const record = (now) => {
    samples.push(now)
  }
  const frame = g.render.bind(g)
  try {
    reset()
    await sleep(4000)
    check()
    g.render = (dt, t) => {
      frame(dt, t)
      record(performance.now())
    }
    for (const mode of ['none', 'torch']) {
      if (g.s.kit.mode !== mode) g.equip(mode)
      reset()
      await sleep(3000)
      check()
      samples.length = 0
      await report({ ...describe(), test: 'display-start' })
      await sleep(30000)
      check()
      const n = samples.length - 1
      const deltas = samples
        .slice(1)
        .map((t, i) => t - samples[i])
        .sort((a, b) => a - b)
      await report({
        ...describe(),
        test: 'display',
        n,
        fps: (1000 * n) / (samples[n] - samples[0]),
        p50: deltas[Math.floor(n * 0.5)],
        p99: deltas[Math.floor(n * 0.99)],
        max: deltas[n - 1],
        draws: engine.stats.draws,
        triangles: engine.stats.tris,
      })
    }
    // Separate throughput run. Use identical full-size colour and depth buffers,
    // advance the whole simulation and wait for the GPU before counting a batch.
    g.render = frame
    engine.stop()
    await device.queue.onSubmittedWorkDone()
    const target = device.createTexture({
      format: fast.format,
      size: [width, height],
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    })
    try {
      fast.context = { getCurrentTexture: () => target }
      reset()
      let n = 0
      const start = performance.now()
      while (performance.now() - start < 15000) {
        check()
        for (let i = 0; i < 8; i++) engine.step(1 / 120)
        await device.queue.onSubmittedWorkDone()
        n += 8
      }
      const seconds = (performance.now() - start) / 1000
      await report({ ...describe(), test: 'offscreen', n, seconds, fps: n / seconds })
    } finally {
      fast.context = context
      target.destroy()
      engine.start()
    }
  } finally {
    g.input.move = move
    g.render = frame
    await lock?.release()
  }
}

const html = readFileSync('build/qa.html', 'utf8')
const script =
  '(' + measure + ')().catch(e=>fetch("/sample",{method:"POST",body:JSON.stringify({failure:String(e)})}))'
const page = html.replace('</body>', () => '<script>' + script + '</script></body>')
createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/sample') {
    let data = ''
    req.on('data', (part) => {
      if (data.length < 2048) data += part
    })
    req.on('end', () => {
      try {
        console.log(new Date().toISOString(), JSON.stringify(JSON.parse(data)))
      } catch {
        res.writeHead(400).end()
        return
      }
      res.end()
    })
  } else if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(page)
  } else res.writeHead(404).end()
}).listen(18767, '127.0.0.1', () => console.log('http://127.0.0.1:18767/'))
