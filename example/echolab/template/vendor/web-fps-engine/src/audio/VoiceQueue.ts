/**
 * VoiceQueue: serialized dialogue / broadcast lines with captions, ducking, interrupt and replay.
 *
 * Audio-agnostic and DOM-free: the owner supplies `play(buffer, line)` (AudioEngine routes it to the
 * `voice` bus). Lines without audio are caption-only and last `duration` seconds (or a reading-time estimate).
 */

export interface VoiceLine {
  /** Optional identity (dedupe with `unique`, history lookups). */
  id?: string
  /** Audio, or a lazy loader (e.g. `() => assets.audio('vo-01', ctx)`). */
  buffer?: AudioBuffer | (() => Promise<AudioBuffer>) | null
  /** Caption text (already localized, or a function evaluated when the line starts). */
  caption?: string | (() => string)
  /** Speaker label passed through to the caption callback. */
  speaker?: string
  /** Caption-only duration, or minimum duration with audio (seconds). */
  duration?: number
  /** Silence after the line, seconds (default `gap` option). */
  gap?: number
  /** Higher priority lines jump ahead of lower ones in the queue (default 0). */
  priority?: number
  /** Skip if a line with the same id is playing or queued. */
  unique?: boolean
  /** Do not record in history. */
  noHistory?: boolean
  /** Arbitrary game data. */
  data?: unknown
}

export interface VoicePlayback {
  stop(): void
  /** Resolves when playback ends naturally or is stopped. */
  ended: Promise<void>
}

export type CaptionCallback = (text: string | null, line: VoiceLine | null) => void

export interface VoiceQueueOptions {
  play?: (buf: AudioBuffer, line: VoiceLine) => VoicePlayback
  onCaption?: CaptionCallback
  /** Called with `true` when speech starts after silence, `false` when the queue drains. */
  onDuck?: (active: boolean) => void
  onLineStart?: (line: VoiceLine) => void
  onLineEnd?: (line: VoiceLine, interrupted: boolean) => void
  /** Default inter-line gap in seconds (default 0.25). */
  gap?: number
  /** History length (default 50). */
  historySize?: number
  /** Caption-only reading speed, characters per second (default 14; CJK counts double). */
  cps?: number
}

interface Entry {
  line: VoiceLine
  resolve: () => void
  seq: number
}

const wait = (s: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, s * 1000)))

export class VoiceQueue {
  play: ((buf: AudioBuffer, line: VoiceLine) => VoicePlayback) | null
  onCaption: CaptionCallback | null
  onDuck: ((active: boolean) => void) | null
  onLineStart: ((line: VoiceLine) => void) | null
  onLineEnd: ((line: VoiceLine, interrupted: boolean) => void) | null
  gap: number
  private readonly historySize: number
  private readonly cps: number
  private readonly queue: Entry[] = []
  private readonly hist: VoiceLine[] = []
  private current: Entry | null = null
  private playback: VoicePlayback | null = null
  private cancelWait: (() => void) | null = null
  private running = false
  private ducked = false
  private seq = 0
  private epoch = 0

  constructor(o: VoiceQueueOptions = {}) {
    this.play = o.play ?? null
    this.onCaption = o.onCaption ?? null
    this.onDuck = o.onDuck ?? null
    this.onLineStart = o.onLineStart ?? null
    this.onLineEnd = o.onLineEnd ?? null
    this.gap = o.gap ?? 0.25
    this.historySize = o.historySize ?? 50
    this.cps = o.cps ?? 14
  }

  /** Whether a line is playing. */
  get speaking(): boolean {
    return this.current !== null
  }

  /** Currently playing line. */
  get now(): VoiceLine | null {
    return this.current?.line ?? null
  }

  /** Lines waiting. */
  get pending(): number {
    return this.queue.length
  }

  /** Lines played so far (oldest first). */
  get history(): readonly VoiceLine[] {
    return this.hist
  }

  /** Enqueue a line. Resolves when it finishes, is interrupted, or is dropped. */
  say(line: VoiceLine): Promise<void> {
    if (line.unique && line.id !== undefined && this.isQueuedOrPlaying(line.id)) return Promise.resolve()
    return new Promise<void>((resolve) => {
      const e: Entry = { line, resolve, seq: ++this.seq }
      const pr = line.priority ?? 0
      let i = this.queue.length
      while (i > 0 && (this.queue[i - 1].line.priority ?? 0) < pr) i--
      this.queue.splice(i, 0, e)
      void this.pump()
    })
  }

  /** Stop the current line, drop the queue, and optionally start `line` right away. */
  interrupt(line?: VoiceLine): Promise<void> {
    this.stop()
    return line ? this.say(line) : Promise.resolve()
  }

  /** Drop queued lines (the current line keeps playing). */
  clear(): void {
    const q = this.queue.splice(0)
    for (const e of q) e.resolve()
  }

  /** Stop the current line and drop the queue. */
  stop(): void {
    this.clear()
    this.epoch++
    const pb = this.playback
    this.playback = null
    pb?.stop()
    this.cancelWait?.()
    this.cancelWait = null
  }

  /** Replay a past line (default: the most recent). `back = 1` is the one before it. */
  replay(back = 0): Promise<void> {
    const line = this.hist[this.hist.length - 1 - back]
    if (!line) return Promise.resolve()
    return this.interrupt({ ...line, noHistory: true, priority: Infinity })
  }

  private isQueuedOrPlaying(id: string): boolean {
    if (this.current?.line.id === id) return true
    for (const e of this.queue) if (e.line.id === id) return true
    return false
  }

  private setDuck(on: boolean): void {
    if (on === this.ducked) return
    this.ducked = on
    this.onDuck?.(on)
  }

  private captionText(line: VoiceLine): string | null {
    const c = typeof line.caption === 'function' ? line.caption() : line.caption
    return c ?? null
  }

  private readingTime(text: string | null): number {
    if (!text) return 1.5
    let w = 0
    for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? 2 : 1
    return Math.max(1.5, w / this.cps + 0.6)
  }

  private async pump(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length) {
        const e = this.queue.shift() as Entry
        await this.run(e)
      }
    } finally {
      this.running = false
      this.current = null
      this.setDuck(false)
      this.onCaption?.(null, null)
    }
  }

  private async run(e: Entry): Promise<void> {
    const epoch = this.epoch
    const line = e.line
    this.current = e
    let interrupted = false
    try {
      let buf: AudioBuffer | null = null
      if (typeof line.buffer === 'function') {
        try {
          buf = await line.buffer()
        } catch (err) {
          console.warn('wfe: voice line failed to load', line.id, err)
        }
      } else buf = line.buffer ?? null
      if (epoch !== this.epoch) {
        interrupted = true
        return
      }
      const text = this.captionText(line)
      this.setDuck(true)
      this.onLineStart?.(line)
      this.onCaption?.(text, line)
      if (!line.noHistory) {
        this.hist.push(line)
        if (this.hist.length > this.historySize) this.hist.splice(0, this.hist.length - this.historySize)
      }
      const minDur = line.duration ?? (buf ? 0 : this.readingTime(text))
      const timers: Promise<void>[] = [this.sleep(minDur)]
      if (buf && this.play) {
        const pb = this.play(buf, line)
        this.playback = pb
        timers.push(pb.ended)
      }
      await Promise.all(timers)
      if (epoch !== this.epoch) {
        interrupted = true
        return
      }
      this.playback = null
      const gap = line.gap ?? this.gap
      if (gap > 0 && this.queue.length) {
        this.onCaption?.(null, null)
        await this.sleep(gap)
      }
      interrupted = epoch !== this.epoch
    } finally {
      this.current = null
      this.onLineEnd?.(line, interrupted)
      e.resolve()
    }
  }

  /** Cancellable sleep (stop() cuts it short). */
  private sleep(s: number): Promise<void> {
    if (s <= 0) return Promise.resolve()
    return new Promise<void>((resolve) => {
      let done = false
      const fin = (): void => {
        if (done) return
        done = true
        if (this.cancelWait === fin) this.cancelWait = null
        resolve()
      }
      this.cancelWait = fin
      void wait(s).then(fin)
    })
  }
}
