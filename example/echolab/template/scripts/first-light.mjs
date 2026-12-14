// Optional, standalone timing probe. Never called by check. Browser time stays native.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { resolve } from 'node:path'
import { address, launch, softwareOnly } from './chrome.mjs'
import { digest, entry, root } from './distribution.mjs'

const args = process.argv.slice(2)
if (args.length > 1 || (args.length && args[0] !== '--gl')) throw Error('node scripts/first-light.mjs [--gl]')
const gl = args.includes('--gl')
const backend = gl ? 'webgl2' : 'webgpu'
const file = resolve(root, entry)
const output = 'reports/first-light-' + (gl ? 'gl' : 'gpu') + '.json'
const suffix = (gl ? '?backend=gl' : '') + '#demo=light'
const viewport = { width: 1280, height: 720 }
const protocol = { settleMs: 5900, baselineMs: 2500, pauseAfterKeyMs: 1700, windowMs: 1250 }
// Preserve the original path, including interleaved F presses and both flame swaps.
const sequence = [
  ['1', 'torch-1'],
  ['f', 'off-1'],
  ['1', 'torch-2'],
  ['f', 'off-2'],
  ['1', 'torch-3'],
  ['2', 'lantern-1'],
  ['3', 'lighter-1'],
  ['2', 'lantern-2'],
  ['3', 'lighter-2'],
  ['f', 'off-3'],
]
const report = {
  schema: 1,
  host: hostname(),
  checkedUtc: new Date().toISOString(),
  requestedBackend: backend,
  url: entry + suffix,
  viewport,
  protocol,
  valid: false,
  verdict: 'invalid',
  errors: [],
  warnings: [],
  method:
    'Fresh Chromium process and offline profile. Native keyboard. RAF and callback times in ms relative to navigation. Existing OS and driver caches retained.',
}

// Observe the release page passively. Keep the trace inside a private closure.
function observe() {
  const frames = [],
    keys = [],
    changes = [],
    states = [],
    longFrames = []
  const input = (e) =>
    keys.push({
      key: e.key,
      code: e.code,
      timeStamp: e.timeStamp,
      at: performance.now(),
      trusted: e.isTrusted,
      repeat: e.repeat,
    })
  const changed = (e) => changes.push({ type: e.type, at: performance.now() })
  const state = () => states.push({ state: document.body.dataset.state, at: performance.now() })
  const observer = new MutationObserver(state)
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-state'] })
  state()
  window.addEventListener('keydown', input, { passive: true, capture: true })
  window.addEventListener('blur', changed, { passive: true })
  document.addEventListener('visibilitychange', changed, { passive: true })
  const supported = PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')
  const slow = supported
    ? new PerformanceObserver((list) => {
        for (const f of list.getEntries())
          longFrames.push({
            start: f.startTime,
            duration: f.duration,
            blocking: f.blockingDuration,
            render: f.renderStart,
          })
      })
    : null
  slow?.observe({ type: 'long-animation-frame' })
  let raf
  function tick(time) {
    frames.push([time, performance.now()])
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(raf)
    observer.disconnect()
    slow?.disconnect()
    window.removeEventListener('keydown', input, true)
    window.removeEventListener('blur', changed)
    document.removeEventListener('visibilitychange', changed)
    return { frames, keys, changes, states, longFrameApi: supported, longFrames }
  }
}

function inspect() {
  const { ready, state, backend } = document.body.dataset
  const prefs = JSON.parse(localStorage.getItem('wfe.echo.07.preferences') || 'null')?.d
  return {
    ready,
    state,
    backend,
    hash: location.hash,
    visible: !document.hidden,
    focus: document.hasFocus(),
    diagnosticBridge: Object.hasOwn(window, 'qa'),
    autoExposure: prefs?.autoExposure,
    bloom: prefs?.bloom,
    brightness: prefs?.brightness,
    reducedFlash: prefs?.reducedFlash,
  }
}

function profile({ frames, keys, changes, states }) {
  assert.deepEqual(changes, [], 'Page lost focus or visibility')
  assert.deepEqual(
    keys.map((k) => k.key),
    ['Enter', ...sequence.map(([key]) => key)],
  )
  assert.deepEqual(
    keys.map((k) => k.code),
    ['Enter', ...sequence.map(([key]) => (key === 'f' ? 'KeyF' : 'Digit' + key))],
  )
  assert(
    keys.every((k) => k.trusted && !k.repeat),
    'Expected trusted keyboard input',
  )
  const start = keys[0].at,
    first = keys[1].at
  const play = states.find((s) => s.state === 'play' && s.at >= start)
  assert(play && play.at < first - protocol.baselineMs, 'Demo entry or steady interval missing')
  assert(!states.some((s) => s.at > play.at && s.state !== 'play'), 'Unexpected menu during the run')
  const deltas = frames.slice(1).map(([t, at], i) => ({
    begin: frames[i][0],
    end: t,
    ms: t - frames[i][0],
    observedMs: at - frames[i][1],
  }))
  assert(deltas.length && deltas.every((d) => d.ms > 0), 'Invalid RAF trace')
  function stats(from, to) {
    // Retain both ends of any interval intersecting the window, including a stall
    // that straddles a key. Negative offsets identify work already in progress.
    const data = deltas.filter((d) => d.end > from && d.begin < to)
    assert(data.length && data[0].begin <= from && data.at(-1).end >= to, 'Incomplete RAF interval')
    const sorted = data.map((d) => d.ms).sort((a, b) => a - b)
    const q = (n) => sorted[Math.floor(n * (sorted.length - 1))]
    const gaps = data
      .filter((d) => d.ms > 50.1)
      .map((d) => ({ from: d.begin - from, to: d.end - from, ms: d.ms, observedMs: d.observedMs }))
    return {
      fromMs: from,
      toMs: to,
      count: data.length,
      p50: q(0.5),
      p95: q(0.95),
      max: q(1),
      over50: gaps.length,
      over100: gaps.filter((g) => g.ms > 100.1).length,
      gaps,
      longestCallbackInterval: Math.max(...data.map((d) => d.observedMs)),
    }
  }
  const entryEnd = Math.max(play.at, start + protocol.windowMs)
  assert(entryEnd < first - protocol.baselineMs, 'Entry and baseline overlap')
  report.entry = {
    enterMs: start,
    playMs: play.at,
    enterToPlayMs: play.at - start,
    ...stats(start, entryEnd),
  }
  report.baseline = stats(first - protocol.baselineMs, first)
  report.actions = sequence.map(([key, id], i) => {
    const { at, timeStamp } = keys[i + 1]
    assert(!keys[i + 2] || keys[i + 2].at >= at + protocol.windowMs, 'Overlapping keys')
    return { key, id, at, inputDelayMs: at - timeStamp, ...stats(at, at + protocol.windowMs) }
  })
  report.firstTorchMs = report.actions[0].max
  report.sameTorchMs = report.actions.filter((a) => a.key === '1').map((a) => a.max)
  return compare(report.baseline, report.actions)
}

// Descriptive thresholds only. A slow machine or noisy controls can establish
// that a long interval occurred without isolating it to a first lamp activation.
function compare(baseline, actions) {
  const controls = actions.filter((a) => a.key === 'f')
  const noisy = (a) => a.over100 > 0 || a.p95 > 50.1
  const reasons = []
  if (noisy(baseline)) reasons.push('unstable-baseline')
  if (controls.some(noisy)) reasons.push('unstable-off-controls')
  if (actions.some((a) => a.inputDelayMs > 100)) reasons.push('delayed-key-delivery')
  const lamps = {}
  for (const key of ['1', '2', '3']) {
    const [first, ...repeats] = actions.filter((a) => a.key === key)
    const repeatMaxMs = Math.max(...repeats.map((r) => r.max))
    // Keep the legacy >100 ms count separate. A 70 ms hitch can stand out on a fast PC.
    const thresholdMs = Math.max(50.1, 4 * baseline.p95, 1.5 * baseline.max, 2 * repeatMaxMs)
    const firstUseSpike = first.gaps.some((g) => g.from >= 0 && g.ms > thresholdMs)
    const boundary = first.gaps.some((g) => g.from < 0 && g.ms > Math.min(100.1, thresholdMs))
    const lampReasons = [...reasons]
    if (repeats.some(noisy)) lampReasons.push('unstable-repeats')
    if (boundary) lampReasons.push('stall-started-before-key')
    const verdict = lampReasons.length
      ? 'inconclusive'
      : firstUseSpike
        ? 'first-use-spike'
        : first.over100
          ? 'long-frame'
          : 'no-spike-observed'
    lamps[first.id.split('-')[0]] = {
      key,
      firstMaxMs: first.max,
      repeatMaximaMs: repeats.map((r) => r.max),
      vsBaselineMax: first.max / baseline.max,
      vsRepeatMax: first.max / repeatMaxMs,
      thresholdMs,
      firstUseSpike,
      over100: first.over100,
      verdict,
      reasons: lampReasons,
    }
  }
  const results = Object.values(lamps)
  report.lamps = lamps
  report.hasFirstUseGap = results.some((r) => r.over100 > 0)
  report.hasRelativeSpike = results.some((r) => r.firstUseSpike)
  report.rule =
    'Relative spikes exceed max(50.1 ms, 4 x baseline p95, 1.5 x baseline max, 2 x repeat max) and begin after the key. The 100.1 ms count is independent. Controls with gaps over 100.1 ms or p95 over 50.1 ms, delayed input or crossing gaps reduce confidence. Cause is unassigned.'
  const rank = ['first-use-spike', 'inconclusive', 'long-frame', 'no-spike-observed']
  return rank.find((v) => results.some((r) => r.verdict === v))
}

async function run() {
  const bytes = await readFile(file)
  report.file = { path: entry, bytes: bytes.length, sha256: digest(bytes) }
  assert(!softwareOnly, 'Unset LAB_LOGIC and LAB_SOFTWARE for browser timing')
  const start = performance.now()
  const browser = await launch()
  try {
    report.browser = browser.version()
    report.startup = { launchMs: performance.now() - start }
    const ctx = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      offline: true,
      serviceWorkers: 'block',
    })
    try {
      const page = await ctx.newPage()
      const fail = (e) => report.errors.push(String(e).slice(0, 500))
      page.on('pageerror', fail)
      page.on('crash', () => fail('Page crashed'))
      page.on('console', (m) => {
        if (m.type() === 'error') fail(m.text())
        if (m.type() === 'warning') report.warnings.push(m.text().slice(0, 300))
      })
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) fail('Network request ' + r.url())
      })
      page.on('websocket', () => fail('WebSocket opened'))
      await page.goto(address(file) + suffix, { waitUntil: 'domcontentloaded', timeout: 90000 })
      const ready = await page.waitForFunction(
        () => {
          const value = document.body?.dataset.ready
          return (value === 'true' || value === 'error') && { value, at: performance.now() }
        },
        null,
        { timeout: 120000 },
      )
      report.startup.launchToReadyMs = performance.now() - start
      const mark = await ready.jsonValue()
      report.startup.navigationToReadyMs = mark.at
      report.startup.state = mark.value
      assert.equal(mark.value, 'true', 'Release startup failed')
      await page.waitForFunction(() => document.body.dataset.state === 'guide')
      report.initial = await page.evaluate(inspect)
      assert.deepEqual(report.initial, {
        ready: 'true',
        state: 'guide',
        backend,
        hash: '#demo=light',
        visible: true,
        focus: true,
        diagnosticBridge: false,
        autoExposure: true,
        bloom: true,
        brightness: 1,
        reducedFlash: false,
      })
      const handle = await page.evaluateHandle(observe)
      try {
        await page.evaluate(() => new Promise(requestAnimationFrame))
        await page.keyboard.press('Enter')
        await page.waitForFunction(() => document.body.dataset.state === 'play')
        await page.waitForTimeout(protocol.settleMs)
        for (const [key] of sequence) {
          await page.keyboard.press(key)
          await page.waitForTimeout(protocol.pauseAfterKeyMs)
        }
      } finally {
        report.trace = await handle.evaluate((stop) => stop())
        await handle.dispose()
      }
      report.final = await page.evaluate(inspect)
      assert.deepEqual(report.final, { ...report.initial, state: 'play' })
    } finally {
      await ctx.close()
    }
  } finally {
    await browser.close()
  }
  report.file.sha256After = digest(await readFile(file))
  assert.equal(report.file.sha256After, report.file.sha256, 'Release changed during measurement')
  assert.deepEqual(report.errors, [])
  report.verdict = profile(report.trace)
  report.valid = true
}

await mkdir(resolve(root, 'reports'), { recursive: true })
try {
  await run()
  console.log(report.file.sha256, backend, report.startup, 'Enter to play (ms)', report.entry.enterToPlayMs)
  console.table(
    [{ id: 'baseline', ...report.baseline }, ...report.actions].map(({ id, p50, p95, max, over100 }) => ({
      id,
      p50,
      p95,
      max,
      over100,
    })),
  )
  if (report.verdict !== 'no-spike-observed') console.warn(report.verdict, report.lamps)
} catch (e) {
  report.failure = String(e)
  process.exitCode = 1
  console.error(report.failure)
} finally {
  report.finishedUtc = new Date().toISOString()
  await writeFile(
    resolve(root, output),
    JSON.stringify(report, (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v), 2) + '\n',
  )
  console.log(output, report.verdict)
}
