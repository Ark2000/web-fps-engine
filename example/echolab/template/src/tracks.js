import { NOTES } from './profile.js'
const shot = (time, pos, lookAt, fov, roll = 0) => ({ time, pos, lookAt, fov, roll, ease: 'smooth' })
const words = (time, text, duration = 2.33, channel = 'subtitles') => ({
  type: 'caption',
  time,
  text,
  duration,
  channel,
})
// The audio description of a noise runs on its own clock. An ambient
// knock should never replace the last words of a recording.
export class Captions {
  constructor() {
    this.clear()
  }
  clear() {
    this.subtitles = this.soundHints = null
  }
  cue(text, duration = 2.7, channel = 'subtitles') {
    this[channel] = { text, remaining: duration }
  }
  advance(dt) {
    if (this.subtitles && (this.subtitles.remaining -= dt) <= 0) this.subtitles = null
    if (this.soundHints && (this.soundHints.remaining -= dt) <= 0) this.soundHints = null
  }
  line(settings, receiver = false) {
    const speech = settings.subtitles && this.subtitles?.text
    const cue = settings.soundHints && this.soundHints?.text
    return (receiver ? cue : speech || cue) || ''
  }
}
const fx = (time, sound, gain = 0.39, at) => ({ type: 'sfx', time, sound, gain, at })
// The footsteps and the figure behind the wired glass use one trajectory.
export const boothWalk = {
  first: 5.55,
  period: 0.437,
  z: -5.987,
  x(time) {
    return -5.849 + (time - this.first) * 1.468
  },
}
export const tracks = {
  intro: {
    id: 'intro',
    blendIn: 0.82,
    blendOut: 0.79,
    keys: [
      shot(0, [-1.144, 1.363, 1.045], [-1.87, 0.939, 0.41], 41, -1.2),
      shot(2.833, [-1.309, 1.464, 1.304], [-1.94, 0.96, 0.383], 44, 0.25),
      shot(5.48, [-0.336, 1.68, 1.779], [0.04, 1.544, -5.32], 52, -0.92),
      shot(7.432, [0.24, 1.614, 3.271], [-0.69, 1.018, -4.82], 62, 0.23),
    ],
    events: [
      fx(0.12, 'ui_switch'),
      words(0.32, '1999 年 11 月 17 日　凌晨 02:17', 2.4),
      words(2.96, '值班员　“校准音录在黄磁带上。先查 B 面。”', 3.29),
      fx(4.367, 'knock', 0.63, [0.32, 1.23, -4.786]),
      fx(4.921, 'knock', 0.46, [0.32, 1.23, -4.786]),
      words(6.467, '[ 隔音门后，第三声敲击迟迟没有响起 ]', 2.135, 'soundHints'),
    ],
  },
  film: {
    id: 'film',
    blendIn: 0.49,
    blendOut: 0.7,
    keys: [
      shot(0, [-3.07, 1.454, -3.233], [-3.034, 1.351, -4.627], 45, -1.31),
      shot(2.723, [-3.49, 1.492, -3.433], [-4.166, 1.45, -4.975], 47, 0.232),
      shot(5.2, [-3.494, 1.764, -3.86], [-4.798, 1.752, -6.636], 39, -0.64),
      shot(8.1, [-3.402, 1.85, -4.071], [-4.792, 1.802, -6.737], 44, -1.46),
    ],
    events: [
      fx(0.087, 'ui_switch'),
      words(0.36, '第七次监听记录　／　磁带 A 面', 2.366),
      words(2.835, '“关掉声源以后，接收器还在响。”', 2.728),
      ...NOTES.map((n, i) =>
        fx(3.131 + (i * 2.01) / Math.max(1, NOTES.length - 1), 'tone' + n, i === 0 ? 0.38 : 0.331),
      ),
      ...[0, 1, 2, 3, 4].map((i) => {
        const t = boothWalk.first + i * boothWalk.period
        return fx(t, 'footstep_metal', [0.25, 0.34, 0.47, 0.392, 0.207][i], [
          boothWalk.x(t),
          0.178,
          boothWalk.z,
        ])
      }),
      words(5.953, '“我听见了自己的脚步。可我一直坐着。”', 2.124),
      fx(6.149, 'scrape', 0.378, [boothWalk.x(6.149), 1.6, boothWalk.z]),
      fx(7.812, 'door_metal_slam', 0.29),
    ].sort((a, b) => a.time - b.time),
  },
  memory: {
    id: 'memory',
    blendIn: 0.34,
    blendOut: 0.655,
    keys: [
      shot(0, [-2.273, 1.421, 1.017], [-2.647, 0.957, 0.473], 44, 0.657),
      shot(2.234, [-1.343, 1.384, 1.452], [-1.852, 0.938, 0.461], 34, -0.419),
      shot(4.829, [-1.26, 1.717, 1.378], [-0.434, 1.477, -5.246], 51, -1.33),
    ],
    events: [
      fx(0.031, 'ui_switch'),
      words(0.145, '“今天轮到我值夜班。隔音间已经清空。”', 2.38),
      fx(1.892, 'knock', 0.337),
      fx(2.398, 'knock', 0.347),
      fx(2.852, 'knock', 0.366),
      words(3.99, '[ 远处传来了第四声 ]', 1.86, 'soundHints'),
      fx(3.998, 'knock', 0.562),
    ],
  },
  ending: {
    id: 'ending',
    blendIn: 0.386,
    blendOut: 0.609,
    keys: [
      shot(0, [0.436, 1.313, 6.159], [0.358, 1.312, 7.282], 44, 0.338),
      shot(2.56, [0.145, 1.469, 6.257], [0.359, 1.36, 7.29], 35, -0.783),
      shot(5.746, [0.327, 1.638, 5.738], [0.264, 1.564, -5.151], 48, -0.48),
    ],
    events: [
      fx(0.071, 'ui_interact'),
      words(0.213, '[ 母盘归档完毕。另有一条未署名的记录。 ]', 2.733),
      words(3.062, '“你走的时候，记得把我也带出去。”', 2.696),
      fx(4.4, 'knock', 0.75),
      fx(5.31, 'ui_switch', 0.373),
    ],
  },
}
