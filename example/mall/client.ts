import { FrameTrace, type CaptureSummary } from '../../src/runtime/profile'
import type { SceneRenderer } from '../../src/runtime/renderer'
import { cameraAt, type Profile, type View } from './reference'
import { cameraInput, Mechanisms } from './simulation'
import { Dashboard } from './dashboard'
import { Game, STILL } from './game'
import { measure, type Host, type Report } from './benchmark'
import { Soundscape, type Sink } from './audio'
import type { Mall } from './layout'

export interface ClientOptions {
  profile: Profile
  host: Host
  renderer: SceneRenderer
  mall: Mall
  fingerprint: string
  build: string
  locked?: boolean
  engine?: string
  revision?: string | null
  makeSink?: () => Sink
  save: (report: Report) => void
  touch?: boolean
  muted?: boolean
}

export class Client {
  readonly dashboard = new Dashboard()
  private menuMotion: Mechanisms
  private game?: Game
  private inspector = false
  private stats?: CaptureSummary
  private capture = new FrameTrace()
  private keys = new Set<string>()
  private dx = 0
  private dy = 0
  private clock = 0
  private last = 0
  private abort = false
  private audio?: Soundscape
  private audioMs: number | null = null
  private pendingReport?: Report
  private requested = false
  choice = 0
  muted = false
  paused = false
  mode: 'title' | 'play' | 'bench' | 'done' = 'title'
  analog = [0, 0]
  constructor(readonly opts: ClientOptions) {
    this.menuMotion = new Mechanisms(opts.mall)
    this.muted = !!opts.muted
  }
  get state() {
    return this.game?.observe()
  }
  get report() {
    return this.pendingReport
  }
  private sound() {
    if (this.audio) {
      this.audio.dispose()
      this.audio = undefined
    }
    if (!this.muted && this.opts.makeSink && this.game) {
      try {
        this.audio = new Soundscape(this.opts.mall, this.opts.makeSink())
        this.game.onCue = this.audio.cue
      } catch (error) {
        this.muted = true
        console.warn('Sound unavailable', error)
      }
    }
    if (this.game && !this.audio) this.game.onCue = undefined
  }
  private home() {
    this.game?.dispose()
    this.game = undefined
    this.audio?.dispose()
    this.audio = undefined
    this.mode = 'title'
    this.paused = false
    this.pendingReport = undefined
    this.release()
  }
  private select() {
    if (this.choice === 2) {
      this.muted = !this.muted
      return
    }
    this.menuMotion.dispose()
    this.release()
    if (this.choice === 1) {
      this.requested = true
      return
    }
    this.mode = 'play'
    this.game = new Game(this.opts.mall, (id) => this.opts.renderer.residency.track(id))
    this.sound()
  }
  press(key: string) {
    if (this.mode === 'bench') {
      if (key === 'Escape') this.abort = true
      return
    }
    if (key === 'KeyM') {
      this.muted = !this.muted
      this.sound()
      return
    }
    if (key === 'KeyP') {
      this.inspector = !this.inspector
      return
    }
    if (this.mode === 'title') {
      if (key === 'ArrowUp' || key === 'KeyW') this.choice = (this.choice + 2) % 3
      if (key === 'ArrowDown' || key === 'KeyS') this.choice = (this.choice + 1) % 3
      if (key === 'KeyB') {
        this.choice = 1
        this.select()
      }
      if (['Enter', 'Space', 'KeyE'].includes(key)) this.select()
      return
    }
    if (this.mode === 'done') {
      if (key === 'KeyJ' && this.pendingReport) this.opts.save(this.pendingReport)
      else if (key === 'Enter' || key === 'Escape') this.home()
      return
    }
    const game = this.game!
    if (game.panel === 'end' && ['Enter', 'Space', 'KeyE', 'Escape'].includes(key)) {
      this.home()
      return
    }
    if (key === 'Escape' && (game.panel === 'walk' || this.paused)) {
      this.paused = !this.paused
      this.release()
      return
    }
    if (this.paused) {
      if (key === 'KeyQ') this.home()
      return
    }
    game.press(key)
    this.keys.add(key)
  }
  keyUp(key: string) {
    this.keys.delete(key)
  }
  release() {
    this.keys.clear()
    this.dx = this.dy = 0
    this.analog = [0, 0]
  }
  blur() {
    this.release()
    if (this.mode === 'play') this.paused = true
    if (this.mode === 'bench') this.abort = true
  }
  hover(x: number, y: number) {
    if (this.mode !== 'title') return
    if (x >= 72 && x < 465 && y >= 408 && y < 579) this.choice = Math.floor((y - 408) / 57)
  }
  click(x: number, y: number) {
    if (this.mode === 'title') {
      if (x >= 72 && x < 465 && y >= 408 && y < 579) {
        this.hover(x, y)
        this.select()
      }
    } else if (this.mode === 'done') this.press(y > 530 ? 'KeyJ' : 'Enter')
    else if (this.mode === 'play' && this.game?.panel === 'lift' && x > 442 && x < 840 && y > 212 && y < 505) {
      this.game.selection = 4 - Math.floor((y - 212) / 42)
      this.press('KeyE')
    } else if (this.mode === 'play' && this.paused) this.press('Escape')
  }
  mouse(dx: number, dy: number) {
    this.dx += dx
    this.dy += dy
  }
  private tick(dt: number) {
    const game = this.game!
    if (this.paused) return cameraInput(game.view, game.time)
    const key = (code: string) => Number(this.keys.has(code))
    const input = {
      forward: key('KeyW') - key('KeyS') - this.analog[1],
      strafe: key('KeyD') - key('KeyA') + this.analog[0],
      sprint: !!(key('ShiftLeft') || key('ShiftRight')),
      turn: this.dx * 0.0031 + dt * 2.15 * (key('ArrowRight') - key('ArrowLeft')),
      pitch: -this.dy * 0.0029 + dt * 1.63 * (key('ArrowUp') - key('ArrowDown')),
    }
    this.dx = this.dy = 0
    const cam = game.step(dt, input)
    if (this.audio) {
      const start = performance.now()
      this.audio.update(game)
      this.audioMs = performance.now() - start
    }
    return cam
  }

  /** The interactive run records display pacing, separate from uncapped CLI throughput. */
  private async benchmark() {
    this.mode = 'bench'
    this.abort = false
    const o = this.opts
    const host = { ...o.host, mode: 'presented' as const, interrupted: () => this.abort || !!o.host.interrupted?.() }
    try {
      this.pendingReport = await measure(host, o.renderer, o.mall, {
        profile: o.profile,
        cache: 'interactive',
        iteration: 1,
        fingerprint: o.fingerprint,
        locked: o.locked,
        revision: o.revision,
        engine: o.engine,
        build: o.build,
        startupMs: null,
        overlay: (l) => this.dashboard.benchmark(l),
      })
      this.mode = 'done'
    } catch (error) {
      if (!this.abort && !o.host.interrupted?.()) throw error
      this.home()
    }
    this.last = 0
  }

  async draw() {
    if (this.requested) {
      this.requested = false
      await this.benchmark()
      return
    }
    const o = this.opts,
      s = performance.now()
    const frameMs = this.last === 0 ? 1000 / 60 : Math.max(s - this.last, 0.01)
    const dt = Math.min(frameMs / 1000, 0.1)
    this.audioMs = null
    this.last = s
    this.clock += dt
    let cam, overlay: Float32Array<ArrayBuffer>
    if (this.mode === 'play') {
      cam = this.tick(dt)
      overlay = this.dashboard.game(this.game!, this.inspector ? this.stats : undefined, this.paused, this.muted)
    } else {
      const shot: View = {
        ...cameraAt(0),
        eye: [-21 + 2 * Math.sin(this.clock * 0.13), 26.35, 18.19],
        look: [-4 + 1.6 * Math.sin(this.clock * 0.23), 12.8, -5.5],
        torch: false,
        light: 'closing',
      }
      this.menuMotion.update(this.clock, (i) => ({ height: 6 + 15 * Math.sin(this.clock * 0.19 + i), open: 0 }))
      cam = cameraInput(shot, this.clock)
      cam.power = [0.12, 0.32, 0.035, 0]
      cam.fog = [0.013, 0.025, 0.044, 0.009]
      overlay = this.pendingReport
        ? this.dashboard.done(this.pendingReport)
        : this.dashboard.menu(this.clock, o.profile, o.host.backend, this.choice, this.muted, !!o.touch)
      if (this.inspector && this.stats && !this.pendingReport) {
        this.dashboard.stats(this.stats)
        overlay = this.dashboard.finish()
      }
    }
    const sim = performance.now() - s
    const job = o.renderer.render(cam, o.host.output(), overlay)
    o.host.present?.()
    const mainMs = performance.now() - s
    const gpu = await job.ready
    o.host.health?.()
    this.capture.record(
      {
        frameMs,
        mainMs,
        simulationMs: sim,
        physicsMs: this.paused ? 0 : (this.game?.physicsMs ?? 0),
        audioMs: this.audioMs,
        activeBodies: this.game?.stock.active ?? 0,
        contacts: this.game?.stock.contacts ?? 0,
        audioVoices: this.audio?.active ?? null,
        processBytes: null,
        heapBytes: null,
      },
      job,
      gpu,
    )
    if (this.capture.count >= 45) {
      this.stats = this.capture.summarize()
      this.capture = new FrameTrace()
    }
  }
  dispose() {
    this.home()
    this.menuMotion.dispose()
  }
}

export function stepAgent(
  game: Game,
  command: { press?: string; frames?: number; follow?: boolean; input?: Partial<typeof STILL> },
) {
  const frames = command.frames ?? 1
  if (!Number.isInteger(frames) || frames < 0 || frames > 3600) throw new RangeError('frames must be 0..3600')
  if (!command || typeof command !== 'object' || Array.isArray(command)) throw new TypeError('Expected an object')
  for (const [key, value] of Object.entries(command.input ?? {})) {
    if (!Object.hasOwn(STILL, key) || (key === 'sprint' ? typeof value !== 'boolean' : !Number.isFinite(value))) {
      throw new TypeError('Invalid input ' + key)
    }
  }
  if (command.press) game.press(command.press)
  for (let tick = 0; tick < frames; tick++) {
    const input = { ...STILL, ...command.input }
    if (command.follow) {
      if (
        !game.walking ||
        (game.target.label.startsWith('LIFT') && game.prompt.includes('CALL LIFT')) ||
        game.prompt.includes(game.objective)
      )
        break
      const guide = game.guidance
      input.turn = Math.max(-0.14, Math.min(0.14, guide.bearing))
      input.forward = Math.abs(guide.bearing) < 0.16 ? 1 : 0
    }
    game.step(1 / 60, input)
  }
  return game.observe()
}
