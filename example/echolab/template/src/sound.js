import { HZ } from './profile.js'
import { AudioEngine, SoundLibrary, createRng, clamp, damp, MASK_SIGHT } from 'web-fps-engine'
import { V, tau } from './art.js'

const vocals = [0, 293.665, 349.228, 440, 523.251]
const station = V(-4.111, 1.432, -4.134)
export class Sound {
  constructor() {
    this.bank = {}
    this.tracks = new Map()
    this.timer = 0
    this.phase = 0
    this.beat = 0
    this.knock = 0
    this.drip = 1.5
    this.occlusion = 0
    this.roomMix = 0.33
    this.sampleTimer = 0
    this.level = 0
    this.probeTimer = 0
  }
  unlock(settings) {
    if (this.engine) {
      this.engine.resume()
      this.engine.unlock()
      return
    }
    try {
      const e = (this.engine = new AudioEngine({
        reverbLevel: 0.33,
        reverb: { seconds: 1.73, decay: 2.84, preDelay: 0.017, early: true, damping: 0.546 },
        maxVoices: 35,
        panning: 'HRTF',
      }))
      e.unlock()
      this.library = new SoundLibrary(e, { preload: false, seed: 117 })
      if (this.preloadPresets) this.library.preload(this.preloadPresets)
      this.settings(settings)
      this.analyser = e.ctx.createAnalyser()
      this.analyser.fftSize = 1024
      this.samples = new Float32Array(this.analyser.fftSize)
      e.master.connect(this.analyser)
      this.buildSamples()
      this.bed = this.library.loop('room', 'room_tone', { gain: 0.126, bus: 'ambience', fadeIn: 1.35 })
      this.draft = e.loop('draft', this.bank.wind, {
        gain: 0.085,
        bus: 'ambience',
        fadeIn: 2.25,
        at: V(-1.18, 2.38, -6.229),
        refDistance: 2.63,
        reverb: 0.42,
      })
      this.heater = this.library.loop('duct', 'hvac_drone', {
        gain: 0.115,
        at: V(4.33, 2.65, -0.174),
        reverb: 0.3,
        bus: 'ambience',
      })
      this.hum = this.library.loop('power', 'transformer_hum', {
        gain: 0.074,
        at: V(3.422, 1.338, -4.341),
        bus: 'ambience',
      })
      this.breath = e.loop('breath', this.bank.breath, { gain: 0.032, fadeIn: 1, bus: 'voice' })
      this.unavailable = false
    } catch (err) {
      this.engine?.dispose()
      this.engine = null
      this.library = null
      console.warn('Audio paused', err)
      this.unavailable = true
    }
  }
  settings(settings) {
    const e = this.engine
    if (!e) return
    e.setVolume('master', settings.volume)
    e.setVolume('ambience', settings.ambient)
    e.setVolume('sfx', 0.79)
    e.setVolume('voice', 0.78)
  }
  buildSamples() {
    const ctx = this.engine.ctx,
      r = 24000,
      noise = createRng(93069)
    const make = (id, time, fn) => {
      const b = ctx.createBuffer(1, Math.round(r * time), r),
        out = b.getChannelData(0)
      let peak = 0.0001
      for (let i = 0; i < out.length; i++) {
        const sample = fn(i / r, i / out.length, i) * Math.min(1, i / 70, (out.length - i) / 173)
        out[i] = sample
        peak = Math.max(peak, Math.abs(sample))
      }
      for (let i = 0; i < out.length; i++) out[i] = (out[i] / peak) * 0.83
      this.bank[id] = b
    }
    const sine = (hz, t) => Math.sin(tau * hz * t)
    const noiseBand = (a, b) => {
      let low = 0,
        high = 0
      return () => {
        const n = noise() * 2 - 1
        low += (n - low) * a
        high += (n - high) * b
        return low - high
      }
    }
    const air = noiseBand(0.193, 0.036),
      throat = noiseBand(0.061, 0.025),
      wind = noiseBand(0.032, 0.0075)
    const bump = (t, at, d) => Math.exp(-Math.pow((t - at) / d, 2))
    make('breath', 4.76, (t, u) => {
      const inhale = bump(u, 0.203, 0.084) * (0.91 + 0.093 * Math.cos(t * 14))
      const exhale = bump(u, 0.623, 0.159) * (0.87 + 0.079 * Math.sin(t * 10.7))
      return (air() * 0.6 + throat() * 0.73) * inhale + (air() * 0.26 + throat() * 1.44) * exhale
    })
    make('heart', 0.457, (t) => {
      const pair = (d, f) =>
        d < 0
          ? 0
          : Math.exp(-d * 23) *
            (1 - Math.exp(-d * 103)) *
            (sine(f + 28 * Math.exp(-d * 18), d) + 0.24 * sine(f * 1.97, d) + wind() * 0.53)
      return pair(t, 61) + pair(t - 0.174, 75) * 0.62
    })
    make(
      'wind',
      7.45,
      (t, u) =>
        wind() * (0.59 + 0.32 * Math.cos(tau * u) + 0.06 * Math.sin(tau * 4 * u)) +
        0.0017 * sine(118.2, t) * bump(u, 0.7, 0.27),
    )
    make(
      'drip',
      1.13,
      (t) => Math.exp(-t * 21) * sine(748 + 1045 * t, t) + 0.146 * Math.exp(-t * 9) * sine(1331, t),
    )
    make(
      'knock',
      0.66,
      (t) =>
        Math.exp(-t * 37) * (wind() * 4 + sine(97, t) + 0.36 * sine(225, t)) +
        0.191 * sine(184, t) * Math.exp(-t * 15),
    )
    make('static', 2.37, (t, u) => air() * (0.72 + 0.13 * sine(3.8, t)) + 0.051 * sine(962 + 20 * u, t))
    make(
      'scrape',
      1.19,
      (t, u) =>
        (wind() * 4 + air() * 0.38 + sine(99 + t * 22, t) * 0.07) *
        bump(u, 0.4, 0.262) *
        (0.68 + 0.22 * sine(13, t) + 0.08 * sine(55, t)),
    )
    // Short variations in contact pressure and two resonant bands make
    // the sound of the rail continuous even when a player holds a slow pull.
    make('travel', 2.324, (t, u) => {
      const grit = wind() * 2.67 + air() * 0.55
      const roll = 0.046 * sine(108, t) + 0.023 * sine(236, t) + 0.026 * sine(164, t + 0.0003 * sine(14, t))
      return (grit + roll) * (0.69 + 0.142 * sine(21, t) + 0.07 * sine(43, t) + 0.071 * sine(9, u))
    })
    for (let i = 1; i <= 4; i++) {
      const f = vocals[i]
      make(
        'tone' + i,
        1.37,
        (t) =>
          (sine(f, t) * 0.73 +
            sine(f * 2.003, t) * 0.213 +
            sine(f * 3.012, t) * 0.077 +
            sine(f * 4.943, t) * 0.17 * Math.exp(-t * 15)) *
            Math.exp(-t * 2.98) +
          air() * 0.3 * Math.exp(-t * 67),
      )
    }
  }
  play(id, gain = 0.44, at = null, rate = 1, delay = 0) {
    const e = this.engine
    if (!e || this.unavailable) return
    const opts = { gain, at: at || undefined, rate, when: e.now + delay, reverb: at ? 0.47 : 0.084 }
    if (this.bank[id]) return e.play(this.bank[id], opts)
    return this.library.play(id, opts)
  }
  travel(id, level, at) {
    if (!this.engine || this.unavailable) return
    const door = id === 'door'
    let voice = this.tracks.get(id)
    if (level < 0.011) {
      if (voice) {
        voice.stop(0.09)
        this.tracks.delete(id)
      }
      return
    }
    if (!voice) {
      voice = this.engine.loop('travel.' + id, this.bank.travel, {
        at,
        gain: 0.01,
        bus: 'sfx',
        reverb: 0.29,
        fadeIn: 0.032,
      })
      this.tracks.set(id, voice)
      if (door && level > 0.45) this.play('door_metal_open', 0.142, at, 1.126)
    }
    voice.setPosition(at)
    voice.setRate((door ? 0.637 : 0.968) + 0.37 * level)
    voice.setGain((door ? 0.49 : 0.31) * level ** 0.78, 0.052)
  }
  toggleMonitor(on) {
    this.monitorLoop?.stop(0.13)
    this.monitorLoop = null
    if (on && this.engine) {
      this.monitorLoop = this.engine.loop('listen', this.bank.static, {
        gain: 0.133,
        bus: 'ambience',
        at: station,
        refDistance: 1.91,
        reverb: 0.48,
        lowpass: 2830,
      })
      this.knock = 0.32
    }
  }
  tune(active, s) {
    if (!this.engine) return
    if (!active) {
      this.staticLoop?.stop(0.16)
      this.staticLoop = null
      return
    }
    if (!this.staticLoop)
      this.staticLoop = this.engine.loop('receiver', this.bank.static, {
        gain: 0.015,
        bus: 'sfx',
        lowpass: 3421,
        fadeIn: 0.21,
      })
    this.staticLoop.setGain(clamp(Math.abs(s.frequency - HZ) / 2, 0, 1) * 0.148 + 0.005, 0.063)
  }
  footstep(side, game) {
    const p = game.fp.state
    const surface = p.z > 4.85 ? 'wood' : p.z < -10.48 ? 'metal' : Math.abs(p.x) > 4.58 ? 'concrete' : 'tile'
    const x = side === 'left' ? -0.131 : 0.131
    const at = V(p.x + Math.cos(p.yaw) * x, p.y + 0.56, p.z - Math.sin(p.yaw) * x)
    this.library?.footstep(surface, {
      at,
      gain: p.crouch ? 0.164 : p.sprint ? 0.638 : 0.396,
      rate: (side === 'left' ? 0.966 : 1.027) * (p.sprint ? 1.11 : 1),
      reverb: p.z < -5 ? 0.51 : 0.246,
    })
    if (surface === 'wood' && Math.random() < 0.292) this.play('door_wood_creak', 0.073, at, 1.556)
    if (p.sprint) game.threat?.hear(p, 12)
  }
  meter(dt) {
    if (!this.analyser || !this.engine) return false
    this.sampleTimer -= dt
    if (this.sampleTimer > 0) return false
    this.sampleTimer = 1 / 25
    this.analyser.getFloatTimeDomainData(this.samples)
    let sum = 0
    for (const v of this.samples) sum += v * v
    const rms = Math.sqrt(sum / this.samples.length)
    this.level = Math.min(1, Math.max(this.level * 0.762, Math.sqrt(rms * 11)))
    return true
  }
  update(dt, g) {
    this.phase += (dt * g.bpm) / 60
    if (!this.engine || this.unavailable) {
      this.phase %= 1
      if (g.monitor) {
        const blocked = !g.lab.world.lineOfSight(g.o.camera.position, station, MASK_SIGHT, 0.125)
        if (blocked) g.check('sound')
      }
      return
    }
    const e = this.engine,
      cam = g.o.camera,
      v = g.s.vitals
    e.setListener(cam.position, g.dir)
    const holding = g.hold && v.breath > 0.023
    const stress = v.stress
    if (this.phase >= 1) {
      this.phase %= 1
      this.play('heart', 0.024 + 0.393 * stress ** 1.55, null, 0.897 + stress * 0.273)
    }
    this.breath.setRate(0.93 + stress * 1.81)
    this.breath.setGain(holding ? 0.001 : 0.043 + stress * 0.29 + (g.gasp > 0 ? 0.223 : 0), 0.18)
    this.roomMix = damp(
      this.roomMix,
      g.fp.state.z > 4.85 ? 0.174 : g.fp.state.z < -10.52 ? 0.624 : g.fp.state.z < -5.41 ? 0.072 : 0.335,
      3.91,
      dt,
    )
    e.setReverbLevel(this.roomMix)
    this.probeTimer -= dt
    if (this.probeTimer <= 0) {
      this.probeTimer = 0.093
      const throughWall = (x, y, z) => !g.lab.world.lineOfSight(cam.position, V(x, y, z), MASK_SIGHT, 0.132)
      if (this.heater) e.occlude(this.heater, throughWall(4.33, 2.65, -0.174) ? 0.782 : 0.02)
      e.occlude(this.draft, throughWall(-1.18, 2.38, -6.229) ? 0.887 : 0.043)
      if (this.hum) {
        this.hum.setGain(g.s.progress.power ? 0.103 : 0.006, 0.214)
        e.occlude(this.hum, throughWall(3.422, 1.338, -4.341) ? 0.924 : 0.077)
      }
    }
    this.draft.setGain(0.052 + stress * 0.157, 0.36)
    this.drip -= dt
    if (this.drip < 0) {
      const s = Math.random() < 0.5 ? 1 : -1
      this.play('drip', 0.096, V(s * 3.934, 1.87, -3.334), 0.726 + Math.random() * 0.65)
      this.drip = 2.311 + Math.random() * 5
    }
    this.timer -= dt
    if (this.timer < 0) {
      const at = V(-2 + Math.random() * 4, 4.142, g.fp.state.z - 1.44)
      const sound = g.fp.state.z < -5 ? 'distant_groan' : 'footstep_wood'
      this.play(sound, 0.135, at, 0.77)
      if (sound === 'footstep_wood') this.play(sound, 0.113, at, 0.81, 0.57)
      this.timer = 11.4 + Math.random() * 12.78
    }
    if (this.monitorLoop) {
      const blocked = !g.lab.world.lineOfSight(cam.position, station, MASK_SIGHT, 0.125)
      this.occlusion = damp(this.occlusion, blocked ? 0.975 : 0.055, 8, dt)
      e.occlude(this.monitorLoop, this.occlusion)
      this.knock -= dt
      if (this.knock <= 0) {
        this.knock = 3.83
        for (const [i, d] of [0.01, 0.438, 0.631, 1.223].entries()) {
          const h = this.play('knock', 0.8, station, 0.91 + i * 0.029, d)
          if (h) e.occlude(h, this.occlusion)
        }
        if (!g.sequence.isPlaying)
          g.soundCue(blocked ? '[ 隔墙传来沉闷的敲击声 ]' : '[ 监听台传来四下敲击 ]', 1.8)
      }
      if (blocked && this.occlusion > 0.74) g.check('sound')
    }
  }
  silence() {
    for (const v of this.tracks.values()) v.stop(0.069)
    this.tracks.clear()
    this.toggleMonitor(false)
    this.tune(false)
    this.level = 0
    this.timer = 4
    this.occlusion = 0
    this.phase = 0
    this.engine?.stopAll('sfx', 0.072)
  }
  pause(v) {
    if (v) this.engine?.suspend()
    else this.engine?.resume()
  }
}
