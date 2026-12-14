import { createRng, damp } from 'web-fps-engine'
import { M, box, canvas, cyl, grit, group, half, ink, line, print, rect, ring, text, tube } from './art.js'

// In story mode these are the equipment plates bolted to the instruments.
// Only the station under rehearsal gets the larger training insert.
const equipment = {
  walk: '试验通道',
  inspect: '校准带',
  drawer: '备件柜',
  case: '器材箱',
  panel: '配电箱',
  radio: '校音台',
  door: '隔音门',
  light: '应急灯',
  stress: '隔音间',
  sound: '监听台',
  lore: '值班记录',
  photo: '显影槽',
  loop: '观察孔',
  hide: '更衣柜',
  chase: '母带机',
  save: '归档机',
  film: '回放机',
  prefs: '控制室',
}

export function equipmentPlate(g, station, inset, width) {
  const plate = canvas(432, 112, (c, w, h) => {
    rect(c, 0, 0, w, h, '#847656')
    rect(c, 3, 3, w - 6, h - 6, '#d0b47f')
    rect(c, 6, 6, w - 12, h - 12, '#322d23')
    rect(c, 8, 8, w - 16, h - 16, '#ad945f')
    const g = c.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, '#3927134d')
    g.addColorStop(0.63, '#fff0b066')
    g.addColorStop(1, '#351c115c')
    rect(c, 0, 0, w, h, g)
    text(c, station.num, 84, 57, 60, '#292819', 'center', 700, 'Consolas,monospace')
    line(c, 138, 24, 138, h - 24, '#453620', 3)
    text(c, equipment[station.id], 264, 57, 49, '#211d18', 'center', 700, 'SimSun,serif')
    for (const x of [23, w - 23]) {
      c.fillStyle = '#302a21'
      c.beginPath()
      c.arc(x, 56, 8, 0, Math.PI * 2)
      c.fill()
      line(c, x - 5, 59, x + 5, 53, '#a09572', 2)
    }
    grit(c, w, h, 20)
  })
  const w = Math.min(0.351, width * 0.74)
  box(g, M.dark, 0, 0, -0.007, w + 0.009, (w * 112) / 432 + 0.008, 0.012)
  const face = print(g, plate, 0, 0, 0, w, (w * 112) / 432, 0, 0, 0.23)
  g.userData.card = {
    id: station.id,
    width: w,
    show(expand) {
      const next = expand ? inset : plate
      if (face.material.map === next) return
      this.width = expand ? width : w
      face.material.map = face.material.emissiveMap = next
      face.scale.set(this.width, this.width * (expand ? 0.596 : 112 / 432), 1)
      face.updateMatrix()
    },
  }
}

// Locally seeded so evidence added to the bench doesn't reshuffle the rest of the set.
function hand(c, phrase, x, y, em, colour, angle = 0) {
  const rng = createRng(32107 + Math.floor(x))
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  for (const glyph of phrase) {
    c.save()
    c.translate(0, (rng() - 0.5) * em * 0.093)
    c.rotate((rng() - 0.5) * 0.128)
    text(
      c,
      glyph,
      0,
      0,
      em * (0.99 + rng() * 0.067),
      colour,
      'center',
      700,
      'KaiTi,STKaiti,"Microsoft YaHei",serif',
    )
    c.restore()
    c.translate(em * 0.966, 0)
  }
  c.restore()
}

function paperSlip(c, w, h, rng, fill) {
  c.beginPath()
  for (let i = 0; i < w; i += 8) c.lineTo(i, 13 + rng() * 9)
  for (let i = 0; i < h; i += 7) c.lineTo(w - 15 + rng() * 11, i)
  for (let i = w - 15; i > 0; i -= 9) c.lineTo(i, h - 14 + rng() * 11)
  for (let i = h - 11; i > 13; i -= 6) c.lineTo(8 + rng() * 13, i)
  c.closePath()
  c.fillStyle = fill
  c.fill()
  c.clip()
  const stain = c.createRadialGradient(w * 0.81, h * 0.26, 18, w * 0.51, h * 0.34, w * 0.65)
  stain.addColorStop(0, '#fff6df33')
  stain.addColorStop(0.74, '#b8845133')
  stain.addColorStop(1, '#482f1c88')
  rect(c, 0, 0, w, h, stain)
  for (let i = 0; i < 68; i++) {
    c.fillStyle = rng() < 0.35 ? '#3217111d' : '#78502524'
    c.beginPath()
    c.arc(rng() * w, rng() * h, rng() ** 3 * 10, 0, Math.PI * 2)
    c.fill()
  }
}

export function repairBench(table) {
  // The cassette actually covers the stamped three-wheel sketch. The separate
  // ceramic core covers the drawing of the missing end cap until it is lifted.
  const leaf = canvas(1104, 425, (c, w, h) => {
    const rng = createRng(87433)
    paperSlip(c, w, h, rng, '#d8c49b')
    for (let y = 52; y < h; y += 49) line(c, 0, y, w, y, '#49666d4f', 1.4)
    line(c, 64, 0, 64, h, '#a93b327d', 2)
    line(c, 70, 0, 70, h, '#a93b327d', 1)
    line(c, 520, 0, 527, h, '#7b5d423b', 9)
    line(c, 518, 0, 525, h, '#fff8c667', 4)
    for (let i = 0; i < 3; i++) {
      const x = 147 + i * 85
      c.strokeStyle = '#382c28'
      c.lineWidth = 4
      c.strokeRect(x, 139, 64, 81)
      for (const y of [154, 204]) line(c, x + 4, y, x + 57, y, '#382c28', 2)
      line(c, x + 24, 179, x + 42, 179, '#633c2c', 4)
    }
    hand(c, '北墙电箱', 135, 78, 53, '#652414', -0.038)
    hand(c, '翻到背面', 130, 330, 76, '#291e19', -0.042)
    line(c, 155, 384, 383, 364, '#34281b', 5)
    line(c, 253, 379, 390, 366, '#493221', 2.4)
    // The matching repair tag is also visible on the actual drawer and fuse holder.
    hand(c, '西柜最上层', 626, 336, 68, '#352821', 0.027)
    hand(c, '铜帽', 619, 105, 67, '#7d2d1f', -0.084)
    c.save()
    c.translate(870, 177)
    c.rotate(0.21)
    c.lineWidth = 4
    c.strokeStyle = '#41352c'
    for (const [x, span, height] of [
      [-153, 53, 76],
      [-100, 139, 58],
      [82, 53, 76],
    ])
      c.strokeRect(x, -height / 2, span, height)
    for (let x = -90; x < 32; x += 26) line(c, x, -27, x, 27, '#604028', 2)
    for (let x = 87; x < 133; x += 10) line(c, x, -27, x + 6, 31, '#7a411e', 3)
    c.beginPath()
    c.ellipse(110, 0, 59, 54, -0.11, 0, 6.52)
    c.strokeStyle = '#982a22'
    c.stroke()
    c.restore()
    c.beginPath()
    c.moveTo(704, 92)
    c.bezierCurveTo(797, 38, 904, 70, 966, 131)
    c.strokeStyle = '#872717'
    c.lineWidth = 4
    c.stroke()
    // A ring left by the night operator's enamel mug.
    c.strokeStyle = '#79442745'
    c.lineWidth = 9
    c.beginPath()
    c.arc(663, 370, 108, 0.9, 5.96)
    c.stroke()
    grit(c, w, h, 20)
  })
  const sheet = print(table, leaf, 0.557, 0.915, 0.477, 0.954, 0.387, 0.037, -half, 0.138)
  sheet.material.alphaTest = 0.5
  // Paper tape over a folded edge, with a small unglued end.
  for (const x of [0.216, 0.892]) {
    const strip = group(table, x, 0.9155, x > 0.5 ? 0.283 : 0.31, x > 0.5 ? 0.224 : -0.139)
    box(strip, M.ochre, 0, 0.001, 0, 0.146, 0.002, 0.033)
    box(strip, M.ivory, 0.077, 0.005, 0, 0.019, 0.002, 0.033).rotation.z = 0.426
  }
}

// A common enamel stencil marks the two ends of the maintenance job.
export function fuseTag(p, x, y, z, w) {
  const tag = canvas(440, 152, (c, width, h) => {
    rect(c, 0, 0, width, h, '#d79232')
    const rng = createRng(2019)
    for (let i = 0; i < 770; i++) rect(c, rng() * width, rng() * h, 1 + rng() * 8, rng() * 4, '#3e231741')
    c.strokeStyle = '#2e251e'
    c.lineWidth = 5
    c.strokeRect(12, 12, width - 24, h - 24)
    for (const x of [59, 170]) rect(c, x, 49, 34, 54, '#2e251e')
    c.strokeRect(93, 56, 77, 40)
    line(c, 231, 29, 231, 123, '#2e251e', 4)
    text(c, 'F2', 320, 81, 97, '#2e251e', 'center', 800, 'Consolas,monospace')
    grit(c, width, h, 19)
  })
  print(p, tag, x, y, z, w, (w * 152) / 440, 0, 0, 0.39)
}

export function partsDrawer(drawer) {
  fuseTag(drawer, -0.351, 0.004, 0.031, 0.293)
  for (const x of [-0.088, 0.088]) {
    box(drawer, M.ochre, x, 0.022, 0.082, 0.034, 0.041, 0.032, 0.004)
    box(drawer, M.rust, x - 0.01, 0.022, 0.082, 0.004, 0.0415, 0.033)
  }
  // A lined parts well stops the tiny copper cap disappearing into the loose sheets.
  box(drawer, M.rubber, 0, -0.102, -0.236, 0.247, 0.014, 0.182, 0.005)
  for (const edge of [-1, 1]) {
    box(drawer, M.brass, edge * 0.12, -0.095, -0.236, 0.007, 0.022, 0.18)
    box(drawer, M.brass, 0, -0.095, -0.236 + edge * 0.086, 0.242, 0.022, 0.007)
  }
}

export function mainsLine(room) {
  // A run of old textile cable secured to the walls, from the cutout to the receiver.
  tube(
    room,
    M.ochre,
    [
      [4.18, 1.561, -5.18],
      [4.34, 1.564, -5.18],
      [4.381, 1.677, -5.18],
      [4.381, 2.24, -5.18],
      [4.45, 2.318, -5.18],
      [5.59, 2.319, -5.18],
      [6.253, 2.318, -5.18],
      [6.357, 2.317, -5.1],
      [6.357, 2.314, -4.42],
      [6.357, 2.316, -3.08],
      [6.357, 2.318, -2.02],
      [6.357, 2.248, -1.937],
      [6.357, 1.219, -1.937],
      [6.221, 1.214, -1.937],
      [6.1, 1.214, -1.937],
    ],
    0.024,
    78,
  )
  for (const x of [4.59, 5.497, 6.11]) {
    box(room, M.iron, x, 2.318, -5.24, 0.046, 0.125, 0.14)
    box(room, M.silver, x, 2.318, -5.144, 0.036, 0.087, 0.021)
  }
  for (const z of [-4.744, -3.114, -2.312]) {
    box(room, M.iron, 6.438, 2.318, z, 0.13, 0.128, 0.05)
    box(room, M.silver, 6.323, 2.318, z, 0.025, 0.087, 0.034)
  }
}

export function transportKey(radio) {
  const key = group(radio, -0.398, -0.091, 0.341)
  cyl(key, M.brass, 0, 0, 0, 0.069, 0.023, 'z', 0.065, 28)
  cyl(key, M.black, 0, 0, 0.014, 0.058, 0.012, 'z', 0.059, 28)
  ring(key, M.iron, 0, 0, 0.02, 0.055, 0.003)
  // Three sides, one point to the right: the playback key is part of the grille.
  const icon = cyl(key, M.ivory, 0.005, 0, 0.021, 0.035, 0.004, 'z', 0.035, 3)
  icon.rotateY(half)
  return { key, icon }
}

export function photoLever(bench, moving) {
  const x = -0.52,
    y = 1.035,
    z = -0.052
  const base = group(bench, x, y, z)
  box(base, M.iron, 0, -0.096, 0.074, 0.224, 0.051, 0.39, 0.019)
  for (const side of [-1, 1]) {
    box(base, M.dark, 0.072 * side, -0.025, 0, 0.044, 0.146, 0.126, 0.014)
    cyl(base, M.brass, 0.102 * side, 0, 0, 0.034, 0.024, 'x')
  }
  cyl(base, M.iron, 0, 0, 0, 0.026, 0.235, 'x')
  const pivot = group(moving, bench.position.x + z, y, bench.position.z - x, half)
  const arm = group(pivot)
  arm.rotation.x = -0.503
  box(arm, M.silver, 0, 0, 0.121, 0.044, 0.023, 0.259, 0.008)
  cyl(arm, M.iron, 0, 0, 0.244, 0.021, 0.264, 'x')
  const bakelite = M.ivory.clone()
  bakelite.emissive.setHex(0x6c4c33)
  const grip = cyl(arm, bakelite, 0, 0, 0.244, 0.037, 0.23, 'x', 0.037, 24)
  for (const s of [-1, 1]) {
    ring(arm, M.brass, 0.105 * s, 0, 0.244, 0.038, 0.004, 'x')
    ring(arm, M.rust, 0.086 * s, 0, 0.244, 0.037, 0.003, 'x')
  }
  // Mount a curved, engraved thumb rest directly on the moving bar.
  const imprint = canvas(364, 113, (c, w, h) => {
    rect(c, 0, 0, w, h, '#d6c098')
    text(c, '压 住', w / 2, 55, 78, ink, 'center', 900, 'SimHei,sans-serif')
    for (const x of [45, w - 45]) {
      for (const y of [26, 56]) {
        line(c, x - 23, y, x, y + 26, ink, 9)
        line(c, x + 23, y, x, y + 26, ink, 9)
      }
    }
    grit(c, w, h, 15)
  })
  const rest = group(arm, 0, 0, 0.244)
  rest.rotation.x = -0.36
  box(rest, bakelite, 0, 0, 0.03, 0.163, 0.055, 0.018, 0.007)
  print(rest, imprint, 0, 0, 0.0395, 0.158, 0.049, 0, 0, 0.34)
  const socket = group(base, 0.072, 0.055, -0.006)
  cyl(socket, M.black, 0, 0, 0, 0.021, 0.022)
  const lamp = cyl(socket, M.black, 0, 0.013, 0, 0.016, 0.011)
  lamp.userData.live = true
  return { arm, grip, lamp }
}

// The display is a texture on the CRT itself, including during the final camera move.
export function archiveScreen(pc) {
  const frames = ['保存现场', '待封存', '已封存'].map((label, s) =>
    canvas(512, 359, (c, w, h) => {
      rect(c, 0, 0, w, h, '#081913')
      const phosphor = '#ace996'
      const mono = 'Consolas,"Microsoft YaHei",monospace'
      text(c, 'B-07   1999.11.17   02:17', 30, 37, 29, phosphor, 'left', 500, mono)
      line(c, 29, 66, w - 29, 66, '#588355', 2)
      text(c, '主室', 31, 114, 28, phosphor)
      text(c, '隔间', 31, 183, 28, phosphor)
      for (let row = 0; row < 2; row++) {
        const baseline = 116 + row * 69
        c.beginPath()
        for (let x = 0; x < 358; x++) {
          const t = x % 84
          const pulse =
            x < 84 * (row === 1 && s === 2 ? 4 : 3) ? Math.sin(t * 2.12) * Math.exp(-t / 8) * 33 : 0
          const y = baseline + pulse + Math.sin(x * 0.51) * 1.3
          c.lineTo(x + 117, y)
        }
        c.strokeStyle = phosphor
        c.lineWidth = 2.6
        c.stroke()
      }
      text(
        c,
        s === 2 ? '署名   __________' : s ? '母盘　B–07' : '值班记录',
        32,
        243,
        30,
        '#7dbc83',
        'left',
        500,
        mono,
      )
      text(c, '> ' + label + '  _', 30, 304, 41, phosphor, 'left', 600, mono)
      for (let i = 0; i < h; i += 4) rect(c, 0, i, w, 1, '#0004')
      grit(c, w, h, 8)
    }),
  )
  const screen = print(pc, frames[0], 0, 0.421, 0.337, 0.514, 0.364, 0, 0, -1)
  return { screen, frames }
}

export function followShift(evidence, game, dt) {
  const p = game.s.progress
  const { terminal, transport, press, dial } = evidence
  terminal.screen.material.map = terminal.frames[p.finished ? 2 : p.reel ? 1 : 0]
  const active = !!game.playback
  transport.key.position.z = damp(transport.key.position.z, active ? 0.321 : 0.341, 26, dt)
  transport.icon.material = active ? M.hot : game.board.canPlay ? M.mint : M.ivory
  dial.material.color.setScalar(p.power ? 1 : 0.39)
  const held = game.developHeld && game.top === 'photo' && !p.photo
  press.arm.rotation.x = damp(press.arm.rotation.x, held ? 0.036 : -0.503, 24, dt)
  press.lamp.material = p.photo ? M.mint : held ? M.hot : M.black
}
