import {
  Client,
  openDevice,
  PageWorker,
  prepare,
  measure,
  thermal,
  SOAK_SECONDS,
  SAMPLE_RATE,
  THRESHOLDS,
  Replay,
  type Profile,
  type Report,
} from './app'
import type { Host, Run } from './benchmark'
import type { Sink } from './audio'

declare const PAGE_WORKER: string
declare const IDENTITY: { fingerprint: string; locked: boolean; revision: string | null; engine: string }
declare const BUILD: string
const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = get<HTMLCanvasElement>('world')
const splash = get('splash'),
  control = get('controls'),
  actions = get('actions')
const params = new URLSearchParams(location.search)
const test = params.has('qa')
const touch = matchMedia('(pointer: coarse)').matches
const profile = (params.get('profile') ?? (touch || params.has('thermal') ? 'mobile' : 'webCompatible')) as Profile
const next = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
const machine = params.get('machine') ?? navigator.userAgent
let sound: AudioContext | undefined

function audio(): Sink {
  sound ??= new AudioContext({ sampleRate: SAMPLE_RATE })
  const ctx = sound
  void ctx.resume()
  let time = ctx.currentTime
  const bus = ctx.createGain()
  bus.connect(ctx.destination)
  return {
    ready: () => ctx.state === 'running' && time - ctx.currentTime < 0.1,
    submit(block) {
      const buffer = ctx.createBuffer(2, block.length / 2, SAMPLE_RATE)
      const left = buffer.getChannelData(0),
        right = buffer.getChannelData(1)
      for (let i = 0; i < left.length; i++) {
        left[i] = block[i * 2]
        right[i] = block[i * 2 + 1]
      }
      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.connect(bus)
      time = Math.max(time, ctx.currentTime + 0.008)
      node.start(time)
      time += buffer.duration
    },
    close() {
      bus.disconnect()
    },
  }
}
function save(report: unknown) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
  link.download = 'Mall-' + profile + '-' + Date.now() + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1500)
}

function input(client: Client) {
  const points = new Map<number, { x: number; y: number; move: boolean }>()
  function xy(e: PointerEvent): [number, number] {
    const rect = canvas.getBoundingClientRect()
    return [((e.clientX - rect.left) * 1280) / rect.width, ((e.clientY - rect.top) * 720) / rect.height]
  }
  canvas.addEventListener('pointerdown', (e) => {
    const [x, y] = xy(e)
    const move = client.mode === 'play' && x < 525 && e.pointerType === 'touch'
    points.set(e.pointerId, { x, y, move })
    canvas.setPointerCapture(e.pointerId)
    client.click(x, y)
  })
  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = xy(e)
    client.hover(x, y)
    const p = points.get(e.pointerId)
    if (!p) return
    if (p.move) {
      client.analog = [Math.max(-1, Math.min(1, (x - p.x) / 78)), Math.max(-1, Math.min(1, (y - p.y) / 78))]
    } else {
      client.mouse(x - p.x, y - p.y)
      p.x = x
      p.y = y
    }
  })
  const release = (e: PointerEvent) => {
    if (points.get(e.pointerId)?.move) client.analog = [0, 0]
    points.delete(e.pointerId)
  }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  for (const el of Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-key]'))) {
    el.onpointerdown = (e) => {
      e.preventDefault()
      client.press(el.dataset.key!)
    }
    el.onpointerup = () => client.keyUp(el.dataset.key!)
  }
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (!e.repeat) client.press(e.code)
    e.preventDefault()
  })
  window.addEventListener('keyup', (e) => client.keyUp(e.code))
  addEventListener('blur', () => {
    points.clear()
    client.blur()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) client.blur()
  })
}

async function boot() {
  if (!navigator.gpu)
    throw new Error('WebGPU unavailable. Open the offline file in Chrome or Edge with GPU acceleration.')
  if (!Object.hasOwn(THRESHOLDS, profile) || THRESHOLDS[profile].runtime !== 'web')
    throw new Error('Invalid web profile')
  const { width, height } = THRESHOLDS[profile]
  canvas.width = width
  canvas.height = height
  const { device, caps } = await openDevice(navigator.gpu)
  const ctx = canvas.getContext('webgpu')
  if (!ctx) throw new Error('WebGPU canvas initialization failed')
  const errors: string[] = []
  device.addEventListener('uncapturederror', (event) => errors.push(event.error.message))
  device.lost.then((info) => {
    if (info.reason !== 'destroyed') fail(new Error('GPU device lost. Reload to restart. ' + info.message))
  })
  const format = test ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat()
  if (!test) ctx.configure({ device, format, alphaMode: 'opaque' })
  const target = test
    ? device.createTexture({
        size: [width, height],
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      })
    : null
  const output = target?.createView()
  const { mall, renderer } = await prepare(device, profile, format)
  const link = URL.createObjectURL(new Blob([PAGE_WORKER], { type: 'text/javascript' }))
  const port = new Worker(link)
  URL.revokeObjectURL(link)
  const worker = new PageWorker(port, mall.scene.data.slice(0, mall.scene.count * 16))
  port.onmessage = (e) => worker.complete(e.data)
  port.onerror = (e) => errors.push('Page worker: ' + e.message)
  renderer.residency.attach(worker)
  const host: Host = {
    backend: 'WebGPU',
    machine,
    system: {
      os: navigator.platform,
      version: navigator.userAgent,
      cpu: null,
      threads: navigator.hardwareConcurrency,
      mobile: /Android|iPhone|iPad/.test(navigator.userAgent),
    },
    device: caps,
    mode: test ? 'throughput' : 'presented',
    output: () => output ?? ctx.getCurrentTexture().createView(),
    next: test ? undefined : next,
    memory: () => ({
      processBytes: null,
      heapBytes: (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null,
    }),
    interrupted: () => document.hidden,
    health: () => {
      if (errors.length) throw new Error(errors.join('\n'))
    },
  }
  host.health?.()
  if (test) {
    const startupMs = performance.now()
    const bench = async (config: Run & { thermal?: boolean }, cache: string) => {
      const run = { ...config, ...IDENTITY, profile, build: BUILD }
      if (config.thermal) return [await thermal(host, renderer, mall, { ...run, cache: 'cold', startupMs })]
      const reports: Report[] = []
      const cold = await measure(host, renderer, mall, { ...run, cache: 'cold', startupMs })
      if (cache !== 'warm') reports.push(cold)
      if (cache !== 'cold')
        reports.push(await measure(host, renderer, mall, { ...run, cache: 'warm', startupMs: null }))
      return reports
    }
    let replay: Replay | undefined
    const capture = async (time: number) => {
      replay ??= new Replay(mall)
      const submission = renderer.render(replay.frame(time), host.output())
      const stats = await submission.ready
      const pitch = Math.ceil((width * 4) / 256) * 256
      const read = device.createBuffer({
        size: pitch * height,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      })
      try {
        const encoder = device.createCommandEncoder()
        encoder.copyTextureToBuffer({ texture: target! }, { buffer: read, bytesPerRow: pitch }, [width, height])
        device.queue.submit([encoder.finish()])
        await read.mapAsync(GPUMapMode.READ)
        const pixels = new Uint8Array(read.getMappedRange())
        const rows = []
        for (let y = 0; y < height; y++)
          rows.push(String.fromCharCode(...pixels.subarray(y * pitch, y * pitch + width * 4)))
        host.health?.()
        return { pixels: btoa(rows.join('')), stats }
      } finally {
        read.destroy()
      }
    }
    Object.assign(window, { __mall: { ready: true, bench, caps, capture } })
    return
  }
  if (params.has('thermal')) {
    splash.hidden = true
    const status = get('thermal')
    status.hidden = false
    const keepAwake = await navigator.wakeLock?.request('screen').catch(() => undefined)
    try {
      const result = await thermal(
        host,
        renderer,
        mall,
        {
          profile,
          ...IDENTITY,
          build: BUILD,
          iteration: 1,
          cache: 'interactive',
          duration: SOAK_SECONDS,
          startupMs: performance.now(),
        },
        (elapsed) => {
          status.textContent = 'SUSTAINED   /   ' + Math.floor(elapsed) + ' s    /    ' + SOAK_SECONDS + ' s'
        },
      )
      status.textContent = '20 MIN COMPLETE    /    SAVE JSON'
      status.onclick = () => save(result)
    } finally {
      await keepAwake?.release()
      renderer.dispose()
      device.destroy()
    }
    return
  }
  const client = new Client({
    profile,
    host,
    renderer,
    mall,
    touch,
    build: BUILD,
    ...IDENTITY,
    muted: params.has('mute'),
    makeSink: audio,
    save,
  })
  input(client)
  const surface = {
    ready: false,
    observe: () => client.state,
    mode: () => client.mode,
    caps,
    firstFrameMs: 0,
    firstPlayableMs: 0,
    touch,
  }
  Object.assign(window, { __mall: surface })
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) {
      client.dispose()
      renderer.dispose()
      device.destroy()
    }
  })
  if (params.has('play')) client.press('Enter')
  await client.draw()
  surface.ready = true
  surface.firstFrameMs = performance.now()
  if (client.mode === 'play') surface.firstPlayableMs = surface.firstFrameMs
  splash.hidden = true
  for (;;) {
    control.hidden = !(touch && client.mode === 'play')
    actions.hidden = !(touch && (client.mode === 'bench' || client.mode === 'done'))
    await next()
    const playing = client.mode === 'play'
    await client.draw()
    if (playing && !surface.firstPlayableMs) surface.firstPlayableMs = performance.now()
  }
}
function fail(error: Error) {
  splash.hidden = false
  splash.textContent = 'AFTER CLOSING  /  ' + error.message
  Object.assign(window, { __mall: { error: error.message } })
  console.error(error)
}
void boot().catch(fail)
