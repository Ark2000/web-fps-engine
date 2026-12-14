import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { digest, engineDir, engineFiles, files, root } from './distribution.mjs'

export const engineBase = '9d2e9c57fa55d610320179e2cb48c02a862937b9'
export const engineReport = 'reports/engine-check.json'

// Start with an empty directory. The copied files exclude prebuilt code,
// node_modules and sibling projects. No install runs in the user's engine.
export async function checkEngine(project = root, installBuild = false) {
  const cache = await realpath(tmpdir())
  const prefix = resolve(cache, 'EchoLab-engine-')
  const work = await mkdtemp(prefix)
  const source = engineDir(project)
  const run = (...args) => {
    const r = spawnSync(process.execPath, args, {
      cwd: work,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, NODE_PATH: '' },
    })
    if (r.error) throw r.error
    if (r.status !== 0)
      throw Error('Engine command failed ' + args.join(' ') + '\n' + r.stdout + '\n' + r.stderr)
    return r.stdout
  }
  try {
    const names = await engineFiles(source)
    const metadata = JSON.parse(await readFile(resolve(source, 'package.json'), 'utf8'))
    for (const name of [
      'docs/VIEW-LIGHT.md',
      'docs/AUTO-EXPOSURE.md',
      'test/view-light-mount.test.mjs',
      'test/auto-exposure.test.mjs',
    ]) {
      assert.ok(names.includes(name), name)
      if (name.startsWith('docs/')) assert.ok(metadata.files.includes(name), name)
    }
    const manifest = []
    for (const name of names) {
      const data = await readFile(resolve(source, name))
      manifest.push(digest(data) + '  ' + name)
      if (name.startsWith('dist/')) continue
      const dest = resolve(work, name)
      assert.ok(dest.startsWith(work + sep))
      await mkdir(dirname(dest), { recursive: true })
      await writeFile(dest, data)
    }
    const npm = process.env.npm_execpath
    if (!npm) throw Error('Use npm run check:engine')
    run(npm, 'ci', '--prefer-offline', '--no-audit', '--no-fund', '--include=dev')
    run(npm, 'run', 'typecheck')
    run(npm, 'run', 'build')
    run('node_modules/typescript/bin/tsc', '-p', 'example/system-ui/tsconfig.json')
    run('example/system-ui/build.mjs')
    const example = digest(await readFile(resolve(work, 'example/system-ui/Northbound.html')))
    const api = JSON.parse(
      run(
        '--input-type=module',
        '-e',
        `
      import * as root from 'web-fps-engine'
      import * as ui from 'web-fps-engine/ui'
      import * as items from 'web-fps-engine/items'
      import * as motion from 'web-fps-engine/motion'
      const names=['CameraPose','CameraTransition','SystemUI','CanvasSurface','createUITheme','GripInput','LinearTravel','DetentedDial']
      for(const name of names) if(typeof root[name]!=='function'||root[name] !== (ui[name]??items[name]??motion[name])) throw Error(name)

      const lighting=await import('web-fps-engine/lighting')
      if(typeof root.FlashlightRig!=='function'||root.FlashlightRig!==lighting.FlashlightRig)throw Error('FlashlightRig')
      const cam=new (await import('three/webgpu')).PerspectiveCamera()
      for(const custom of [false,true]){
        const opts=custom?{shadowNear:0.03,shadowBias:-0.001,shadowNormalBias:0.04}:{}
        const {shadow}=new lighting.FlashlightRig({camera:cam,castShadow:true,...opts}).spot
        if(shadow.camera.near!==(opts.shadowNear??0.1)||shadow.bias!==(opts.shadowBias??-0.0005)||shadow.normalBias!==(opts.shadowNormalBias??0))throw Error('FlashlightOptions')
      }
      for(const k of ['ViewLightMount','createReflectorCookie']) if(typeof root[k]!=='function'||root[k]!==lighting[k])throw Error(k)
      for(const k of ['AutoExposure','measureLuminance','RenderPipeline','FastBloomNode'])if(typeof root[k]!=='function')throw Error(k)
      const meter=new root.AutoExposure(true)
      meter.lock(1)
      if(meter.multiplier!==1||!meter.snapshot().locked)throw Error('Exposure lock')
      const lamp=new lighting.FlashlightRig({camera:cam,reflector:{},maxLagAngle:0.08})
      if(!lamp.spot.map)throw Error('Reflector')
      lamp.dispose()
      names.push('FlashlightRig','ViewLightMount','createReflectorCookie','AutoExposure','measureLuminance','RenderPipeline','FastBloomNode')
      console.log(JSON.stringify(names))
    `,
      ),
    )
    // The APK exporter test needs the Android SDK and skips without it.
    const testFiles = (await files('test', work)).filter(
      (f) => f.endsWith('.test.mjs') && f !== 'test/android.test.mjs',
    )
    const output = run('--test', '--test-reporter=tap', ...testFiles)
    const tests = Array.from(output.matchAll(/^ok \d+ - (.+)$/gm), (m) => m[1].trim())
    assert.match(output, /^# fail 0$/m)
    assert.ok(tests.some((s) => s.includes('BodyCamera')))
    const testSources = (await Promise.all(testFiles.map((n) => readFile(resolve(work, n), 'utf8')))).join(
      '\n',
    )
    const testedOptions = [
      'CameraTransition',
      'shadowNear',
      'shadowBias',
      'shadowNormalBias',
      'ViewLightMount',
      'reflector',
      'maxLagAngle',
      'AutoExposure',
    ]
    for (const name of testedOptions) assert.ok(testSources.includes(name), name)
    for (const key of ['skipped', 'cancelled', 'todo']) assert.ok(output.includes('# ' + key + ' 0'))
    const built = await files('dist', work)
    assert.deepEqual(
      built,
      names.filter((n) => n.startsWith('dist/')),
    )
    for (const file of built)
      assert.equal(
        digest(await readFile(resolve(work, file))),
        digest(await readFile(resolve(source, file))),
        file,
      )
    if (installBuild) {
      // Only the freshly extracted template used by validate-package.
      assert.notEqual(await realpath(project), await realpath(root))
      assert.ok(project.startsWith(resolve(cache, 'EchoLab-rebuild-')))
      await cp(resolve(work, 'dist'), resolve(source, 'dist'), { recursive: true, force: true })
    }
    return {
      base: engineBase,
      version: JSON.parse(await readFile(resolve(work, 'package.json'), 'utf8')).version,
      sourceAndDist: digest(manifest.join('\n')),
      typecheck: true,
      api,
      example,
      matchedFiles: built.length,
      testedOptions,
      tests,
    }
  } finally {
    const target = await realpath(work)
    if (
      target === work &&
      dirname(target) === cache &&
      target.startsWith(prefix) &&
      target.length === prefix.length + 6
    ) {
      await rm(target, { recursive: true, force: true, maxRetries: 4 })
    }
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = await checkEngine()
  await mkdir(resolve(root, 'reports'), { recursive: true })
  await writeFile(resolve(root, engineReport), JSON.stringify(report, null, 2) + '\n')
  console.log(
    'Clean engine rebuild',
    report.matchedFiles,
    'files,',
    report.tests.length,
    'tests, typecheck passed',
  )
}

export function verifyRegressions(report, engine) {
  assert.equal(report.mode, 'full')
  assert.equal(report.passed, true)
  for (const name of [
    'CameraTransition',
    'CameraPose',
    'FlashlightRig',
    'ViewLightMount',
    'createReflectorCookie',
    'AutoExposure',
    'measureLuminance',
    'RenderPipeline',
    'FastBloomNode',
  ])
    assert.ok(engine.api.includes(name), name)
  for (const name of [
    'CameraTransition',
    'shadowNear',
    'shadowBias',
    'shadowNormalBias',
    'ViewLightMount',
    'reflector',
    'maxLagAngle',
    'AutoExposure',
  ])
    assert.ok(engine.testedOptions.includes(name), name)
  const { checks, screenshots } = report
  for (const key of 'unit engine cameraMetrics offline story storyClassic stations cards comparison lockedMouse checkpoint boundaries gestures desktop touchLandscape touchPortrait storyGL stationsGL checkpointGL comparisonGL desktopGL cameraTransitions lighting cameraTransitionsGL lightingGL exposure exposureGL captures guide'.split(
    ' ',
  ))
    assert.equal(checks[key]?.passed, true, key)
  const files = new Set(screenshots.map((s) => s.file))
  assert.equal(files.size, screenshots.length)
  const requireShot = (id) => assert.ok(files.has('reports/screenshots/' + id + '.webp'), id)
  for (const key of ['exposure-adaptation', 'exposure-darkroom', 'exposure-bloom']) requireShot(key)
  const exposureShots = screenshots
    .map((s) => s.file.slice('reports/screenshots/'.length, -5))
    .filter((k) => k.startsWith('exposure-'))
    .sort()
  assert.deepEqual(checks.guide.exposureShots, exposureShots)
  for (const scene of ['fixtures', 'near', 'floor', 'locker', '08']) requireShot('blackout-' + scene)
  for (const suffix of ['', 'GL']) {
    const light = checks['lighting' + suffix],
      camera = checks['cameraTransitions' + suffix]
    assert.equal(light?.passed, true, 'lighting' + suffix)
    assert.equal(camera?.passed, true, 'cameraTransitions' + suffix)
    assert.equal(light.exposure, 1.14, 'fixed reference exposure')
    verifyBeam(light.metrics)
    const exposure = checks['exposure' + suffix]
    assert.ok(Number.isFinite(exposure.ms) && exposure.ms >= 0)
    verifyExposure(exposure, suffix ? 'webgl2' : 'webgpu')
    const modes = ['none', 'torch', 'lantern', 'lighter']
    assert.deepEqual(light.plateOrder.handheld.rows.flat(), modes)
    assert.deepEqual(light.plateOrder.fixtures.columns, ['on', 'off', 'restored'])
    for (const scene of ['near', 'floor', 'locker', 'chamber']) {
      for (const mode of modes) assert.ok(Number.isFinite(light.metrics[scene][mode].y), scene + ' ' + mode)
    }
    assert.ok(light.circuit.length && light.metrics.circuit.restored)
    for (const check of [light, camera]) assert.match(check.info.backend, suffix ? /^webgl/i : /^webgpu/i)
    const { cases } = camera
    for (const id of ['panel', 'radio', 'photo', 'peek', 'locker', 'bag', 'inspect']) {
      for (const dir of ['in', 'out']) {
        const name = id + '-' + dir
        assert.ok(cases[name], name)
        if (!suffix && ['panel', 'locker', 'peek'].includes(id))
          assert.ok(cases[name].pictures.length >= 3, name)
      }
    }
    for (const [name, row] of Object.entries(cases)) {
      assert.ok(row.frames > 1 && row.keys.length >= 2, name)
      for (const v of [row.peak, row.visiblePeak]) assert.ok(v.length === 3 && v.every(Number.isFinite), name)
      for (const id of row.pictures) {
        assert.ok(id.startsWith('camera-' + name + '-'), id)
        requireShot(id)
      }
    }
  }
  assert.deepEqual(
    Object.keys(checks.cameraTransitions.cases).sort(),
    Object.keys(checks.cameraTransitionsGL.cases).sort(),
  )
}

// Cross-check the archived readings against the same limits as exposure-regression.
export function verifyExposure(result, backend) {
  const { info, poses, regions, points, checks, warnings } = result
  const { steps, distinct } = checks.frames
  assert.ok(Number.isSafeInteger(steps) && steps > 0, 'Missing exposure steps')
  assert.equal(distinct, steps, 'Exposure samples shared a browser frame')
  assert.equal(info.backend, backend)
  assert.equal(info.software, false)
  assert.ok(Array.isArray(warnings))
  const finite = (v, keys, label) => {
    for (const key of keys.split(' ')) assert.ok(Number.isFinite(v[key]), label + '.' + key)
  }
  const vector = (v, n, label) =>
    assert.ok(Array.isArray(v) && v.length === n && v.every(Number.isFinite), label)
  const close = (a, b) => Math.abs(a - b) < 0.00001
  const delta = (a, b) => Math.abs(Math.log2(a / b))
  const round = (n) => +n.toFixed(2)
  for (const k of ['wall', 'desk', 'threshold', 'ceiling']) vector(poses[k], 4, k)
  for (const k of ['plaster', 'tile', 'black', 'scene', 'tubes', 'halo', 'far']) vector(regions[k], 4, k)
  for (const id of ['wall', 'desk']) {
    const stats = checks[id]
    finite(stats, 'fallEV peakDropY largestStepEV steadyRangeEV', id)
    const frames = ['entry', 'dark2', 'dark6', 'on025', 'on08', 'on4', 'off025', 'off2', 'off6'].map((k) => {
      const name = id + '-' + k,
        v = points[name]
      finite(
        v,
        'now elapsed torch exposure bloom luminance highlights p90 p99 peak coverage multiplier target ev samples scene clip plaster wallP95 tile contrast black',
        name,
      )
      vector(v.camera, 8, name)
      assert.ok(
        v.enabled === true &&
          v.paused === false &&
          v.locked === false &&
          v.reducedFlash === false &&
          v.pending === false &&
          v.error === null &&
          v.top === null,
        name,
      )
      assert.ok(
        v.bloom > 0 && v.exposure > 0 && v.target > 0 && Number.isInteger(v.samples) && v.samples >= 0,
        name,
      )
      assert.ok(close(v.exposure, 1.14 * v.multiplier) && close(v.multiplier, 2 ** v.ev), name)
      assert.equal(v.contrast, round(v.plaster - v.tile), name)
      return v
    })
    const [entry, mid, late, peak, easing, lit, off, rise, recovered] = frames
    assert.ok(
      frames.every((v) => v.camera.every((x, j) => Math.abs(x - entry.camera[j]) < 0.002)),
      id,
    )
    assert.ok(
      [entry, mid, late, off, rise, recovered].every((v) => v.mode === 'none' && v.torch < 0.01),
      id,
    )
    assert.ok(
      [peak, easing, lit].every(
        (v) => v.mode === 'torch' && v.torch > 0 && Math.abs(v.torch / lit.torch - 1) < 0.001,
      ),
      id,
    )
    assert.ok(
      late.samples > entry.samples + 4 &&
        lit.samples > late.samples + 4 &&
        recovered.samples > lit.samples + 4,
      id,
    )
    assert.ok(
      entry.exposure < mid.exposure &&
        mid.exposure < late.exposure &&
        entry.plaster + 2 < mid.plaster &&
        mid.plaster + 1 < late.plaster,
      id,
    )
    assert.ok(late.contrast > entry.contrast + 2 && late.scene < 48 && late.black < 13, id)
    assert.ok(
      peak.plaster > late.plaster + 65 &&
        peak.scene < 140 &&
        peak.clip < 6 &&
        peak.wallP95 < 253 &&
        lit.plaster > late.plaster + 40,
      id,
    )
    assert.equal(stats.fallEV, round(Math.log2(peak.exposure / lit.exposure)), id)
    assert.equal(stats.peakDropY, round(peak.plaster - lit.plaster), id)
    assert.ok(
      peak.exposure > easing.exposure &&
        easing.exposure > lit.exposure &&
        peak.plaster > easing.plaster + 3 &&
        easing.plaster > lit.plaster + 0.4 &&
        stats.fallEV > 0.23 &&
        peak.plaster > lit.plaster + 8,
      id + ' dimming',
    )
    assert.ok(
      off.exposure < rise.exposure &&
        rise.exposure < recovered.exposure &&
        off.plaster + 1 < rise.plaster &&
        rise.plaster + 0.7 < recovered.plaster &&
        recovered.contrast > off.contrast + 1,
      id,
    )
    assert.ok(recovered.black < 13 && Math.abs(recovered.plaster - late.plaster) < 5, id)
    assert.ok(
      stats.largestStepEV >= 0 &&
        stats.largestStepEV < 0.36 &&
        stats.steadyRangeEV >= 0 &&
        stats.steadyRangeEV < 0.08,
      id,
    )
  }
  for (const [key, p] of Object.entries(points))
    assert.ok(Number.isFinite(p.wallP95) && p.wallP95 >= 0 && p.wallP95 <= 255, key + ' wallP95')
  const { pause, pulse, lock, bloom } = checks
  finite(pause, 'before paused resumed settled', 'pause')
  finite(pulse, 'before peak after', 'pulse')
  finite(lock, 'before locked unlocked', 'lock')
  assert.ok(
    close(pause.before, pause.paused) &&
      delta(pause.before, pause.resumed) < 0.12 &&
      pause.settled > pause.resumed * 1.1,
    'pause',
  )
  assert.ok(delta(pulse.before, pulse.after) < 0.23 && pulse.peak > 0, 'pulse')
  assert.ok(
    close(lock.before, lock.locked) && lock.unlocked > 0 && lock.unlocked < lock.locked * 0.92,
    'lock',
  )
  finite(bloom, 'haloGain farGain opaqueHUD changedHUD', 'bloom')
  assert.ok(Number.isInteger(bloom.opaqueHUD) && bloom.opaqueHUD > 30 && bloom.changedHUD === 0, 'HUD')
  const [on, off, restored] = ['bloom-on', 'bloom-off', 'bloom-restored'].map((k) => points[k])
  for (const p of [on, off, restored]) {
    finite(p, 'exposure now samples bloom tubes halo far', 'bloom')
    assert.ok(
      p.locked && p.enabled && close(p.exposure, 1.14) && p.now === on.now && p.samples === on.samples,
      'bloom lock',
    )
  }
  assert.equal(bloom.haloGain, round(on.halo - off.halo))
  assert.equal(bloom.farGain, round(on.far - off.far))
  assert.ok(
    on.bloom > 0 &&
      off.bloom === 0 &&
      close(on.bloom, restored.bloom) &&
      on.tubes > 180 &&
      off.tubes > 175 &&
      bloom.haloGain > 5 &&
      bloom.haloGain > Math.abs(bloom.farGain) * 3 &&
      Math.abs(on.halo - restored.halo) < 0.5,
    'bloom locality',
  )
}

export function verifyBeam({ beam, sweep08, auto }) {
  const near = (v, w) => Number.isFinite(v) && Math.abs(v - w) < 1e-5
  const round = (x) => +x.toFixed(2)
  const modes = ['none', 'torch', 'lantern', 'lighter']
  for (const [i, mode] of modes.entries()) {
    const sample = auto[mode],
      s = sweep08[mode]
    assert.ok(
      sample.enabled === true &&
        sample.locked === false &&
        sample.error === null &&
        Number.isFinite(sample.exposure) &&
        sample.exposure > 0 &&
        Number.isFinite(sample.y) &&
        Number.isInteger(sample.samples),
      mode + ' auto',
    )
    assert.ok(
      sample.eye[0] < -6.15 && Math.hypot(...sample.eye.map((v, j) => v - auto.none.eye[j])) < 0.002,
      mode + ' contact pose',
    )
    assert.ok(Math.abs(s.repeat.y - s.first) < 4 && Math.abs(s.next.y - s.first) < 8, mode + ' first draw')
    assert.ok(
      s.samples.length === 21 &&
        s.samples.at(-1).eye[0] > 2.15 &&
        s.samples.every((r) => r.mode === mode && r.blackout && Number.isFinite(r.y)),
      mode + ' sweep08',
    )
    for (const pose of ['near', 'wall']) {
      const view = beam.views[pose][mode]
      assert.ok(
        view.locked === true && near(view.multiplier, 1) && near(view.exposure, 1.14),
        pose + ' ' + mode + ' exposure',
      )
      if (!i) continue
      assert.ok(
        !view.blocked && view.gain > [0, 85, 55, 30][i] && view.area > 65 && view.fill > 70,
        mode + ' beam',
      )
      const m = beam.independence[pose + '-' + mode]
      assert.ok(
        m.shift > 0.01 && m.source < 0.001 && m.axis < 0.002 && m.power < 0.02 && m.room < 1.6,
        mode + ' independence',
      )
    }
    if (!i) continue
    const min = [0, 80, 44, 20][i]
    const motion = beam.motion[mode]
    assert.ok(motion.minimum > min && motion.jump < 39 && motion.samples.length === 60, mode + ' motion')
    assert.ok(sample.y > auto.none.y + [0, 55, 35, 18][i] && sample.y < 245, mode + ' auto gain')
    const gains = s.samples.map((r, j) => round(r.y - sweep08.none.samples[j].y))
    assert.deepEqual(s.gains, gains)
    assert.equal(s.minimum, Math.min(...gains))
    assert.equal(s.jump, round(Math.max(...gains.slice(1).map((v, j) => Math.abs(v - gains[j])))))
    assert.ok(s.minimum > min && s.jump < 30, mode + ' sweep08 gain')
  }
}
