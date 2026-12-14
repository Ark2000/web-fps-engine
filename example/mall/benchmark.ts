import { FrameTrace, distribution, type FrameInfo, type CaptureSummary } from '../../src/runtime/profile'
import type { SceneRenderer, Submission } from '../../src/runtime/renderer'
import type { GpuCaps } from '../../src/runtime/device'
import { DURATION, LEVELS, PHASES, SEED, VERSION, THRESHOLDS, phaseAt, renderOptions, type Profile } from './reference'
import { RouteAudio } from './audio'
import { Replay } from './simulation'
import type { Mall } from './layout'

export interface SampleMemory {
  processBytes: number | null
  heapBytes: number | null
}
export interface Host {
  backend: string
  machine: string
  system?: {
    os: string
    version: string
    cpu: string | null
    threads: number
    mobile: boolean
    timer?: { requestedMs: number; resolutionPolicy: 'system' | 'honor' }
  }
  device: GpuCaps
  mode: 'throughput' | 'presented'
  output(): GPUTextureView
  present?(): void
  next?(): Promise<void>
  memory(): SampleMemory
  gc?(start: number, end: number): number[]
  interrupted?(): boolean
  health?(): void
  onPhase?(label: string): void
}
export interface Run {
  profile: Profile
  cache: 'cold' | 'warm' | 'interactive'
  iteration: number
  duration?: number
  trace?: boolean
  startupMs: number | null
  binaryBytes?: number
  fingerprint: string
  build: string
  locked?: boolean
  smoke?: boolean
  engine?: string
  revision?: string | null
  overlay?: (progress: Live) => Float32Array<ArrayBuffer>
}
export interface Live {
  phase: number
  time: number
  recent?: CaptureSummary
}
interface Pending {
  host: FrameInfo
  submission: Submission
  phase: number
  start: number
}
const round = (n: number) => Math.round(n * 1000) / 1000

/** Logical time follows the wall clock. CPU and GPU are allowed to overlap by one frame.
 * Frame i is charged the interval to the next submission, with a final GPU drain. */
export async function measure(host: Host, renderer: SceneRenderer, mall: Mall, run: Run) {
  const setup = performance.now()
  const duration = run.duration ?? DURATION
  if (!(duration > 0 && Number.isFinite(duration))) throw new RangeError('Expected a positive capture duration')
  const definition = THRESHOLDS[run.profile]
  const state = new Replay(mall)
  const sound = new RouteAudio(mall)
  const trace = new FrameTrace()
  const inventory = mall.inventory()
  const frameIds = Array(PHASES.length).fill(-1) as number[]
  const memory: { seconds: number; processBytes: number | null; heapBytes: number | null }[] = []
  const live: Live = { phase: 0, time: 0 }
  let prev: Pending | undefined,
    prevPhase = -1,
    updateAt = 0,
    memoryAt = 0
  const beginMem = host.memory()
  let start = 0,
    firstComplete = 0
  try {
    if (host.next) await host.next()
    start = performance.now()
    for (;;) {
      if (host.interrupted?.()) throw new Error('Capture interrupted. Discarding the partial run.')
      host.health?.()
      const now = performance.now()
      const elapsed = (now - start) / 1000
      if (elapsed >= duration && prev) break
      const seconds = Math.min(DURATION, (elapsed * DURATION) / duration)
      const phase = phaseAt(seconds)
      if (phase !== prevPhase) {
        frameIds[phase] = trace.count + (prev ? 1 : 0)
        host.onPhase?.(PHASES[phase].join('  '))
        prevPhase = phase
      }
      if (prev) prev.host.frameMs = now - prev.start
      const simStart = performance.now()
      const camera = state.frame(seconds)
      const audioStart = performance.now()
      const audioVoices = sound.advance(seconds)
      const audioMs = performance.now() - audioStart
      const sim = performance.now() - simStart
      let sample: SampleMemory = { processBytes: null, heapBytes: null }
      if (elapsed >= memoryAt) {
        sample = host.memory()
        memory.push({ seconds: round(elapsed), ...sample })
        memoryAt = elapsed + 1
      }
      live.phase = phase
      live.time = seconds
      if (run.overlay && trace.count > 0 && elapsed >= updateAt) {
        live.recent = trace.summarize(Math.max(0, trace.count - 120))
        updateAt = elapsed + 0.5
      }
      const submission = renderer.render(camera, host.output(), run.overlay?.(live))
      host.present?.()
      const hostData: FrameInfo = {
        frameMs: 0,
        readbackWaitMs: 0,
        mainMs: performance.now() - now,
        simulationMs: sim,
        physicsMs: state.physicsMs,
        activeBodies: state.stock.active,
        contacts: state.stock.contacts,
        ...sample,
        audioVoices,
        audioMs,
      }
      if (!prev)
        submission.ready.then(
          () => {
            firstComplete = performance.now() - start
          },
          () => {},
        )
      if (prev) {
        // We await the previous submission while the current frame's clock is running.
        const waitStart = performance.now()
        const gpu = await prev.submission.ready
        hostData.readbackWaitMs = performance.now() - waitStart
        trace.record(prev.host, prev.submission, gpu)
      }
      prev = { host: hostData, submission, phase, start: now }
      if (host.next) await host.next()
    }
    if (!prev) throw new Error('No completed frames')
    const drainStart = performance.now()
    const gpu = await prev.submission.ready
    const finish = performance.now()
    prev.host.readbackWaitMs = (prev.host.readbackWaitMs ?? 0) + (finish - drainStart)
    prev.host.frameMs = finish - prev.start
    trace.record(prev.host, prev.submission, gpu)
    host.health?.()
    const endMem = host.memory()
    const summary = trace.summarize()
    const phases = Object.fromEntries(
      PHASES.map(([id, label], i) => {
        const a = frameIds[i],
          b = frameIds.slice(i + 1).find((v) => v >= 0) ?? trace.count
        return [id, a >= 0 && a < b ? { label, firstFrame: a, ...trace.summarize(a, b) } : null]
      }),
    )
    const gc = host.gc?.(start, finish)
    const { options: o, resources: r } = renderer
    const actual = summary.metrics
    const reasons = Object.entries({
      unlocked: !run.locked,
      diagnostic: !!run.smoke,
      shortRun: duration !== DURATION,
      quality: !matchesQuality(o, run.profile),
      tier: definition.tier !== mall.tier,
      incomplete: !frameIds.every((v) => v >= 0),
      droppedPages: actual.missingInstances?.max !== 0,
      bodies: actual.activeBodies?.max !== LEVELS[mall.tier].bodies,
      presentation: host.mode !== 'throughput' || !!run.overlay,
      cache: run.cache === 'interactive',
      fallback: host.device.fallback !== false,
      deviceClass: run.profile.startsWith('mobile') && !host.system?.mobile,
      empty: !(actual.visible?.max && actual.triangles?.max && actual.audioVoices?.max),
    })
      .filter(([, invalid]) => invalid)
      .map(([name]) => name)
    const official = reasons.length === 0
    const compatible = definition.tier === 'standard' && o.width === 1280 && o.height === 720
    return {
      schema: 1,
      reference: VERSION,
      seed: SEED,
      workload: run.fingerprint,
      build: run.build,
      locked: !!run.locked,
      engine: run.engine ?? null,
      revision: run.revision ?? null,
      profile: run.profile,
      tier: mall.tier,
      cache: run.cache,
      iteration: run.iteration,
      platform: {
        runtime: definition.runtime,
        system: host.system ?? null,
        backend: host.backend,
        mode: host.mode,
        machine: host.machine,
        adapter: host.device,
      },
      settings: {
        ...o,
        overlay: !!run.overlay,
        durationSeconds: duration,
        routeSeconds: DURATION,
        maxFramesInFlight: 2,
        vsync: host.mode === 'throughput' ? false : null,
        frameCap: null,
        timebase: 'elapsed wall time, fixed 60 Hz physics',
        audio: '24 kHz spatial stereo mix, no hardware pacing',
      },
      scope: {
        cold: 'new process/page with empty application residency; driver and OS caches uncontrolled',
        warm: 'same device, atlas, compiled pipelines and LRU after full traversal',
      },
      inventory,
      audio: sound.summary(),
      summary,
      phases,
      trace: run.trace ? trace.export() : undefined,
      startup: {
        beforeCaptureMs: run.startupMs !== null ? round(run.startupMs + start - setup) : null,
        firstCompletedFrameMs: round(firstComplete || finish - start),
        firstRenderedMs:
          run.startupMs !== null ? round(run.startupMs + start - setup + (firstComplete || finish - start)) : null,
        compressedWebBytes: run.binaryBytes ?? null,
      },
      memory: {
        textureBytes: r.textureBytes,
        bufferBytes: r.bufferBytes,
        allocations: { textures: r.textures.length, buffers: r.buffers.length },
        trackedGpuBytes: r.textureBytes + r.bufferBytes,
        offscreenTargetBytes: host.mode === 'throughput' ? o.width * o.height * 4 : null,
        physicalGpuBytes: null,
        begin: beginMem,
        end: endMem,
        samples: memory,
      },
      gc: gc ? { count: gc.length, pausesMs: distribution(Float64Array.from(gc)) } : null,
      unavailable: {
        ...(!host.device.timestamps ? { gpu: 'timestamp-query unavailable' } : {}),
        ...(summary.metrics.gpuMs === null && host.device.timestamps ? { gpu: 'no valid timestamps returned' } : {}),
        ...(endMem.processBytes === null ? { processBytes: 'host has no process RSS API' } : {}),
        ...(endMem.heapBytes === null ? { heapBytes: 'host has no JS heap counter' } : {}),
        ...(!gc ? { gc: 'host does not expose GC events' } : {}),
        physicalGpuBytes: 'driver allocation and residency are not exposed, byte counts cover engine-owned resources',
        uploadMs: 'CPU queue-write duration only, GPU transfers may overlap rendering',
      },
      acceptance: {
        eligible: official,
        reasons,
        targets: definition,
        commonStandard720p: compatible,
        fps: official ? summary.fps >= definition.fps : null,
        p99: official ? actual.frameMs!.p99 <= definition.p99 : null,
        warmHitches: official && run.cache === 'warm' ? summary.over50ms === 0 : null,
        trackedBudget:
          definition.memoryMiB !== null && definition.runtime === 'native'
            ? r.textureBytes + r.bufferBytes <= definition.memoryMiB * 1048576
            : null,
        score: official
          ? round(100 * Math.min(summary.fps / definition.fps, definition.p99 / actual.frameMs!.p99))
          : null,
      },
    }
  } finally {
    sound.dispose()
    state.dispose()
  }
}
export type Report = Awaited<ReturnType<typeof measure>>

function matchesQuality(options: SceneRenderer['options'], profile: Profile) {
  const expected = renderOptions(profile)
  return Object.keys(expected).every((k) => {
    const key = k as keyof typeof expected
    return JSON.stringify(options[key]) === JSON.stringify(expected[key])
  })
}

export function pairReports(native: Report, web: Report) {
  if (
    !native.acceptance.eligible ||
    !web.acceptance.eligible ||
    native.platform.runtime !== 'native' ||
    web.platform.runtime !== 'web' ||
    native.cache !== web.cache ||
    native.platform.machine !== web.platform.machine ||
    native.platform.adapter.vendor !== web.platform.adapter.vendor ||
    native.engine !== web.engine ||
    !native.locked ||
    !web.locked ||
    native.workload !== web.workload ||
    native.tier !== web.tier ||
    !matchesQuality(native.settings, web.profile) ||
    !matchesQuality(web.settings, native.profile) ||
    native.settings.durationSeconds !== DURATION ||
    web.settings.durationSeconds !== DURATION ||
    native.settings.overlay ||
    web.settings.overlay ||
    native.seed !== web.seed ||
    JSON.stringify(native.inventory) !== JSON.stringify(web.inventory)
  ) {
    throw new Error('Efficiency requires eligible native and web runs on the same machine, workload, cache and quality')
  }
  return {
    cache: native.cache,
    nativeFps: native.summary.fps,
    webFps: web.summary.fps,
    nativeP99Ms: native.summary.metrics.frameMs!.p99,
    webP99Ms: web.summary.metrics.frameMs!.p99,
    nativeScore: native.acceptance.score,
    webScore: web.acceptance.score,
    webToNativeFpsPercent: round((web.summary.fps / native.summary.fps) * 100),
    p99DeltaMs: round(web.summary.metrics.frameMs!.p99 - native.summary.metrics.frameMs!.p99),
  }
}
