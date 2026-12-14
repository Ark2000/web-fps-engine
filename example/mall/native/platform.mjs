import { performance, PerformanceObserver } from 'node:perf_hooks'
import { hostname, cpus, release } from 'node:os'
import { Worker } from 'node:worker_threads'
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import dawn from '@kmamal/gpu'
import { acquireFrameTimer } from './timer.mjs'

function chunk(tag, bytes) {
  const b = Buffer.alloc(bytes.length + 12)
  b.writeUInt32BE(bytes.length)
  b.write(tag, 4, 4, 'ascii')
  bytes.copy(b, 8)
  let crc = 0xffffffff
  for (const byte of b.subarray(4, -4)) {
    crc ^= byte
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  b.writeUInt32BE((crc ^ 0xffffffff) >>> 0, b.length - 4)
  return b
}

/** Read back only the requested screenshots. Throughput mode never copies pixels to the CPU. */
async function readPixels(device, output, width, height) {
  const pitch = Math.ceil((width * 4) / 256) * 256
  const read = device.createBuffer({ size: pitch * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  try {
    const encoder = device.createCommandEncoder()
    encoder.copyTextureToBuffer({ texture: output }, { buffer: read, bytesPerRow: pitch }, [width, height])
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const rgba = Buffer.from(read.getMappedRange())
    const copy = Buffer.alloc(width * 4 * height)
    for (let y = 0; y < height; y++) rgba.copy(copy, y * width * 4, y * pitch, y * pitch + width * 4)
    return copy
  } finally {
    read.destroy()
  }
}

export function saveShot(rgba, width, height, path) {
  const rows = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) rgba.copy(rows, 1 + y * (width * 4 + 1), y * width * 4, (y + 1) * width * 4)
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 6, 0, 0, 0], 8)
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}

export async function nativeSession(app, settings, workerSource) {
  const timer = await acquireFrameTimer()
  try {
    const session = await createSession(app, settings, workerSource, timer.info)
    const close = session.dispose
    let closed = false
    session.dispose = () => {
      if (closed) return
      closed = true
      try {
        close()
      } finally {
        timer.release()
      }
    }
    return session
  } catch (error) {
    timer.release()
    throw error
  }
}

async function createSession(app, settings, workerSource, timer) {
  const { profile, interactive, occlusion = true } = settings
  const { width, height } = app.THRESHOLDS[profile]
  const sdl = interactive ? (await import('@kmamal/sdl')).default : undefined
  const backend =
    settings.backend ?? (process.platform === 'win32' ? 'd3d12' : process.platform === 'darwin' ? 'metal' : 'vulkan')
  if (!['d3d12', 'vulkan', 'metal'].includes(backend)) throw new Error('Select d3d12, vulkan or metal')
  Object.assign(globalThis, dawn)
  const gpu = dawn.create(['backend=' + backend, ...(settings.adapter ? ['adapter=' + settings.adapter] : [])])
  const { device, caps } = await app.openDevice(gpu)
  const adapterName = [caps.vendor, caps.device, caps.description].join(' ').toLowerCase()
  if (settings.expectGpu && !adapterName.includes(settings.expectGpu.toLowerCase())) {
    device.destroy()
    throw new Error('Expected ' + settings.expectGpu + ', selected ' + adapterName)
  }
  const errors = []
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message))
  device.lost.then((info) => {
    if (info.reason !== 'destroyed') errors.push('Device lost: ' + info.message)
  })
  const gc = []
  const observer = new PerformanceObserver((list) => gc.push(...list.getEntries()))
  observer.observe({ entryTypes: ['gc'] })
  let renderer, window, surface, output
  const dispose = () => {
    observer.disconnect()
    renderer?.dispose()
    output?.destroy()
    if (window && !window.destroyed) window.destroy()
    device.destroy()
  }
  try {
    let format = 'rgba8unorm'
    if (interactive) {
      const desktop = sdl.video.displays[0]
      const scale = Math.min(1, (desktop.usable.width * 0.92) / width, (desktop.usable.height * 0.89) / height)
      window = sdl.video.createWindow({
        title: 'AFTER CLOSING   /   Jinhai Plaza',
        webgpu: true,
        visible: !settings.hidden,
        width: Math.floor(width * scale),
        height: Math.floor(height * scale),
        resizable: false,
      })
      surface = dawn.renderGPUDeviceToWindow({ window, device, presentMode: 'fifo', format: 'bgra8unorm' })
      format = surface.getPreferredFormat()
    } else {
      output = device.createTexture({
        size: [width, height],
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      })
    }
    const prepared = await app.prepare(device, profile, format, occlusion)
    renderer = prepared.renderer
    const { mall } = prepared
    if (workerSource) {
      const worker = new Worker(workerSource, { eval: true })
      const source = new app.PageWorker(worker, mall.scene.data.slice(0, mall.scene.count * 16))
      worker.on('message', source.complete)
      worker.on('error', (error) => errors.push(error.message))
      renderer.residency.attach(source)
    }
    const dest = output?.createView()
    const host = {
      backend: backend + ' / Dawn',
      machine: hostname(),
      system: {
        os: process.platform + ' ' + release() + ' ' + process.arch,
        version: 'Node ' + process.version,
        cpu: cpus()[0]?.model ?? null,
        threads: cpus().length,
        mobile: false,
        ...(timer && { timer }),
      },
      device: caps,
      mode: interactive ? 'presented' : 'throughput',
      output: () => dest ?? surface.getCurrentTextureView(),
      present: surface ? () => surface.swap() : undefined,
      health: () => {
        if (errors.length) throw new Error(errors.join('\n'))
      },
      gc: (start, end) => gc.filter((e) => e.startTime >= start && e.startTime < end).map((e) => e.duration),
      memory: () => {
        const m = process.memoryUsage()
        return { processBytes: m.rss, heapBytes: m.heapUsed }
      },
      onPhase: settings.verbose ? (s) => console.error('  ' + s) : undefined,
    }
    host.health()
    // Retain Dawn's native instance until all mapped readbacks and presentation have finished.
    return {
      renderer,
      mall,
      host,
      window,
      sdl,
      device,
      gpu,
      dispose,
      pixels: () => readPixels(device, output, width, height),
      save: async (path) => saveShot(await readPixels(device, output, width, height), width, height, path),
    }
  } catch (error) {
    dispose()
    throw error
  }
}
