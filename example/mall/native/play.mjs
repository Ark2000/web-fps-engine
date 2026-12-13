import { json, out, provenance } from '../build.mjs'
import path from 'node:path'

function keyName(key) {
  if (/^[a-z]$/i.test(key)) return 'Key' + key.toUpperCase()
  if (/^[0-9]$/.test(key)) return 'Digit' + key
  return (
    {
      escape: 'Escape',
      return: 'Enter',
      enter: 'Enter',
      space: 'Space',
      ' ': 'Space',
      up: 'ArrowUp',
      down: 'ArrowDown',
      left: 'ArrowLeft',
      right: 'ArrowRight',
      backspace: 'Backspace',
      leftShift: 'ShiftLeft',
      rightShift: 'ShiftRight',
      shift: 'ShiftLeft',
      'left shift': 'ShiftLeft',
      'right shift': 'ShiftRight',
    }[key] ?? key
  )
}
function pcm(sdl, rate) {
  const device = sdl.audio.openDevice(
    { type: 'playback' },
    { channels: 2, frequency: rate, format: 'f32', buffered: 1024 },
  )
  device.play()
  return {
    ready: () => !device.closed && device.queued < rate * 8 * 0.095,
    submit: (block) => device.enqueue(Buffer.from(block.buffer, block.byteOffset, block.byteLength)),
    close: () => {
      if (!device.closed) device.close()
    },
  }
}

export async function play(api, ctx, profile, build, fingerprint, maxFrames = Infinity) {
  const win = ctx.window
  const client = new api.Client({
    host: ctx.host,
    mall: ctx.mall,
    renderer: ctx.renderer,
    profile,
    ...provenance(),
    fingerprint,
    build,
    save: (report) => {
      const file = path.join(out, 'reports', 'presented-' + Date.now() + '.json')
      json(file, report)
      console.log(file)
    },
    makeSink: () => pcm(ctx.sdl, api.SAMPLE_RATE),
  })
  let down = false,
    lastX = 0,
    lastY = 0,
    closed = false
  const coords = (e) => [(e.x * 1280) / win.width, (e.y * 720) / win.height]
  win.on('close', () => {
    closed = true
    client.blur()
  })
  win.on('blur', () => {
    down = false
    client.blur()
  })
  win.on('keyDown', (e) => {
    if (!e.repeat && e.key) client.press(keyName(e.key))
  })
  win.on('keyUp', (e) => {
    if (e.key) client.keyUp(keyName(e.key))
  })
  win.on('mouseMove', (e) => {
    client.hover(...coords(e))
    if (down) client.mouse(e.x - lastX, e.y - lastY)
    lastX = e.x
    lastY = e.y
  })
  win.on('mouseButtonDown', (e) => {
    down = true
    lastX = e.x
    lastY = e.y
    client.click(...coords(e))
  })
  win.on('mouseButtonUp', () => {
    down = false
  })
  const next = () => new Promise((resolve) => setImmediate(resolve))
  ctx.host.next = next
  ctx.host.interrupted = () => closed
  try {
    let frames = 0
    while (!closed && frames++ < maxFrames) {
      await client.draw()
      await next()
    }
  } finally {
    client.dispose()
  }
}
