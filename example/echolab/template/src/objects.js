import * as T from 'three/webgpu'
import {
  M,
  material,
  group,
  canvas,
  text,
  rect,
  line,
  grit,
  scuff,
  half,
  pi,
  tau,
  box,
  sphere,
  cyl,
  ring,
  tube,
  print,
  mesh,
  still,
  batch,
  rnd,
  ink,
  paper,
} from './art.js'
import { PIN } from './state.js'

const brass = M.brass,
  black = M.black,
  steel = M.silver
const yellow = material(0xffb62d, 0.45, 0.08, 'tin')
const lens = material(0x123332, 0.15, 0.57)
const chrome = material(0xd3c19b, 0.34, 0.55, 'tin')
const bolts = (o, x, y, z, r = 0.003) => {
  for (let i of [-1, 1])
    for (let j of [-1, 1]) {
      cyl(o, M.iron, i * x, j * y, z, r, 0.002, 'z', r, 8)
      box(o, M.black, i * x, j * y, z + 0.0012, r * 1.3, r * 0.18, 0.00055).rotation.z = i * j * 0.7
    }
}
function cassette() {
  const o = group()
  box(o, yellow, 0, 0, 0, 0.196, 0.121, 0.022, 0.006)
  box(o, M.rust, 0, 0, 0, 0.1963, 0.1208, 0.003, 0.001)
  box(o, yellow, 0, -0.046, 0, 0.133, 0.029, 0.028, 0.004)
  for (const back of [false, true]) {
    const face = group(o, 0, 0, 0, back ? pi : 0)
    const label = canvas(820, 330, (c, w, h) => {
      rect(c, 0, 0, w, h, back ? '#bba26d' : '#dac17e')
      rect(c, 0, 8, w, 164, '#ebdfb9')
      for (let i of [0, 1, 2]) line(c, 0, 60 + i * 46, w, 60 + i * 46, '#796f56', 2)
      rect(c, 0, 172, w, 42, '#292a24')
      text(c, back ? 'B' : 'A', 57, 91, 84, ink, 'center', 900)
      if (back) {
        c.save()
        c.translate(421, 91)
        c.rotate(-0.055)
        text(c, PIN.split('').join('  '), 0, 0, 136, '#672419', 'center', 900, 'Consolas, monospace')
        c.restore()
        text(c, '校准', 733, 87, 41, ink, 'center')
      } else {
        text(c, '第 七 试 验 室', 307, 87, 42, '#322c23', 'center')
        text(c, '07', 690, 92, 138, ink, 'center', 900, 'Arial')
        for (let j = 0; j < 3; j++)
          line(c, 457 + j * 43, 167, 553 + j * 43, 7, ['#6c2620', '#ac5727', '#cb892b'][j], 32)
      }
      text(c, 'TYPE I', 65, 270, 27, ink, 'center', 800, 'Consolas')
      text(c, 'C 60', 737, 272, 35, ink, 'center', 800, 'Consolas')
      scuff(c, w, h, 840)
      grit(c, w, h, 19)
    })
    print(face, label, 0, 0.013, 0.0112, 0.173, 0.069, 0, 0, 0.1)
    box(face, brass, 0, -0.005, 0.01175, 0.117, 0.028, 0.0015, 0.001)
    box(face, M.black, 0, -0.005, 0.0128, 0.111, 0.023, 0.0013)
    for (let side of [-1, 1]) {
      cyl(face, M.ivory, side * 0.038, -0.005, 0.0138, 0.0116, 0.002, 'z')
      cyl(face, M.black, side * 0.038, -0.005, 0.0152, 0.0086, 0.0016, 'z')
      for (let i = 0; i < 6; i++) {
        const a = (i * tau) / 6
        box(
          face,
          M.ivory,
          side * 0.038 + 0.007 * Math.cos(a),
          -0.005 + 0.007 * Math.sin(a),
          0.016,
          0.0038,
          0.0028,
          0.001,
        ).rotation.z = a
      }
      for (const x of [0.03, 0.052])
        cyl(face, M.black, side * x, -0.05, 0.014, x === 0.03 ? 0.0034 : 0.005, 0.001, 'z')
    }
    box(face, M.rust, 0, -0.005, 0.0138, 0.034, 0.016, 0.001)
    for (let i = -3; i <= 3; i++) box(face, M.ivory, i * 0.005, -0.009, 0.0146, 0.0005, 0.003, 0.0004)
    bolts(face, 0.09, 0.053, 0.0115, 0.0032)
  }
  return o
}
function flashlight() {
  const o = group()
  const coating = material(0x3e4543, 0.445, 0.48, 'tin')
  cyl(o, coating, 0, 0, 0.01, 0.024, 0.202, 'z')
  cyl(o, M.grate, 0, 0, 0.036, 0.0247, 0.085, 'z')
  for (let i = 0; i < 19; i++) ring(o, black, 0, 0, -0.003 + i * 0.0043, 0.02475, 0.0009)
  cyl(o, coating, 0, 0, -0.088, 0.026, 0.046, 'z', 0.042, 32)
  cyl(o, coating, 0, 0, -0.136, 0.043, 0.052, 'z', 0.043, 32)
  for (const z of [-0.158, -0.118, -0.111, -0.065, -0.054, 0.083, 0.101, 0.11])
    ring(
      o,
      z === -0.158 || z === -0.065 || z === 0.083 ? brass : M.iron,
      0,
      0,
      z,
      z < -0.1 ? 0.043 : 0.025,
      0.0019,
    )
  cyl(o, steel, 0, 0, -0.162, 0.038, 0.003, 'z')
  cyl(o, M.ivory, 0, 0, -0.164, 0.018, 0.004, 'z')
  cyl(o, brass, 0, 0, -0.167, 0.007, 0.002, 'z')
  for (let i = 0; i < 14; i++) ring(o, M.iron, 0, 0, -0.147 + i * 0.00186, 0.043, 0.00045, 'z', 24)
  box(o, M.iron, 0, 0.024, -0.028, 0.022, 0.009, 0.037, 0.004)
  box(o, black, 0, 0.029, -0.03, 0.015, 0.006, 0.019, 0.002)
  for (let i = 0; i < 4; i++) box(o, steel, 0, 0.032, -0.037 + i * 0.004, 0.013, 0.0006, 0.001)
  return o
}
export function reel(p, x, y, z, r, m = steel) {
  const o = group(p, x, y, z)
  cyl(o, M.black, 0, 0, 0, r * 0.89, r * 0.1, 'z', r * 0.89, 40)
  const shape = new T.Shape()
  shape.absarc(0, 0, r, 0, tau, false)
  for (let i = 0; i < 3; i++) {
    const a = (i * tau) / 3,
      b = a + 1.01
    const path = new T.Path()
    path.absarc(0, 0, r * 0.77, a, b, false)
    path.absarc(0, 0, r * 0.39, b, a, true)
    path.closePath()
    shape.holes.push(path)
  }
  const g = new T.ExtrudeGeometry(shape, { depth: r * 0.035, bevelEnabled: false, curveSegments: 20 })
  mesh(o, g, m, 0, 0, r * 0.069)
  mesh(o, g, m, 0, 0, -r * 0.104)
  for (const side of [-1, 1]) {
    cyl(o, M.iron, 0, 0, r * 0.128 * side, r * 0.245, r * 0.06, 'z')
    cyl(o, brass, 0, 0, r * 0.16 * side, r * 0.13, r * 0.04, 'z', r * 0.13, 8)
    cyl(o, M.black, 0, 0, r * 0.19 * side, r * 0.055, r * 0.03, 'z')
  }
  return o
}
export function makeItem(id, held = false) {
  let o = group()
  if (id === 'tape') o = cassette()
  if (id === 'torch') o = flashlight()
  if (id === 'cell') {
    cyl(o, steel, 0, 0, 0, 0.023, 0.092)
    cyl(o, M.red, 0, 0.028, 0, 0.0233, 0.03)
    ring(o, black, 0, 0.044, 0, 0.022, 0.0016, 'y')
    cyl(o, brass, 0, 0.048, 0, 0.009, 0.005)
    box(o, M.ivory, 0, 0.028, 0.0236, 0.012, 0.002, 0.001)
    box(o, M.ivory, 0, 0.028, 0.0237, 0.002, 0.012, 0.001)
  }
  if (id === 'cap' || id === 'fuse' || id === 'core') {
    if (id !== 'cap') {
      cyl(o, M.ivory, 0, 0, 0, 0.017, 0.091, 'x')
      for (let i = -2; i < 3; i++) ring(o, M.ivory, i * 0.012, 0, 0, 0.0169, 0.0008, 'x')
    }
    for (const x of id === 'cap' ? [0] : id === 'core' ? [-0.04] : [-0.04, 0.04]) {
      cyl(o, brass, x, 0, 0, 0.0195, 0.026, 'x')
      for (let i of [-1, 1]) ring(o, chrome, x + 0.009 * i, 0, 0, 0.0195, 0.001, 'x')
      cyl(o, M.iron, x, 0, 0, 0.011, 0.027, 'x')
    }
  }
  if (id === 'key') {
    ring(o, brass, 0.047, 0, 0, 0.026, 0.008)
    ring(o, chrome, 0.047, 0, 0.005, 0.027, 0.0015)
    box(o, brass, -0.028, 0, 0, 0.101, 0.013, 0.008, 0.002)
    box(o, brass, 0.008, 0, 0, 0.013, 0.023, 0.013, 0.001)
    for (let i = 0; i < 4; i++)
      box(o, brass, -0.074 + 0.009 * i, -0.009, 0, 0.005, 0.01 + (i % 3) * 0.005, 0.006)
    box(o, chrome, -0.033, 0.003, 0.004, 0.083, 0.002, 0.001)
  }
  if (id === 'lantern') {
    cyl(o, brass, 0, -0.123, 0, 0.045, 0.052, 'y', 0.075)
    for (const y of [-0.146, -0.135, -0.102, 0.071, 0.104])
      ring(o, chrome, 0, y, 0, y < -0.11 ? 0.07 : 0.046, 0.004, 'y')
    const glass = new T.MeshStandardMaterial({
      color: 0xd9bc8c,
      transparent: true,
      opacity: 0.24,
      metalness: 0.29,
      roughness: 0.18,
      depthWrite: false,
    })
    sphere(o, glass, 0, -0.019, 0, 0.055, 0.097, 0.055)
    cyl(o, brass, 0, -0.082, 0, 0.027, 0.026)
    cyl(o, M.black, 0, -0.057, 0, 0.007, 0.03)
    for (const side of [-1, 1]) {
      tube(
        o,
        brass,
        [
          [0.05 * side, -0.12, 0],
          [0.074 * side, -0.065, 0],
          [0.07 * side, 0.064, 0],
          [0.04 * side, 0.089, 0],
        ],
        0.008,
      )
      tube(
        o,
        chrome,
        [
          [0.074 * side, -0.066, 0.005],
          [0.05 * side, -0.038, 0.035],
          [0.037 * side, 0.009, 0.048],
          [0, 0.046, 0.048 + side * 0.002],
          [-0.041 * side, 0.057, 0.031],
          [-0.072 * side, 0.055, 0.005],
        ],
        0.0016,
      )
    }
    cyl(o, brass, 0, 0.083, 0, 0.042, 0.046, 'y', 0.055)
    cyl(o, M.iron, 0, 0.113, 0, 0.028, 0.025)
    cyl(o, brass, 0, 0.135, 0, 0.025, 0.023, 'y', 0.055)
    for (let i = 0; i < 12; i++)
      cyl(o, M.black, 0.048 * Math.cos((i * pi) / 6), 0.083, 0.048 * Math.sin((i * pi) / 6), 0.005, 0.006)
    // Fold the carrying bail around the back of the tank in close-up.
    const bail = group(o, 0, 0.043, 0)
    if (held) bail.rotation.x = -2.62
    for (const side of [-1, 1]) {
      cyl(o, M.iron, side * 0.076, 0.043, 0, 0.007, 0.016, 'x')
      cyl(o, brass, side * 0.085, 0.043, 0, 0.004, 0.003, 'x')
    }
    tube(
      bail,
      M.iron,
      [
        [-0.081, 0, 0],
        [-0.086, 0.1, 0],
        [0, 0.142, 0],
        [0.086, 0.1, 0],
        [0.081, 0, 0],
      ],
      0.0035,
    )
  }
  if (id === 'lighter') {
    const shell = held ? material(0xe0d5bc, 0.46, 0.29, 'tin') : steel
    box(o, shell, 0, -0.012, 0, 0.057, 0.064, 0.021, 0.005)
    if (held) {
      box(o, brass, 0, 0.016, 0, 0.0576, 0.0026, 0.0217, 0.001)
      box(o, chrome, 0, 0.019, 0, 0.054, 0.0036, 0.0208, 0.001)
      const lid = group(o, -0.028, 0.02, 0)
      lid.rotation.z = 1.93
      box(lid, shell, 0.028, 0.014, 0, 0.057, 0.027, 0.021, 0.005)
      box(lid, M.black, 0.028, 0.001, 0, 0.049, 0.002, 0.015)
      box(o, shell, 0.006, 0.033, 0, 0.028, 0.025, 0.016, 0.003)
      box(o, chrome, 0.006, 0.044, 0, 0.0278, 0.0014, 0.0161, 0.0006)
      cyl(o, black, 0.005, 0.045, 0, 0.0045, 0.002)
      for (const y of [0.029, 0.037])
        for (let i = -1; i <= 1; i++) cyl(o, M.black, 0.006 + 0.007 * i, y, 0.008, 0.002, 0.001, 'z')
      for (const side of [-1, 1]) {
        box(o, steel, -0.015, 0.026, side * 0.007, 0.009, 0.013, 0.002, 0.001)
        cyl(o, brass, -0.015, 0.031, side * 0.0083, 0.0026, 0.0012, 'z')
      }
      cyl(o, M.iron, -0.015, 0.031, 0, 0.0065, 0.012, 'z')
      for (let i = 0; i < 16; i++) {
        const a = (i * tau) / 16
        box(
          o,
          chrome,
          -0.015 + 0.0065 * Math.cos(a),
          0.031 + 0.0065 * Math.sin(a),
          0,
          0.001,
          0.001,
          0.0117,
        ).rotation.z = a
      }
    } else box(o, steel, 0, 0.034, 0, 0.057, 0.027, 0.021, 0.005)
    cyl(o, brass, -0.028, 0.02, 0, 0.003, 0.017, 'z')
    box(o, M.black, 0, 0.02, 0, 0.054, 0.0016, 0.02)
    ring(o, brass, 0, -0.011, 0.011, 0.012, 0.0011)
  }
  if (id === 'oil') {
    const body = material(0x693d1b, 0.2, 0.25)
    cyl(o, body, 0, -0.01, 0, 0.039, 0.126)
    cyl(o, body, 0, 0.064, 0, 0.017, 0.028, 'y', 0.039)
    cyl(o, M.black, 0, 0.082, 0, 0.018, 0.021)
    cyl(o, M.ivory, 0, -0.016, 0, 0.0394, 0.059)
    cyl(o, M.red, 0, -0.032, 0, 0.0398, 0.008)
    const petrol = canvas(192, 98, (c, w, h) => {
      rect(c, 0, 0, w, h, paper)
      text(c, '灯用煤油', w / 2, 33, 33, ink, 'center')
      text(c, 'B-07    250 mL', w / 2, 72, 20, '#803222', 'center')
      grit(c, w, h, 16)
    })
    print(o, petrol, 0, -0.008, 0.04, 0.051, 0.029)
  }
  if (id === 'scope') {
    box(o, M.iron, 0, 0, 0, 0.172, 0.046, 0.047, 0.009)
    cyl(o, black, 0, 0.017, 0, 0.021, 0.044, 'z')
    for (let s of [-1, 1]) {
      const x = s * 0.055
      box(o, M.ivory, x, 0, 0, 0.089, 0.089, 0.083, 0.015)
      for (let k of [-1, 1]) {
        cyl(o, brass, x + 0.029 * k, 0.044, 0, 0.005, 0.004, 'y', 0.005, 8)
        box(o, M.iron, x + 0.029 * k, 0.046, 0, 0.006, 0.001, 0.001)
      }
      cyl(o, M.green, x, 0, -0.063, 0.042, 0.079, 'z')
      for (let i = 0; i < 8; i++) ring(o, M.iron, x, 0, -0.065 - i * 0.004, 0.042, 0.001, 'z', 18)
      cyl(o, M.black, x, 0, 0.064, 0.033, 0.048, 'z', 0.029)
      cyl(o, M.black, x, 0, -0.105, 0.044, 0.024, 'z')
      for (let z of [0.091, -0.119]) {
        cyl(o, lens, x, 0, z, 0.032, 0.005, 'z')
        ring(o, M.iron, x, 0, z, 0.033, 0.003)
      }
      for (let i = 0; i < 5; i++) ring(o, M.iron, x, 0, 0.055 + i * 0.005, 0.031, 0.0014)
    }
  }
  if (id === 'spool') o = reel(null, 0, 0, 0, 0.132)
  if (id === 'photo') {
    box(o, M.ivory, 0, 0, 0, 0.208, 0.159, 0.002)
    print(o, still('film'), 0, 0.009, 0.0013, 0.192, 0.12)
    const t = canvas(640, 426, (c, w, h) => {
      rect(c, 0, 0, w, h, paper)
      grit(c, w, h, 13)
      text(c, '走廊多了一段', 320, 130, 45, ink, 'center', 600)
      text(c, '拿到母盘，往南跑。', 320, 226, 42, ink, 'center', 500)
      text(c, '11 / 17     B–07', 494, 354, 24, ink, 'center', 500)
    })
    print(o, t, 0, 0, -0.0015, 0.208, 0.159, pi)
  }
  o.name = 'item:' + id
  batch(o)
  return o
}
export function notebook(p, x, y, z, angle = 0, open = true) {
  const g = group(p, x, y, z, angle)
  for (let s of open ? [-1, 1] : [1]) {
    const a = group(g)
    a.rotation.z = s * 0.034
    box(a, M.rust, s * 0.138, 0.004, 0, 0.283, 0.012, 0.358, 0.004)
    box(a, M.ivory, s * 0.137, 0.019, 0, 0.267, 0.023, 0.343, 0.005)
    const t = canvas(384, 512, (c, w, h) => {
      rect(c, 0, 0, w, h, paper)
      for (let i = 0; i < w; i += 14) line(c, i, 0, i, h, '#655f5333', 0.8)
      for (let i = 0; i < h; i += 14) line(c, 0, i, w, i, '#655f5333', 0.8)
      text(c, s < 0 ? 'B–07     SIGNAL LOG' : 'ACOUSTICS    /    17', 27, 34, 22, ink)
      for (let y of [111, 241, 370]) {
        for (let k = 0; k < 300; k++) {
          const f = (i) =>
            Math.sin(i * 0.29) * Math.pow(Math.sin(i * 0.013), 4) * 38 + Math.sin(i * 0.075) * 7 + rnd(-4, 4)
          line(c, 38 + k, y + f(k), 39 + k, y + f(k + 1), ink, 1.2)
        }
        for (let i = 0; i < 5; i++) line(c, 38 + i * 57, y + 47, 38 + i * 57 + rnd(17, 49), y + 47, ink, 2)
      }
      scuff(c, w, h)
      grit(c, w, h, 14)
    })
    print(a, t, s * 0.137, 0.031, 0, 0.26, 0.34, 0, -half)
  }
  return g
}
