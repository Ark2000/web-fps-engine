import type { Host, Run } from './benchmark'
import type { Mall } from './layout'
import type { SceneRenderer, Submission } from '../../src/runtime/renderer'
import { distribution } from '../../src/runtime/profile'
import { DURATION, VERSION, SEED } from './reference'
import { Replay } from './simulation'
import { RouteAudio } from './audio'

export const SOAK_SECONDS = 1200

export function retention(samples: (number | null)[]) {
  // Compare like-for-like points at the end of complete traversals after two warm-up laps.
  const first = samples[1],
    last = samples.at(-1)
  if (samples.length < 3 || !first || !last) return null
  const growthPercent = 100 * (last / first - 1)
  return { fromLap: 2, toLap: samples.length, first, last, growthPercent, withinFivePercent: growthPercent <= 5 }
}

class Window {
  frames: number[] = []
  gpu: number[] = []
  hitches = 0
  missing = 0
  add(dt: number, gpu: number | null, missing: number) {
    this.frames.push(dt)
    if (gpu !== null) this.gpu.push(gpu)
    if (dt > 50) this.hitches++
    this.missing += missing
  }
  summarize() {
    const elapsedMs = this.frames.reduce((a, b) => a + b, 0)
    return {
      frames: this.frames.length,
      elapsedMs,
      fps: elapsedMs ? (1000 * this.frames.length) / elapsedMs : null,
      frameMs: distribution(Float64Array.from(this.frames)),
      gpuMs: distribution(Float64Array.from(this.gpu)),
      over50ms: this.hitches,
      missingInstances: this.missing,
    }
  }
}

/** Fixed 1x camera clock. Only one minute and one traversal of samples are live, independent of test length. */
export async function thermal(
  host: Host,
  renderer: SceneRenderer,
  mall: Mall,
  run: Run,
  progress?: (seconds: number) => void,
) {
  const seconds = run.duration ?? SOAK_SECONDS
  if (!(seconds > 0 && seconds <= SOAK_SECONDS)) throw new RangeError('Invalid soak duration')
  let replay = new Replay(mall)
  const sound = new RouteAudio(mall)
  type Segment = ReturnType<Window['summarize']> & { memory: ReturnType<Host['memory']> }
  const minutes: (Segment & { minute: number })[] = [],
    laps: (Segment & { lap: number; complete: boolean })[] = []
  let minute = new Window(),
    lap = new Window()
  let minuteId = 0,
    lapId = 0,
    nextUpdate = 0
  let pending: { submission: Submission; begin: number } | undefined
  const record = async (frame: NonNullable<typeof pending>, end?: number) => {
    const sample = await frame.submission.ready
    const dt = (end ?? performance.now()) - frame.begin
    minute.add(dt, sample.gpuMs, frame.submission.stream.missed)
    lap.add(dt, sample.gpuMs, frame.submission.stream.missed)
  }
  const finishMinute = () => minutes.push({ minute: minuteId + 1, ...minute.summarize(), memory: host.memory() })
  const finishLap = (complete: boolean) =>
    laps.push({ lap: lapId + 1, complete, ...lap.summarize(), memory: host.memory() })
  const start = performance.now()
  try {
    for (;;) {
      if (host.interrupted?.()) throw new Error('Sustained run interrupted. Keep the application in the foreground.')
      host.health?.()
      const now = performance.now(),
        elapsed = (now - start) / 1000
      if (elapsed >= seconds && pending) break
      const id = Math.floor(elapsed / DURATION),
        block = Math.floor(elapsed / 60)
      const changed = id !== lapId || block !== minuteId
      if (changed && pending) {
        await record(pending, now)
        pending = undefined
        if (block !== minuteId) {
          finishMinute()
          minuteId = block
          minute = new Window()
        }
        if (id !== lapId) {
          finishLap(true)
          lapId = id
          lap = new Window()
          replay.dispose()
          replay = new Replay(mall)
          sound.reset()
        }
      }
      const time = elapsed % DURATION
      const camera = replay.frame(time)
      sound.advance(time)
      if (elapsed >= nextUpdate) {
        progress?.(elapsed)
        nextUpdate = Math.floor(elapsed) + 1
      }
      const submission = renderer.render(camera, host.output())
      host.present?.()
      if (pending) await record(pending, now)
      pending = { submission, begin: now }
      if (host.next) await host.next()
    }
    if (pending) await record(pending)
    const elapsedMs = performance.now() - start
    host.health?.()
    finishMinute()
    finishLap(seconds >= (lapId + 1) * DURATION)
    const complete = laps.filter((item) => item.complete)
    const compared = complete.length >= 3 ? [complete[1], complete.at(-1)!] : null
    return {
      schema: 1,
      kind: 'sustained',
      reference: VERSION,
      seed: SEED,
      workload: run.fingerprint,
      locked: !!run.locked,
      revision: run.revision ?? null,
      engine: run.engine ?? null,
      build: run.build,
      profile: run.profile,
      tier: mall.tier,
      settings: renderer.options,
      system: host.system ?? null,
      device: host.device,
      machine: host.machine,
      backend: host.backend,
      mode: host.mode,
      seconds,
      elapsedMs,
      complete20Minutes: elapsedMs >= SOAK_SECONDS * 1000 && !run.smoke,
      minutes,
      laps,
      temperatureC: null,
      fpsChangePercent: compared ? 100 * (compared[1].fps! / compared[0].fps! - 1) : null,
      memory: {
        process: retention(complete.map((s) => s.memory.processBytes)),
        heap: retention(complete.map((s) => s.memory.heapBytes)),
      },
      scope:
        'Same route and events at real time, sampled after each traversal. Live process and heap readings include GC variation. Temperature requires device telemetry.',
    }
  } finally {
    sound.dispose()
    replay.dispose()
  }
}
