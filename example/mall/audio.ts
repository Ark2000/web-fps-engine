import { generateSfxSamples, type SfxPreset } from '../../src/library/sfx'
import type { Mall } from './layout'
import type { Cue, Game } from './game'
import { cameraAt, COLLAPSE } from './reference'

export const SAMPLE_RATE = 24000
export interface Sink {
  ready(): boolean
  submit(block: Float32Array<ArrayBuffer>): void
  close(): void
}
const cues: Record<Cue, SfxPreset> = {
  chime: 'pa_chime',
  relay: 'ui_switch',
  slam: 'shutter_slam',
  wrong: 'ui_locked',
  step: 'footstep_tile',
  fall: 'door_metal_slam',
  item: 'ui_pickup',
}
interface Voice {
  pcm: Float32Array
  offset: number
  left: number
  right: number
  loop: boolean
}

/** Stereo PCM mixer shared by the native SDL queue and Web Audio. Distance, occlusion and equal-power pan
 * are computed once per mix block. Distant emitters retain their timeline while virtualized. */
export class Soundscape {
  private clips = new Map<SfxPreset, Float32Array>()
  private events: Voice[] = []
  private loops: Voice[]
  private block = new Float32Array(2048)
  private last = -1
  active = 0
  constructor(
    readonly mall: Mall,
    readonly sink: Sink,
  ) {
    for (const preset of Object.values(cues)) this.get(preset)
    this.get('distant_groan')
    this.loops = mall.emitters.map((_, i) => {
      const clip = this.get(
        i < 6
          ? 'transformer_hum'
          : i < 12
            ? 'escalator_hum'
            : i === 13
              ? 'ride_melody'
              : i % 7 === 0
                ? 'mall_muzak'
                : 'hvac_drone',
      )
      return { pcm: clip, offset: (i * 3989) % clip.length, left: 0, right: 0, loop: true }
    })
  }
  private get(preset: SfxPreset) {
    let clip = this.clips.get(preset)
    if (!clip) this.clips.set(preset, (clip = generateSfxSamples(preset, SAMPLE_RATE)))
    return clip
  }
  cue = (id: Cue) => {
    const v = id === 'step' ? 0.13 : 0.23
    this.events.push({ pcm: this.get(cues[id]), offset: 0, left: v, right: v, loop: false })
    if (id === 'fall')
      this.events.push({ pcm: this.get('distant_groan'), offset: 0, left: 0.06, right: 0.21, loop: false })
  }
  update(game: Pick<Game, 'time' | 'position' | 'yaw'>) {
    if (this.last < 0 || game.time - this.last > 0.075) {
      this.last = game.time
      const p = game.position,
        eye = { x: p.x, y: p.y + 1.65, z: p.z }
      this.active = 0
      this.loops.forEach((voice, i) => {
        const [x, y, z] = this.mall.emitters[i]
        const dy = i < 6 ? Math.abs(eye.y - y) % 6 : y - eye.y
        const d = Math.hypot(x - p.x, dy, z - p.z)
        if (d > 23) {
          voice.left = voice.right = 0
          return
        }
        const pan = ((x - p.x) * Math.cos(game.yaw) + (z - p.z) * Math.sin(game.yaw)) / Math.max(1, d)
        const open = this.mall.world.lineOfSight(eye, { x, y: i < 6 ? eye.y : y, z })
        const gain = ((open ? 0.081 : 0.026) * (1 - d / 23)) / (1 + d * d * 0.041)
        voice.left = gain * Math.sqrt(0.5 - pan * 0.5)
        voice.right = gain * Math.sqrt(0.5 + pan * 0.5)
        this.active++
      })
    }
    for (let n = 0; n < 4 && this.sink.ready(); n++) {
      this.block.fill(0)
      for (const voice of this.loops) this.mix(voice)
      for (const voice of this.events) this.mix(voice)
      this.events = this.events.filter((v) => v.offset < v.pcm.length)
      this.sink.submit(this.block)
    }
  }
  private mix(v: Voice) {
    if (v.loop && v.left + v.right === 0) {
      v.offset = (v.offset + 1024) % v.pcm.length
      return
    }
    for (let i = 0; i < this.block.length; i += 2) {
      if (v.offset >= v.pcm.length) {
        if (v.loop) v.offset = 0
        else return
      }
      const s = v.pcm[v.offset++]
      this.block[i] += s * v.left
      this.block[i + 1] += s * v.right
    }
  }
  reset() {
    this.events.length = 0
    this.last = -1
    this.active = 0
    this.loops.forEach((voice, i) => {
      voice.offset = (i * 3989) % voice.pcm.length
    })
  }
  dispose() {
    this.sink.close()
  }
}

/** Offline spatial audio follows the recorded listener path at the mixer clock. The audio
 * device is deliberately outside the throughput loop, so a slow sound card can't pace frames. */
export class RouteAudio {
  private sound: Soundscape
  private pending = false
  private cursor = 0
  private cue = 0
  private peak = 0
  private energy = 0
  private readonly events: [number, Cue][] = [
    [80, 'slam'],
    [84, 'relay'],
    [92, 'wrong'],
    [100, 'chime'],
    [117, 'chime'],
    [COLLAPSE, 'fall'],
  ]
  constructor(mall: Mall) {
    this.sound = new Soundscape(mall, {
      ready: () => this.pending,
      submit: (block) => {
        this.pending = false
        this.cursor += block.length / 2
        let peak = this.peak,
          energy = this.energy
        for (const value of block) {
          energy += value * value
          peak = Math.max(peak, Math.abs(value))
        }
        this.energy = energy
        this.peak = peak
      },
      close: () => {},
    })
  }
  advance(seconds: number) {
    while (this.cursor < seconds * SAMPLE_RATE) {
      const time = this.cursor / SAMPLE_RATE
      while (this.cue < this.events.length && this.events[this.cue][0] <= time)
        this.sound.cue(this.events[this.cue++][1])
      const {
        eye: [x, y, z],
        look,
      } = cameraAt(time)
      this.pending = true
      this.sound.update({ time, position: { x, y: y - 1.65, z }, yaw: Math.atan2(look[0] - x, z - look[2]) })
    }
    return this.sound.active
  }
  summary() {
    return {
      sampleRate: SAMPLE_RATE,
      channels: 2,
      frames: this.cursor,
      peak: this.peak,
      rms: this.cursor ? Math.sqrt(this.energy / (this.cursor * 2)) : 0,
      cues: this.cue,
    }
  }
  reset() {
    this.cursor = this.cue = this.energy = this.peak = 0
    this.sound.reset()
  }
  dispose() {
    this.sound.dispose()
  }
}
