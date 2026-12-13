import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { bundle, json, out } from './build.mjs'

const flags = {
  profile: 'string',
  backend: 'string',
  adapter: 'string',
  'expect-gpu': 'string',
  out: 'string',
  at: 'string',
  light: 'string',
  repeat: 'string',
  smoke: 'string',
  cache: 'string',
  trace: 'boolean',
  verbose: 'boolean',
  'no-hiz': 'boolean',
  browser: 'string',
  child: 'string',
  help: 'boolean',
  thermal: 'boolean',
  view: 'string',
  notices: 'string',
}
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(Object.entries(flags).map(([id, type]) => [id, { type }])),
})
const [action, ...args] = positionals
const options = {
  profile: values.profile ?? 'nativeReference',
  backend: values.backend,
  adapter: values.adapter,
  expectGpu: values['expect-gpu'],
  verbose: values.verbose,
  occlusion: !values['no-hiz'],
  interactive: action === 'play',
}
const pathOut = (name) => path.resolve(values.out ?? path.join(out, name))
function read(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
function show(value) {
  console.log(JSON.stringify(value, null, 2))
}
function validate(condition, message) {
  if (!condition) throw new Error(message)
}
const help = `AFTER CLOSING   /   Mall Benchmark v1.0
  npm run mall -- inspect
  npm run mall -- build
  npm run mall -- portable
  npm run mall -- qa
  npm run mall -- parity [--profile nativeStandard]
  npm run mall -- agent [commands.jsonl] [--profile nativeStandard]
  npm run mall -- play --profile nativeStandard
  npm run mall -- shot --at 0,42,68,91,115,123,149 --out <directory>
  npm run mall -- bench [--profile nativeReference] [--cache both] [--repeat 3] [--trace]
  npm run mall -- bench --profile nativeReference --expect-gpu nvidia
  npm run mall -- bench --profile webCompatible --smoke 16 --repeat 1
  npm run mall -- bench --profile mobile --thermal
  npm run mall -- compare native.json web.json
  npm run mall -- report [report-directory ...] [--out destination]
Profiles: nativeReference, nativeExtreme, nativeStandard, webCompatible, webHigh, mobile, mobileFlagship
Run npm run mall:install once for the native host. Smoke durations are in seconds and do not score.`

async function launch(app, workerSource) {
  let platform
  try {
    platform = await import('./native/platform.mjs')
  } catch (error) {
    throw new Error('Load native host failed. Run npm run mall:install. ' + error.message)
  }
  return platform.nativeSession(app, options, workerSource)
}

async function shot(api, ctx) {
  const dir = pathOut('shots')
  fs.mkdirSync(dir, { recursive: true })
  const shots = String(values.at ?? '0')
    .split(',')
    .map(Number)
    .sort((a, b) => a - b)
  const replay = new api.Replay(ctx.mall)
  try {
    for (const t of shots) {
      validate(Number.isFinite(t) && t >= 0 && t <= api.DURATION, 'Expected shot times in [0,160]')
      let camera = replay.frame(t)
      if (values.light) {
        validate(api.LIGHTING.includes(values.light), 'Unknown lighting state')
        camera = api.cameraInput({ ...api.cameraAt(t), light: values.light, torch: values.light === 'blackout' }, t)
      }
      if (values.view) {
        const numbers = values.view.split(',').map(Number)
        validate(numbers.length === 6 && numbers.every(Number.isFinite), '--view eyeX,eyeY,eyeZ,lookX,lookY,lookZ')
        camera.eye = numbers.slice(0, 3)
        camera.look = numbers.slice(3)
      }
      const submit = ctx.renderer.render(camera, ctx.host.output())
      const gpu = await submit.ready
      ctx.host.health()
      const file = path.join(dir, 'B0' + (api.phaseAt(t) + 1) + '-' + t + 's.png')
      await ctx.save(file)
      console.log(
        file,
        JSON.stringify({ visible: gpu.visible, triangles: gpu.triangles, draws: submit.draws, gpuMs: gpu.gpuMs }),
      )
    }
  } finally {
    replay.dispose()
  }
}

async function one(data, cache, iteration, duration) {
  const { api, hash, workerSource, fingerprint, locked, revision, engine } = data
  const config = {
    profile: options.profile,
    iteration,
    trace: values.trace,
    duration,
    build: hash,
    fingerprint,
    locked,
    engine,
    revision,
    smoke: values.smoke !== undefined,
    thermal: !!values.thermal,
  }
  const result = []
  if (api.THRESHOLDS[options.profile].runtime === 'web') {
    validate(
      options.occlusion && !options.adapter && !options.backend,
      '--no-hiz, --adapter and --backend apply to native runs',
    )
    const { benchmarkWeb } = await import('./browser.mjs')
    return benchmarkWeb(config, cache, values)
  }
  const start = performance.now()
  const ctx = await launch(api, workerSource)
  try {
    const startupMs = performance.now() - start
    if (values.thermal)
      return [
        await api.thermal(ctx.host, ctx.renderer, ctx.mall, { ...config, cache: 'cold', startupMs }, (seconds) => {
          if (Math.floor(seconds) % 60 === 0) console.error('Sustained', Math.floor(seconds), 's')
        }),
      ]
    const cold = await api.measure(ctx.host, ctx.renderer, ctx.mall, { ...config, cache: 'cold', startupMs })
    if (cache !== 'warm') result.push(cold)
    if (cache !== 'cold')
      result.push(await api.measure(ctx.host, ctx.renderer, ctx.mall, { ...config, cache: 'warm', startupMs: null }))
    return result
  } finally {
    ctx.dispose()
  }
}

async function agent(api, profile, file) {
  await api.initSimulation()
  const mall = api.compileMall(api.THRESHOLDS[profile].tier)
  let game = new api.Game(mall)
  const lines = createInterface({
    input: file ? fs.createReadStream(file) : process.stdin,
    crlfDelay: Infinity,
    terminal: false,
  })
  try {
    for await (const line of lines) {
      if (!line.trim()) continue
      try {
        const cmd = JSON.parse(line)
        if (cmd.reset) {
          game.dispose()
          game = new api.Game(mall)
        }
        const obs = api.stepAgent(game, cmd)
        console.log(JSON.stringify({ id: cmd.id ?? null, ...obs }))
      } catch (error) {
        console.log(JSON.stringify({ error: error.message }))
      }
    }
  } finally {
    game.dispose()
    lines.close()
  }
}

async function main() {
  if (!action || values.help || action === 'help') return console.log(help)
  const profile = options.profile,
    cache = values.cache ?? 'both'
  const repeat = Number(values.repeat ?? (values.smoke ? '1' : '3'))
  const duration = Number(values.smoke ?? (values.thermal ? 1200 : 160))
  validate(Number.isInteger(repeat) && repeat > 0, 'Expected positive integer --repeat')
  validate(['cold', 'warm', 'both'].includes(cache), '--cache must be cold, warm or both')
  validate(
    Number.isFinite(duration) && duration > 0 && duration <= (values.thermal ? 1200 : 160),
    'Invalid --smoke duration in seconds',
  )
  if (values.thermal)
    validate(
      action === 'bench' && !values.cache && !values.repeat && !values.trace,
      'Use --thermal for a single continuous run without --cache, --repeat or --trace',
    )
  const dir = pathOut(values.smoke ? 'diagnostics' : 'reports')
  if (action === 'bench' && !values.child && !values.thermal) {
    const index = []
    for (let i = 1; i <= repeat; i++) {
      console.error(`${profile}   ${i}/${repeat}   ${duration}s   ${cache}`)
      const sub = spawnSync(
        process.execPath,
        [fileURLToPath(import.meta.url), ...process.argv.slice(2), '--child', String(i)],
        { stdio: 'inherit', windowsHide: true },
      )
      if (sub.status !== 0) throw sub.error ?? new Error('Measurement exited with status ' + sub.status)
      for (const c of ['cold', 'warm'])
        if (cache === c || cache === 'both') {
          const file = path.join(dir, `${profile}-${c}-${i}.json`)
          const report = read(file)
          index.push({
            file: path.basename(file),
            cache: c,
            iteration: i,
            eligible: report.acceptance.eligible,
            fps: report.summary.fps,
            p99: report.summary.metrics.frameMs.p99,
            over50ms: report.summary.over50ms,
          })
        }
    }
    json(path.join(dir, profile + '-index.json'), index)
    return
  }
  const data = await bundle()
  const { api } = data
  validate(Object.hasOwn(api.THRESHOLDS, profile), 'Unknown profile ' + profile)
  if (action === 'inspect') {
    const inventory = Object.fromEntries(Object.keys(api.LEVELS).map((t) => [t, api.compileMall(t).inventory()]))
    const result = {
      reference: api.VERSION,
      seed: api.SEED,
      workload: data.fingerprint,
      locked: data.locked,
      revision: data.revision,
      engine: data.engine,
      inventory,
      targets: api.LEVELS,
      profiles: api.THRESHOLDS,
      phases: api.PHASES,
    }
    return values.out ? json(pathOut(''), result) : show(result)
  }
  if (action === 'agent') return agent(api, profile, args[0])
  if (action === 'parity') return (await import('./parity.mjs')).parity(data, values)
  if (action === 'compare') return show(api.pairReports(read(args[0]), read(args[1])))
  if (action === 'report') return (await import('./report.mjs')).report(api, args, values)
  if (action === 'build') return (await import('./browser.mjs')).buildWeb(pathOut('After Closing.html'))
  if (action === 'qa') return (await import('./qa.mjs')).qaWeb(values)
  if (action === 'portable') return (await import('./portable.mjs')).portable(data, values)
  if (action === 'bench') {
    const iteration = Number(values.child ?? 1)
    for (const report of await one(data, cache, iteration, duration)) {
      if (values.thermal) {
        const file = path.join(dir, profile + '-sustained.json')
        json(file, report)
        console.log(file, report.elapsedMs, 'ms', report.laps.length, 'traversals')
        continue
      }
      const file = path.join(dir, `${profile}-${report.cache}-${iteration}.json`)
      json(file, report)
      console.log(
        file,
        JSON.stringify({
          fps: report.summary.fps,
          p99: report.summary.metrics.frameMs.p99,
          hitches: report.summary.over50ms,
          eligible: report.acceptance.eligible,
        }),
      )
    }
    return
  }
  validate(['shot', 'play'].includes(action), 'Unknown command ' + action)
  validate(api.THRESHOLDS[profile].runtime === 'native', 'Choose a native profile')
  const ctx = await launch(api, data.workerSource)
  try {
    if (action === 'shot') await shot(api, ctx)
    else await (await import('./native/play.mjs')).play(api, ctx, profile, data.hash, data.fingerprint)
  } finally {
    ctx.dispose()
  }
}
main().catch((error) => {
  console.error(error.stack ?? error)
  process.exitCode = 1
})
