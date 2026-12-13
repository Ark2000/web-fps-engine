import { PHASES, THRESHOLDS, levelName, type Profile } from './reference'
import type { CaptureSummary } from '../../src/runtime/profile'
import type { Live, Report } from './benchmark'
import type { Game } from './game'

const cream = 0xffedce,
  aqua = 0x8fecda,
  orange = 0xff7047,
  soot = 0x081317
const integer = (n: number) => String(Math.round(n))
const pad = (n: number) => String(n).padStart(2, '0')
const timer = (s: number) => pad(Math.floor(s / 60)) + ':' + pad(Math.floor(s % 60))

/** Fixed design space, scaled by the output surface. No DOM or system fonts are required. */
export class Dashboard {
  private readonly vertices = new Float32Array(2048 * 12)
  private pos = 0
  reset() {
    this.pos = 0
    return this
  }
  finish() {
    return this.vertices.subarray(0, this.pos)
  }

  private quad(
    x: number,
    y: number,
    w: number,
    h: number,
    u: number,
    v: number,
    tw: number,
    th: number,
    color: number,
    alpha: number,
  ) {
    if (this.pos >= this.vertices.length) return
    this.vertices.set(
      [x, y, w, h, u, v, tw, th, (color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, alpha],
      this.pos,
    )
    this.pos += 12
  }
  rect(x: number, y: number, w: number, h: number, color: number, alpha = 1) {
    this.quad(x, y, w, h, 0, 0, 0, 0, color, alpha)
  }
  text(value: string, x: number, y: number, size: number, color = cream, space = 0, alpha = 1) {
    for (const char of value) {
      const id = char.charCodeAt(0) - 32
      const width = "I.,:'1/! ".includes(char) ? 0.37 : 'MW@'.includes(char) ? 0.91 : 0.683
      if (id > 0 && id < 95)
        this.quad(
          x + size * (width - 1.1) * 0.5,
          y,
          size * 1.1,
          size * 1.38,
          // Sample texel centres. At fractional UI scales the first row borders opaque signage.
          (id % 64) * 64 + 0.5,
          1536.5 + Math.floor(id / 64) * 80,
          63,
          79,
          color,
          alpha,
        )
      x += width * size + space
    }
    return x
  }
  private logo(x: number, y: number, scale: number) {
    this.quad(x, y, 630 * scale, 104 * scale, 0, 1712, 2048, 336, cream, 1)
    this.quad(x + 2, y + 113 * scale, 174 * scale, 28.6 * scale, 2048, 1712, 2048, 336, cream, 0.93)
  }
  private panel(x: number, y: number, w: number, h: number) {
    this.rect(x, y, w, h, soot, 0.935)
    this.rect(x, y, w, 2, cream, 0.32)
    this.rect(x, y, 38, 2, orange)
  }
  private border() {
    for (const x of [28, 1252])
      for (const y of [26, 694]) {
        this.rect(x < 100 ? x : x - 26, y, 26, 1, cream, 0.5)
        this.rect(x, y < 100 ? y : y - 24, 1, 24, cream, 0.5)
      }
  }
  menu(seconds: number, profile: Profile, backend: string, choice: number, mute: boolean, touch = false) {
    this.reset()
    for (let i = 0; i < 80; i++) this.rect(i * 13, 0, 13.2, 720, 0x060e14, 0.84 * (1 - i / 80) ** 1.22)
    this.rect(0, 0, 1280, 720, 0x0b141d, 0.12)
    this.border()
    this.rect(72, 79, 8, 8, orange, 0.85 + Math.sin(seconds * 3) * 0.15)
    this.text('JINHAI PLAZA    /    01 JUN 2008', 92, 74, 14, cream, 1.7)
    this.text('22:08', 1131, 67, 25, cream, 1.7)
    this.logo(64, 158, 0.96)
    this.rect(254, 280, 77, 1, cream, 0.65)
    this.text('A MALL AFTER HOURS', 349, 270, 13, cream, 2.5)
    this.text('The doors are locked. The last receipt is yours.', 76, 338, 17, cream, 0.2, 0.9)
    const rows = [
      ['01', 'ENTER THE MALL', 'PLAY'],
      ['02', 'RUN BENCHMARK', '160 S'],
      ['03', mute ? 'SOUND   /   OFF' : 'SOUND   /   ON', 'M'],
    ]
    rows.forEach(([id, label, tail], i) => {
      const y = 408 + i * 57,
        sel = i === choice
      this.rect(72, y, 393, 49, sel ? cream : soot, sel ? 0.97 : 0.68)
      this.rect(72, y, 4, 49, sel ? orange : cream, sel ? 1 : 0.15)
      this.text(id, 92, y + 15, 13, sel ? 0xb92c14 : orange, 0.35)
      this.text(label, 134, y + 12, 18, sel ? soot : cream, 0.2)
      this.text(tail, 393, y + 15, 13, sel ? soot : cream, 0.5, 0.78)
    })
    this.text(
      touch ? 'TAP A MODE   /   DRAG TO LOOK' : 'ARROWS   SELECT         ENTER   CONFIRM         P   PERFORMANCE',
      75,
      600,
      12,
      cream,
      0.9,
      0.84,
    )
    this.text('MALL BENCHMARK   /   V1.0', 73, 655, 13, aqua, 1.8)
    const q = THRESHOLDS[profile]
    this.text(
      backend.toUpperCase() + '    /    ' + q.tier.toUpperCase() + '    /    ' + q.width + ' X ' + q.height,
      785,
      655,
      13,
      cream,
      1,
    )
    return this.finish()
  }
  game(game: Game, stats?: CaptureSummary, paused = false, muted = false) {
    this.reset()
    const s = game.observe()
    if (game.panel === 'end') {
      this.rect(0, 0, 1280, 720, soot, 0.84)
      this.logo(320, 184, 1)
      this.text('THE LAST CUSTOMER   /   SIGNED OUT', 384, 373, 21, aqua, 1.2)
      this.text('TIME    ' + timer(s.time) + '        ENTER    RETURN TO TITLE', 423, 477, 15, cream, 0.6)
      return this.finish()
    }
    this.panel(33, 29, 380, 83)
    this.text('0' + (game.stage + 1) + '  /  03', 54, 42, 12, orange, 1.6)
    this.text(s.floor + '    JINHAI PLAZA', 156, 42, 12, cream, 1.2, 0.81)
    this.text(s.objective, 54, 67, 17, cream, 0.16)
    this.rect(616, 79, 48, 1, cream, 0.42)
    if (game.walking) {
      const bearing = s.guidance.bearing
      const x = Math.min(785, Math.max(505, 640 + bearing * 135))
      this.rect(x - 4, 69, 8, 8, aqua)
      this.rect(x - 2, 71, 4, 4, soot)
      const label =
        (bearing < -1.2 ? '<  ' : '') +
        s.target.label +
        '   ' +
        integer(s.distance) +
        ' M' +
        (bearing > 1.2 ? '  >' : '')
      const width = label.length * 10 + 18
      this.rect(x - width / 2, 35, width, 28, soot, 0.83)
      this.text(label, x - width / 2 + 12, 40, 13, aqua, 0.7)
    }
    this.rect(637, 357, 6, 6, soot, 0.76)
    this.rect(638, 358, 4, 4, cream)
    if (game.panel === 'lift') {
      this.panel(418, 140, 444, 442)
      this.text('PANORAMIC LIFT    /    SELECT FLOOR', 451, 169, 15, aqua, 0.9)
      for (let i = 4; i >= -2; i--) {
        const y = 212 + (4 - i) * 42,
          selected = game.selection === i
        if (selected) this.rect(445, y, 393, 39, cream)
        this.text(levelName(i), 460, y + 8, 16, selected ? soot : cream, 0.4)
        this.text(
          ['PARKING', 'FRESH MARKET', 'ATRIUM', 'FASHION', 'DINING', 'ARCADE', 'CINEMA'][i + 2],
          535,
          y + 8,
          16,
          selected ? soot : cream,
          0.6,
        )
        if (game.floor === i) this.text('HERE', 756, y + 9, 13, selected ? soot : orange)
      }
      this.text('UP / DOWN     SELECT          E     TRAVEL', 456, 531, 14, cream, 0.6)
    } else if (game.panel === 'code') {
      this.panel(391, 168, 498, 355)
      this.text('STAFF ONLY   /   SECURITY', 434, 201, 15, aqua, 1.8)
      this.text('READ THE CLOSING TIME BACKWARDS', 434, 242, 17, cream, 0.25)
      this.text('RECEIPT     01 JUN 2008      22:08', 434, 273, 14, orange, 0.6)
      this.text(game.code.padEnd(4, '_').split('').join('   '), 472, 318, 54, cream, 1)
      this.text('0-9    ENTER DIGITS          ESC    BACK', 439, 418, 14, cream, 0.34)
      this.text('LEFT / RIGHT    PICK ' + game.digit + '      E    CONFIRM', 439, 452, 14, aqua, 0.34)
    } else if (s.prompt) {
      const w = Math.max(180, s.prompt.length * 12 + 37)
      this.rect(640 - w / 2, 551, w, 46, soot, 0.89)
      this.text(s.prompt, 659 - w / 2, 564, 16, aqua, 0.7)
    }
    if (game.noticeUntil > game.time) {
      this.rect(355, 608, 570, 35, soot, 0.89)
      this.text(game.notice, 383, 616, 15, cream, 0.3)
    }
    this.rect(32, 656, 582, 35, soot, 0.71)
    this.text('WASD   MOVE    /    E   USE    /    F   TORCH    /    ESC   PAUSE', 48, 664, 13, cream, 0.6)
    this.rect(1002, 656, 241, 35, soot, 0.71)
    this.text(
      (muted ? 'MUTE' : 'REC') + '    ' + timer(s.time) + '    ' + (game.torch ? 'TORCH ON' : 'TORCH OFF'),
      1019,
      664,
      13,
      game.torch ? aqua : cream,
      0.4,
    )
    if (stats) this.stats(stats)
    if (paused) {
      this.rect(0, 0, 1280, 720, soot, 0.76)
      this.panel(361, 261, 558, 198)
      this.text('PAUSED', 415, 298, 37, cream, 2.1)
      this.text('ESC    RESUME      /      Q    TITLE      /      M    SOUND', 416, 386, 14, aqua)
    }
    return this.finish()
  }
  stats(s: CaptureSummary) {
    const m = s.metrics
    this.panel(897, 30, 352, 318)
    this.text('FRAME INSPECTOR', 919, 48, 13, aqua, 1)
    const t = (n?: number) => (typeof n === 'number' ? n.toFixed(2) : 'N/A')
    const rows = [
      ['FPS', s.fps.toFixed(1)],
      ['P50 / P99 MS', t(m.frameMs?.p50) + ' / ' + t(m.frameMs?.p99)],
      ['P95 / P99.9', t(m.frameMs?.p95) + ' / ' + t(m.frameMs?.p999)],
      ['CPU / GPU MS', t(m.mainMs?.mean) + ' / ' + t(m.gpuMs?.mean)],
      ['SIM / PREP', t(m.simulationMs?.mean) + ' / ' + t(m.preparationMs?.mean)],
      ['VISIBLE / TESTED', integer(m.visible!.mean) + ' / ' + integer(m.candidates!.mean)],
      ['TRIANGLES', integer(m.triangles!.mean)],
      ['DRAWS / PASSES', integer(m.draws!.mean) + ' / ' + integer(m.passes!.mean)],
      ['BODIES / PAIRS', integer(m.activeBodies!.mean) + ' / ' + integer(m.contacts!.mean)],
      ['PAGES / PENDING', integer(m.residentPages!.mean) + ' / ' + integer(m.pending!.mean)],
      ['OVER 50 MS', String(s.over50ms)],
    ]
    rows.forEach(([k, v], i) => {
      this.text(k, 919, 79 + 22 * i, 12, cream, 0.4, 0.83)
      this.text(v, 1082, 78 + 22 * i, 13, cream, 0.24)
    })
    this.rect(919, 326, 298, 3, 0x294349)
    this.rect(919, 326, Math.min(298, (298 * m.frameMs!.mean) / 33.33), 3, s.fps >= 60 ? aqua : orange)
  }
  benchmark(live: Live) {
    this.reset()
    const [id, phase] = PHASES[live.phase]
    this.panel(34, 30, 399, 76)
    this.text('MALL BENCHMARK   /   ' + id, 53, 43, 12, orange, 1.2)
    this.text(phase.toUpperCase(), 53, 64, 18)
    this.rect(33, 652, 1214, 46, soot, 0.87)
    this.text(timer(live.time) + '   /   02:40', 52, 665, 14)
    for (let i = 0; i < 8; i++) {
      this.rect(231 + i * 108, 674, 102, 4, 0x365653)
      this.rect(231 + i * 108, 674, 102 * Math.max(0, Math.min(1, live.time / 20 - i)), 4, aqua)
    }
    this.text('ESC   ABORT', 1110, 665, 13)
    if (live.recent) this.stats(live.recent)
    return this.finish()
  }
  done(report: Report) {
    this.reset()
    this.rect(0, 0, 1280, 720, soot, 0.73)
    this.panel(157, 86, 962, 548)
    this.text('MALL BENCHMARK   /   PRESENTED RUN', 207, 124, 15, aqua, 1.3)
    this.text(report.summary.fps.toFixed(1) + ' FPS', 204, 167, 55, cream)
    this.text('P99    ' + report.summary.metrics.frameMs!.p99.toFixed(2) + ' MS', 638, 190, 22, orange)
    PHASES.forEach(([id, label], i) => {
      const row = report.phases[id]
      this.text(id + '    ' + label.toUpperCase(), 209, 265 + i * 33, 15, cream, 0.38)
      this.text(row ? row.fps.toFixed(1) + ' FPS' : 'N/A', 654, 265 + i * 33, 15, aqua)
      this.text(row ? row.metrics.frameMs!.p99.toFixed(2) + ' MS' : 'N/A', 871, 265 + i * 33, 15, cream)
    })
    this.text('J   SAVE JSON          /          ENTER   TITLE', 208, 564, 16, orange, 0.86)
    return this.finish()
  }
}
