// Offline print shop. The checked-in atlases, including rasterised type, are the versioned reference assets.
import { createCanvas } from '@napi-rs/canvas'
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const mod = await build({
  entryPoints: [fileURLToPath(new URL('../materials.ts', import.meta.url))],
  format: 'esm',
  write: false,
  bundle: true,
})
const { SHOPS } = await import(
  'data:text/javascript;base64,' + Buffer.from(mod.outputFiles[0].contents).toString('base64')
)
const base = createCanvas(4096, 2048)
const goods = createCanvas(2048, 3072)
let c = base.getContext('2d')
const white = '#fff0ce',
  dark = '#14262b',
  gold = '#efb854',
  red = '#d44827',
  green = '#08665b'
const colorways = [
  [dark, white, gold],
  ['#ad2924', white, '#f4b848'],
  ['#f9e6bf', '#4b2521', red],
  ['#0e5146', '#ceffe0', '#d8ac5f'],
  ['#431f3e', '#ffdaa5', '#eb5359'],
  ['#1c303f', '#eaf9ff', '#53bfc0'],
  ['#57231d', gold, white],
  ['#eedfdb', '#421923', '#b94653'],
]
function rect(x, y, w, h, fill) {
  c.fillStyle = fill
  c.fillRect(x, y, w, h)
}
function circle(x, y, r, fill) {
  c.beginPath()
  c.arc(x, y, r, 0, 2 * Math.PI)
  c.fillStyle = fill
  c.fill()
}
function text(s, x, y, size, color, font = 'bold Arial', max = 500, align = 'center') {
  const bold = font.startsWith('bold ')
  c.font = (bold ? 'bold ' : '') + size + 'px ' + (bold ? font.slice(5) : font)
  c.textAlign = align
  c.textBaseline = 'middle'
  c.fillStyle = color
  c.fillText(s, x, y, max)
}
function clip(x, y, w, h, draw) {
  c.save()
  c.translate(x, y)
  c.beginPath()
  c.rect(0, 0, w, h)
  c.clip()
  draw()
  c.restore()
}
function emblem(x, y, r, col, flower) {
  c.save()
  c.translate(x, y)
  for (let a = 0; a < 8; a++) {
    c.rotate(Math.PI / 4)
    c.beginPath()
    c.ellipse(0, -r * 0.63, flower ? r * 0.17 : r * 0.087, r * 0.37, 0, 0, 2 * Math.PI)
    c.fillStyle = col
    c.fill()
  }
  circle(0, 0, r * 0.12, col)
  c.restore()
}
const names = [
  ...SHOPS,
  'FRESH MARKET',
  'P / PARKING',
  'STARDUST',
  'ORBIT CINEMA',
  'SERVICE',
  'EXIT',
  'JINHAI PLAZA',
  'EAST LIFTS',
  'B2',
  'B1',
  '1F',
  '2F',
  '3F',
  '4F',
  '5F',
  'LIFT',
  'RESET',
  'SECURITY',
  'CAUTION',
  'NOODLES',
  ...Array.from({ length: 11 }, (_, i) => 'A ' + String(i + 1).padStart(2, '0')),
  'WEST LIFTS',
]
const tagline = [
  'THE EVERYDAY COLLECTION',
  'SINCE 1984',
  'DESIGN     /     STUDIO',
  'MAISON DE JINHAI',
  'BOUTIQUE',
  'STATIONERY & GIFTS',
  'OPEN DAILY    10–22',
  'MODERN ESSENTIALS',
]
const han = [
  '生鲜超市',
  '地下停车场',
  '星梦乐园',
  '金海影院',
  '员工通道',
  '安全出口',
  '金海广场',
  '东区观光梯',
  '停车场',
  '超市',
  '首层',
  '服饰',
  '美食',
  '乐园',
  '影院',
  '电梯',
  '恢复供电',
  '值班室',
  '小心地滑',
  '面馆',
]
names.forEach((name, i) =>
  clip((i % 8) * 512, Math.floor(i / 8) * 128, 512, 128, () => {
    const [bg, fg, accent] =
      i >= 32
        ? ([
            [green, white, gold],
            [dark, gold, white],
            ['#381442', '#ff5acc', '#53f9f9'],
            ['#59172b', gold, white],
            ['#123846', white, gold],
            [green, white, white],
            [dark, gold, white],
            [dark, white, gold],
          ][i - 32] ?? (i < 47 ? [dark, white, gold] : i < 52 ? [red, white, gold] : [green, white, '#ddb257']))
        : colorways[i % 8]
    rect(0, 0, 512, 128, bg)
    rect(9, 7, 494, 2, accent)
    rect(9, 119, 494, 2, accent)
    if (i >= 40 && i <= 46) {
      text(name, 127, 68, 93, fg, 'bold Arial')
      rect(236, 26, 3, 76, accent)
      text(han[i - 32], 364, 65, 50, accent, 'bold Microsoft YaHei', 212)
    } else if (i >= 52) {
      text(name, 118, 65, 73, fg, 'bold Arial', 212)
      text(
        ['FRUIT', 'DRINKS', 'COFFEE', 'NOODLES', 'CEREAL', 'SNACKS', 'HOME', 'CARE', 'TEA', 'PASTA', 'GIFTS', 'WEST'][
          i - 52
        ],
        366,
        63,
        37,
        accent,
        'bold Arial',
        219,
      )
    } else {
      const mark = i % 3 === 0 || i === 38
      if (mark) emblem(57, 63, 39, accent, i % 2 === 0)
      const cx = mark ? 293 : 256
      const word = i % 5 === 1 || i % 5 === 4 ? 'Georgia' : i % 5 === 2 ? 'Impact' : 'bold Arial'
      const label = i < 32 && i % 4 === 1 ? name.split('').join(' ') : name
      text(label, cx, 52, i >= 32 ? 56 : 66, fg, word, mark ? 381 : 463)
      text(
        i < 32 ? tagline[i % 8] : han[i - 32],
        cx,
        99,
        i < 32 ? 15 : 25,
        accent,
        i < 32 ? 'bold Arial' : 'bold Microsoft YaHei',
        386,
      )
    }
  }),
)
for (let i = 0; i < 16; i++)
  clip(i * 256, 1024, 256, 512, () => {
    const [bg, fg, ink] = colorways[(i + 1) % 8]
    if (i === 14) {
      for (let j = 0; j < 9; j++)
        for (const side of [-1, 1]) {
          c.save()
          c.translate(128, 105 + 38 * j)
          c.rotate(side * (0.61 + 0.038 * j))
          c.fillStyle = side < 0 ? '#d4ff9b' : '#a8e780'
          c.beginPath()
          c.ellipse(0, -64, 19 + (j % 3) * 3, 78, 0, 0, Math.PI * 2)
          c.fill()
          c.restore()
        }
      rect(125, 45, 6, 466, '#fcffba')
      return
    }
    if (i === 15) {
      for (let j = 0; j < 200; j++) {
        circle(128 + Math.sin(j * 3.7) * j * 0.52, 239 + Math.cos(j * 3.1) * j, 1 + (200 - j) * 0.06, '#362e275f')
      }
      return
    }
    rect(0, 0, 256, 512, bg)
    if (i % 3 === 0) {
      circle(176, 182, 139, ink)
      for (let j = 0; j < 22; j++) {
        c.beginPath()
        c.moveTo(-10, 199 + j * 8)
        c.bezierCurveTo(58, 74 + j * 7, 142, 399 - j * 2, 266, 143 + j * 6)
        c.strokeStyle = fg
        c.lineWidth = 2.7
        c.stroke()
      }
      rect(0, 359, 256, 154, bg)
      text('TIDE', 128, 408, 78, fg, 'Georgia', 236)
    } else if (i % 3 === 1) {
      circle(119, 217, 168, ink)
      for (let j = 0; j < 6; j++) {
        c.save()
        c.translate(129, 233)
        c.rotate(j * 1.047198)
        c.fillStyle = j % 2 === 0 ? fg : bg
        c.beginPath()
        c.ellipse(0, -69, 35, 70, 0, 0, 2 * Math.PI)
        c.fill()
        c.restore()
      }
      circle(129, 233, 28, ink)
      text('IN BLOOM', 128, 421, 47, fg, 'bold Georgia', 225)
    } else {
      rect(18, 68, 220, 306, ink)
      circle(130, 202, 88, bg)
      text('06', 128, 186, 161, fg, 'Impact', 192)
      text('01', 127, 307, 132, fg, 'Impact', 192)
      text('SUMMER', 128, 418, 45, fg, 'bold Arial', 222)
    }
    text('J I N H A I      /      2 0 0 8', 128, 27, 13, fg, 'bold Arial')
    text('金 海 广 场', 128, 474, 24, fg, 'bold Microsoft YaHei')
  })
// 64x80 glyphs covering ASCII. The HUD renderer samples these without installing any fonts at runtime.
for (let i = 32; i < 127; i++) {
  const x = ((i - 32) % 64) * 64,
    y = 1536 + Math.floor((i - 32) / 64) * 80
  text(String.fromCharCode(i), x + 32, y + 37, 57, 'white', 'bold Arial', 62)
}
clip(0, 1712, 2048, 336, () => {
  text('AFTER CLOSING', 1024, 158, 304, '#fff8e9', 'Impact', 2008)
})
clip(2048, 1712, 2048, 336, () => {
  text('闭  店  之  后', 1024, 144, 235, '#fff8e9', 'bold Microsoft YaHei', 1954)
})

c = goods.getContext('2d')
for (let i = 0; i < 1536; i++)
  clip((i % 32) * 64, Math.floor(i / 32) * 64, 64, 64, () => {
    const a = `hsl(${(i * 137.51) % 360} ${52 + (i % 35)}% ${22 + (i % 36)}%)`
    const b = `hsl(${(i * 137.51 + 47) % 360} 80% 72%)`
    rect(0, 0, 64, 64, a)
    rect(0, 0, 64, 6, b)
    rect(0, 59, 64, 5, b)
    for (let j = 0; j < 6; j++) rect(2 + j * 2, 43, 1, 10 - (j % 2), white)
    rect(0, 12 + (i % 6), 64, 24, i % 3 === 0 ? white : b)
    circle(35, 25 + (i % 6), 10 + (i % 5), a)
    text(
      ['POP', 'GOLD', 'DAY', 'Nº', '8', 'JH', 'LEAF', 'SUN', 'KO', 'EA'][i % 10],
      35,
      25 + (i % 6),
      12,
      white,
      'bold Arial',
      23,
    )
    text(String(10000 + i), 35, 49, 7, white)
    rect(17, 55, 40, 1, b)
  })
for (const [id, ctx] of [
  ['print', base],
  ['goods', goods],
]) {
  const rgba = ctx.getContext('2d').getImageData(0, 0, ctx.width, ctx.height).data
  const pixels = deflateSync(rgba, { level: 9 })
  writeFileSync(new URL(id + '.z', import.meta.url), pixels)
  console.log(id, pixels.length)
}
