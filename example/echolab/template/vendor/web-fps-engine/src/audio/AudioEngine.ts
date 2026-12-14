/**
 * AudioEngine: buses, master dynamics, convolution reverb send, pooled spatial voices, listener, occlusion,
 * and the dialogue queue.
 *
 * Graph:
 *   voice chain: source → gain → lowpass → [panner] → bus ─┐
 *                               └→ send ─→ convolver → reverbReturn → master
 *   bus (music|sfx|voice|ambience): gain → [duck gain (music, ambience)] → master
 *   master: gain → compressor → limiter → destination
 *
 * Hot-path writes (listener, panner positions, occlusion) assign `AudioParam.value` directly, so no automation
 * events accumulate frame after frame. Chains (gain + filter + panner + send) are pooled and fully reset on
 * reuse; source nodes are one-shot and disconnected as soon as they end.
 */
import { createImpulse, mulberry32, type ImpulseOptions } from './impulse'
import { VoiceQueue, type VoicePlayback } from './VoiceQueue'

export type BusName = 'master' | 'music' | 'sfx' | 'voice' | 'ambience'
export type ChannelBus = Exclude<BusName, 'master'>

export interface Vec3Like {
  x: number
  y: number
  z: number
}

export interface AudioEngineOptions {
  /** Existing context (default: a new `AudioContext`, created suspended until `unlock()`). */
  ctx?: AudioContext
  /** Buses to create besides master (default all four). */
  buses?: BusName[]
  /** Reverb IR; omit for no reverb send. */
  reverb?: ImpulseOptions
  /** Wet return level (default 1). */
  reverbLevel?: number
  /** Spatial panning model (default 'HRTF'; 'equalpower' is cheaper on mobile). */
  panning?: PanningModelType
  /** Concurrent one-shot cap; the oldest non-loop voice is stolen beyond it (default 32). */
  maxVoices?: number
  /** Ducking level applied to music & ambience while dialogue plays (default 0.35; 1 disables). */
  duck?: number
  /** Suspend while the page is hidden (default true). */
  pauseOnHidden?: boolean
  /** Distance model defaults for spatial voices. */
  distance?: { model?: DistanceModelType; ref?: number; max?: number; rolloff?: number }
}

export interface PlayOptions {
  bus?: ChannelBus
  /** Linear gain (default 1). */
  gain?: number
  /** Playback rate (default 1). */
  rate?: number
  detune?: number
  /** World position → spatial voice through a pooled PannerNode. */
  at?: Vec3Like
  loop?: boolean
  /** Reverb send level 0..1 (default 0; spatial voices default 0.25 when a reverb exists). */
  reverb?: number
  /** Lowpass cutoff in Hz (default open). */
  lowpass?: number
  /** Start offset into the buffer, seconds. */
  offset?: number
  /** Context time to start at (default now). */
  when?: number
  /** Fade-in seconds. */
  fadeIn?: number
  refDistance?: number
  maxDistance?: number
  rolloff?: number
  onEnded?: () => void
}

export interface VoiceHandle {
  readonly id: number
  readonly playing: boolean
  readonly ended: Promise<void>
  stop(fade?: number): void
  setPosition(p: Vec3Like): void
  setGain(v: number, ramp?: number): void
  setRate(v: number): void
  setLowpass(hz: number): void
  setReverb(v: number): void
}
export type LoopHandle = VoiceHandle

interface Chain {
  gain: GainNode
  filter: BiquadFilterNode
  send: GainNode
  panner: PannerNode | null
}

interface Voice {
  id: number
  src: AudioBufferSourceNode
  chain: Chain
  bus: ChannelBus
  loop: boolean
  userGain: number
  lowpass: number
  occlusion: number
  playing: boolean
  handle: VoiceHandle
  resolve: () => void
  onEnded?: () => void
}

const OPEN_HZ = 22000
const DEFAULT_BUSES: BusName[] = ['master', 'music', 'sfx', 'voice', 'ambience']

export class AudioEngine {
  readonly ctx: AudioContext
  readonly master: GainNode
  readonly buses: Partial<Record<ChannelBus, GainNode>> = {}
  readonly compressor: DynamicsCompressorNode
  readonly limiter: DynamicsCompressorNode
  readonly voice: VoiceQueue
  convolver: ConvolverNode | null = null
  private readonly reverbReturn: GainNode
  private readonly ducks: Partial<Record<ChannelBus, GainNode>> = {}
  private readonly duckLevel: number
  private readonly panning: PanningModelType
  private readonly maxVoices: number
  private readonly dist: { model: DistanceModelType; ref: number; max: number; rolloff: number }
  private readonly poolSpatial: Chain[] = []
  private readonly poolFlat: Chain[] = []
  private readonly active = new Map<number, Voice>()
  private readonly loops = new Map<string, { v: Voice; buf: AudioBuffer }>()
  private readonly noiseCache = new Map<string, AudioBuffer>()
  private seq = 0
  private unlocked = false
  private userSuspended = false
  private hidden = false
  private readonly volumes: Partial<Record<BusName, number>> = {}
  private unlockCleanup: (() => void) | null = null
  private visCleanup: (() => void) | null = null

  constructor(o: AudioEngineOptions = {}) {
    const Ctor: typeof AudioContext | undefined =
      typeof AudioContext !== 'undefined'
        ? AudioContext
        : (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!o.ctx && !Ctor) throw new Error('wfe: Web Audio is not available')
    this.ctx = o.ctx ?? new (Ctor as typeof AudioContext)({ latencyHint: 'interactive' })
    const ctx = this.ctx
    this.panning = o.panning ?? 'HRTF'
    this.maxVoices = o.maxVoices ?? 32
    this.duckLevel = o.duck ?? 0.35
    this.dist = {
      model: o.distance?.model ?? 'inverse',
      ref: o.distance?.ref ?? 1.5,
      max: o.distance?.max ?? 60,
      rolloff: o.distance?.rolloff ?? 1,
    }

    this.limiter = ctx.createDynamicsCompressor()
    setParams(this.limiter, { threshold: -1, knee: 0, ratio: 20, attack: 0.002, release: 0.12 })
    this.compressor = ctx.createDynamicsCompressor()
    setParams(this.compressor, { threshold: -18, knee: 12, ratio: 3, attack: 0.01, release: 0.25 })
    this.master = ctx.createGain()
    this.master.connect(this.compressor)
    this.compressor.connect(this.limiter)
    this.limiter.connect(ctx.destination)

    for (const b of o.buses ?? DEFAULT_BUSES) {
      if (b === 'master') continue
      const g = ctx.createGain()
      if (b === 'music' || b === 'ambience') {
        const d = ctx.createGain()
        g.connect(d)
        d.connect(this.master)
        this.ducks[b] = d
      } else g.connect(this.master)
      this.buses[b] = g
    }

    this.reverbReturn = ctx.createGain()
    this.reverbReturn.gain.value = o.reverbLevel ?? 1
    this.reverbReturn.connect(this.master)
    if (o.reverb) this.setReverb(o.reverb)

    this.voice = new VoiceQueue({
      play: (buf) => {
        const h = this.play(buf, { bus: this.buses.voice ? 'voice' : 'sfx' })
        return { stop: () => h.stop(0.04), ended: h.ended } satisfies VoicePlayback
      },
      onDuck: (on) => this.duck(on),
    })

    if (o.pauseOnHidden !== false && typeof document !== 'undefined') {
      const onVis = (): void => {
        this.hidden = document.visibilityState === 'hidden'
        this.syncRunning()
      }
      document.addEventListener('visibilitychange', onVis)
      this.visCleanup = () => document.removeEventListener('visibilitychange', onVis)
    }
  }

  /** True once a gesture has resumed the context. */
  get isUnlocked(): boolean {
    return this.unlocked
  }

  /** Context time. */
  get now(): number {
    return this.ctx.currentTime
  }

  /** Resume the context from a user gesture (also primes iOS with a silent buffer). */
  async unlock(): Promise<void> {
    const ctx = this.ctx
    try {
      const b = ctx.createBuffer(1, 1, ctx.sampleRate)
      const s = ctx.createBufferSource()
      s.buffer = b
      s.connect(ctx.destination)
      s.onended = () => s.disconnect()
      s.start(0)
    } catch {
      /* ignore */
    }
    this.unlocked = true
    if (!this.userSuspended && !this.hidden) await ctx.resume().catch(() => undefined)
    if (ctx.state === 'running') this.unlockCleanup?.()
  }

  /** Install one-shot gesture listeners that call `unlock()` (pointerdown, keydown, touchend). */
  autoUnlock(target: EventTarget = typeof window !== 'undefined' ? window : (globalThis as unknown as EventTarget)): void {
    if (this.unlockCleanup) return
    const evs = ['pointerdown', 'keydown', 'touchend', 'mousedown']
    const h = (): void => void this.unlock()
    for (const e of evs) target.addEventListener(e, h, { capture: true, passive: true })
    this.unlockCleanup = () => {
      for (const e of evs) target.removeEventListener(e, h, { capture: true })
      this.unlockCleanup = null
    }
  }

  /** User-level pause (menus, context loss). */
  suspend(): void {
    this.userSuspended = true
    this.syncRunning()
  }

  resume(): void {
    this.userSuspended = false
    this.syncRunning()
  }

  /** Bus volume, smoothed over ~15 ms. */
  setVolume(bus: BusName, v: number): void {
    const node = bus === 'master' ? this.master : this.buses[bus]
    this.volumes[bus] = v
    if (!node) return
    const p = node.gain
    const t = this.ctx.currentTime
    p.cancelScheduledValues(t)
    p.setValueAtTime(p.value, t)
    p.setTargetAtTime(Math.max(0, v), t, 0.015)
  }

  getVolume(bus: BusName): number {
    return this.volumes[bus] ?? 1
  }

  /** Replace the reverb impulse (e.g. per zone). */
  setReverb(o: ImpulseOptions | AudioBuffer | null): void {
    if (o === null) {
      this.convolver?.disconnect()
      this.convolver = null
      return
    }
    const buf = o instanceof AudioBuffer ? o : createImpulse(this.ctx, o)
    if (!this.convolver) {
      this.convolver = this.ctx.createConvolver()
      this.convolver.connect(this.reverbReturn)
      // Existing pooled sends now have somewhere to go.
      for (const c of this.poolSpatial) c.send.connect(this.convolver)
      for (const c of this.poolFlat) c.send.connect(this.convolver)
      for (const v of this.active.values()) v.chain.send.connect(this.convolver)
    }
    this.convolver.buffer = buf
  }

  setReverbLevel(v: number): void {
    this.reverbReturn.gain.value = v
  }

  /** Shared cached white noise (mono, deterministic per seed). */
  noise(seconds = 2, seed = 7): AudioBuffer {
    const k = `${seconds}:${seed}`
    let b = this.noiseCache.get(k)
    if (!b) {
      const len = Math.max(1, Math.round(seconds * this.ctx.sampleRate))
      b = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
      const d = b.getChannelData(0)
      const r = mulberry32(seed)
      for (let i = 0; i < len; i++) d[i] = r() * 2 - 1
      this.noiseCache.set(k, b)
    }
    return b
  }

  /** Bus input node (for game-side synthesis: oscillators, procedural sfx). */
  bus(name: BusName): AudioNode {
    return name === 'master' ? this.master : (this.buses[name] ?? this.master)
  }

  /** Play a buffer. Returns a handle; one-shots clean themselves up when they end. */
  play(buf: AudioBuffer, o: PlayOptions = {}): VoiceHandle {
    const ctx = this.ctx
    const spatial = !!o.at
    if (!o.loop) this.enforceCap()
    const chain = this.takeChain(spatial)
    const busName: ChannelBus = o.bus && this.buses[o.bus] ? o.bus : this.buses.sfx ? 'sfx' : firstBus(this.buses)
    const out = this.buses[busName] ?? this.master
    ;(chain.panner ?? chain.filter).connect(out)

    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = !!o.loop
    src.playbackRate.value = o.rate ?? 1
    if (o.detune) src.detune.value = o.detune
    src.connect(chain.gain)

    const id = ++this.seq
    let resolve!: () => void
    const ended = new Promise<void>((r) => (resolve = r))
    const v: Voice = {
      id,
      src,
      chain,
      bus: busName,
      loop: !!o.loop,
      userGain: o.gain ?? 1,
      lowpass: o.lowpass ?? OPEN_HZ,
      occlusion: 0,
      playing: true,
      handle: null as unknown as VoiceHandle,
      resolve,
      onEnded: o.onEnded,
    }
    const when = o.when ?? ctx.currentTime
    if (o.fadeIn && o.fadeIn > 0) {
      chain.gain.gain.setValueAtTime(0, when)
      chain.gain.gain.linearRampToValueAtTime(v.userGain, when + o.fadeIn)
    } else chain.gain.gain.value = v.userGain
    chain.filter.frequency.value = v.lowpass
    chain.send.gain.value = o.reverb ?? (spatial && this.convolver ? 0.25 : 0)
    if (chain.panner && o.at) {
      const p = chain.panner
      p.refDistance = o.refDistance ?? this.dist.ref
      p.maxDistance = o.maxDistance ?? this.dist.max
      p.rolloffFactor = o.rolloff ?? this.dist.rolloff
      writePos(p, o.at)
    }
    src.onended = () => this.finish(v)
    v.handle = this.makeHandle(v, ended)
    this.active.set(id, v)
    src.start(when, o.offset ?? 0)
    return v.handle
  }

  /**
   * Named loop (ambience beds, machinery hum). Calling again with the same id and buffer updates gain and
   * position in place; a different buffer crossfades to it.
   */
  loop(id: string, buf: AudioBuffer, o: Omit<PlayOptions, 'loop'> & { crossfade?: number } = {}): LoopHandle {
    const cur = this.loops.get(id)
    if (cur && cur.v.playing) {
      if (cur.buf === buf) {
        if (o.gain !== undefined) cur.v.handle.setGain(o.gain, 0.1)
        if (o.at) cur.v.handle.setPosition(o.at)
        if (o.lowpass !== undefined) cur.v.handle.setLowpass(o.lowpass)
        if (o.reverb !== undefined) cur.v.handle.setReverb(o.reverb)
        return cur.v.handle
      }
      cur.v.handle.stop(o.crossfade ?? 0.5)
    }
    const h = this.play(buf, { ...o, loop: true, fadeIn: o.fadeIn ?? o.crossfade ?? (cur ? 0.5 : 0) })
    const v = this.active.get(h.id) as Voice
    this.loops.set(id, { v, buf })
    return h
  }

  stopLoop(id: string, fade = 0.3): void {
    const cur = this.loops.get(id)
    if (!cur) return
    this.loops.delete(id)
    cur.v.handle.stop(fade)
  }

  getLoop(id: string): LoopHandle | null {
    const cur = this.loops.get(id)
    return cur && cur.v.playing ? cur.v.handle : null
  }

  /** Stop everything (optionally only one bus). */
  stopAll(bus?: ChannelBus, fade = 0.05): void {
    for (const v of [...this.active.values()]) if (!bus || v.bus === bus) v.handle.stop(fade)
    if (!bus || bus === 'voice') this.voice.stop()
  }

  /** Listener pose. Direct `.value` writes: zero automation events per frame. */
  setListener(pos: Vec3Like, fwd: Vec3Like, up: Vec3Like = UP): void {
    const l = this.ctx.listener
    if (l.positionX) {
      l.positionX.value = pos.x
      l.positionY.value = pos.y
      l.positionZ.value = pos.z
      l.forwardX.value = fwd.x
      l.forwardY.value = fwd.y
      l.forwardZ.value = fwd.z
      l.upX.value = up.x
      l.upY.value = up.y
      l.upZ.value = up.z
    } else {
      l.setPosition(pos.x, pos.y, pos.z)
      l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z)
    }
  }

  /** Occlusion 0..1: lowpass (22 kHz → ~500 Hz, exponential) plus up to −8 dB. */
  occlude(h: VoiceHandle, amount: number): void {
    const v = this.active.get(h.id)
    if (!v) return
    const a = amount < 0 ? 0 : amount > 1 ? 1 : amount
    if (Math.abs(a - v.occlusion) < 1e-3) return
    v.occlusion = a
    this.applyFilter(v)
    v.chain.gain.gain.value = v.userGain * (1 - 0.6 * a)
  }

  dispose(): void {
    this.stopAll(undefined, 0)
    this.unlockCleanup?.()
    this.visCleanup?.()
    void this.ctx.close().catch(() => undefined)
  }

  // ---------------------------------------------------------------------------

  private syncRunning(): void {
    const want = this.unlocked && !this.userSuspended && !this.hidden
    if (want && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined)
    else if (!want && this.ctx.state === 'running') void this.ctx.suspend().catch(() => undefined)
  }

  private duck(on: boolean): void {
    if (this.duckLevel >= 1) return
    const t = this.ctx.currentTime
    for (const k in this.ducks) {
      const p = (this.ducks[k as ChannelBus] as GainNode).gain
      p.cancelScheduledValues(t)
      p.setValueAtTime(p.value, t)
      p.setTargetAtTime(on ? this.duckLevel : 1, t, on ? 0.08 : 0.4)
    }
  }

  private applyFilter(v: Voice): void {
    const occl = v.occlusion > 0 ? OPEN_HZ * Math.pow(500 / OPEN_HZ, v.occlusion) : OPEN_HZ
    v.chain.filter.frequency.value = Math.min(v.lowpass, occl)
  }

  private enforceCap(): void {
    let n = 0
    let oldest: Voice | null = null
    for (const v of this.active.values()) {
      if (v.loop) continue
      n++
      if (!oldest) oldest = v // Map iteration is insertion order: first = oldest
    }
    if (n >= this.maxVoices && oldest) oldest.handle.stop(0.02)
  }

  private takeChain(spatial: boolean): Chain {
    const pool = spatial ? this.poolSpatial : this.poolFlat
    const c = pool.pop()
    if (c) return c
    const ctx = this.ctx
    const gain = ctx.createGain()
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.Q.value = 0.5
    filter.frequency.value = OPEN_HZ
    const send = ctx.createGain()
    send.gain.value = 0
    gain.connect(filter)
    gain.connect(send)
    if (this.convolver) send.connect(this.convolver)
    let panner: PannerNode | null = null
    if (spatial) {
      panner = ctx.createPanner()
      panner.panningModel = this.panning
      panner.distanceModel = this.dist.model
      filter.connect(panner)
    }
    return { gain, filter, send, panner }
  }

  private releaseChain(c: Chain): void {
    // Detach only the chain's output from its bus; internal wiring (gain→filter→panner, gain→send) stays.
    ;(c.panner ?? c.filter).disconnect()
    const t = this.ctx.currentTime
    c.gain.gain.cancelScheduledValues(t)
    c.gain.gain.value = 1
    c.send.gain.value = 0
    c.filter.frequency.value = OPEN_HZ
    const pool = c.panner ? this.poolSpatial : this.poolFlat
    if (pool.length < 64) pool.push(c)
    else {
      c.gain.disconnect()
      c.filter.disconnect()
      c.send.disconnect()
      c.panner?.disconnect()
    }
  }

  private finish(v: Voice): void {
    if (!v.playing) return
    v.playing = false
    v.src.onended = null
    try {
      v.src.disconnect()
    } catch {
      /* already disconnected */
    }
    this.active.delete(v.id)
    for (const [k, l] of this.loops) if (l.v === v) this.loops.delete(k)
    this.releaseChain(v.chain)
    v.onEnded?.()
    v.resolve()
  }

  private makeHandle(v: Voice, ended: Promise<void>): VoiceHandle {
    const eng = this
    return {
      id: v.id,
      ended,
      get playing() {
        return v.playing
      },
      stop(fade = 0) {
        if (!v.playing) return
        const t = eng.ctx.currentTime
        if (fade > 0) {
          const g = v.chain.gain.gain
          g.cancelScheduledValues(t)
          g.setValueAtTime(g.value, t)
          g.linearRampToValueAtTime(0, t + fade)
          try {
            v.src.stop(t + fade + 0.01)
          } catch {
            eng.finish(v)
          }
        } else {
          try {
            v.src.stop()
          } catch {
            /* not started */
          }
          eng.finish(v)
        }
      },
      setPosition(p) {
        if (v.playing && v.chain.panner) writePos(v.chain.panner, p)
      },
      setGain(val, ramp = 0) {
        if (!v.playing) return
        v.userGain = val
        const target = val * (1 - 0.6 * v.occlusion)
        const g = v.chain.gain.gain
        if (ramp > 0) {
          const t = eng.ctx.currentTime
          g.cancelScheduledValues(t)
          g.setValueAtTime(g.value, t)
          g.linearRampToValueAtTime(target, t + ramp)
        } else g.value = target
      },
      setRate(val) {
        if (v.playing) v.src.playbackRate.value = val
      },
      setLowpass(hz) {
        if (!v.playing) return
        v.lowpass = hz
        eng.applyFilter(v)
      },
      setReverb(val) {
        if (v.playing) v.chain.send.gain.value = val
      },
    }
  }
}

const UP: Vec3Like = { x: 0, y: 1, z: 0 }

function writePos(p: PannerNode, at: Vec3Like): void {
  if (p.positionX) {
    p.positionX.value = at.x
    p.positionY.value = at.y
    p.positionZ.value = at.z
  } else p.setPosition(at.x, at.y, at.z)
}

function setParams(
  c: DynamicsCompressorNode,
  o: { threshold: number; knee: number; ratio: number; attack: number; release: number },
): void {
  c.threshold.value = o.threshold
  c.knee.value = o.knee
  c.ratio.value = o.ratio
  c.attack.value = o.attack
  c.release.value = o.release
}

function firstBus(b: Partial<Record<ChannelBus, GainNode>>): ChannelBus {
  return (Object.keys(b)[0] as ChannelBus | undefined) ?? 'sfx'
}
