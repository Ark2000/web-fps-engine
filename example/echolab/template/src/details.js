import * as T from 'three/webgpu'
import { ParametricGeometry } from 'three/addons/geometries/ParametricGeometry.js'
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
  tau,
  box,
  cyl,
  ring,
  tube,
  plane,
  print,
  mesh,
  rnd,
  ink,
  paper,
  shadow,
  random,
} from './art.js'

// Surface details are generated in local coordinates. Oxidation accumulates
// along the rim, under fasteners and on the low edge of each panel.
const patina = new Map()
export function weather(p, x, y, z, w, h, opacity = 0.7, variant = 'large') {
  if (!patina.has(variant)) {
    const t = canvas(1024, variant === 'strip' ? 128 : 768, (c, W, H) => {
      const g = c.createLinearGradient(0, 0, 0, H)
      g.addColorStop(0, '#1b130fa3')
      g.addColorStop(0.079, '#43230e26')
      g.addColorStop(0.39, '#14120b00')
      g.addColorStop(0.83, '#5435200b')
      g.addColorStop(1, '#1b1619bd')
      rect(c, 0, 0, W, H, g)
      for (let i = 0; i < 64; i++) {
        const x = rnd(0, W),
          y = random() < 0.3 ? rnd(0, H) : 0
        const length = H * rnd(0.04, 0.54)
        const gr = c.createLinearGradient(x, y, x, y + length)
        gr.addColorStop(0, '#21160d70')
        gr.addColorStop(0.28, '#5927094d')
        gr.addColorStop(1, '#76401b00')
        rect(c, x, y, rnd(1, 11), length, gr)
        line(c, x + 1, y, x + rnd(-1, 1), y + length * 0.73, '#a468373a', rnd(1, 3))
      }
      for (let i = 0; i < 760; i++) {
        const d = random(),
          size = rnd(2, 15)
        const edge = () => Math.pow(random(), 3.4) * 0.085
        const x = W * (d < 0.55 ? random() : d > 0.77 ? edge() : 1 - edge())
        const y = H * (d < 0.27 ? edge() : d < 0.55 ? 1 - edge() : random())
        const tone = random.pick(['#321c10ce', '#864727b8', '#462f20f0', '#381d10f5', '#ab642ebf'])
        for (let j = 0; j < 23; j++) {
          const xx = rnd(-1, 1),
            yy = rnd(-1, 1),
            q = size * (1 - xx * xx - yy * yy)
          if (q <= 0) continue
          const a = x + size * xx,
            b = y + size * yy
          rect(c, a, b, rnd(0.3, q * 0.63), rnd(0.48, q * 0.42), j % 5 ? tone : '#e6ac6282')
        }
      }
      for (let i = 0; i < 2250; i++) {
        const x = random() * W,
          y = random() * H
        const a = i % 2 ? 1 : -1
        line(c, x, y, x + rnd(-2, 2), y + rnd(1, 12) * a, i % 4 ? '#150b0560' : '#f6e4b847', rnd(0.2, 1.9))
      }
      scuff(c, W, H, 4200)
    })
    const m = new T.MeshStandardMaterial({
      map: t,
      roughness: 0.83,
      metalness: 0.15,
      transparent: true,
      depthWrite: false,
      opacity,
    })
    patina.set(variant, m)
  }
  return plane(p, patina.get(variant), x, y, z, w, h)
}

let fabric
export function towel(p, x, y, z, width = 0.335, fall = 0.39, depth = 0.235) {
  if (!fabric) {
    const t = canvas(384, 576, (c, w, h) => {
      rect(c, 0, 0, w, h, '#bdad82')
      for (const y of [16, 474, 486, 513, 541]) rect(c, 0, y, w, y === 486 ? 17 : 5, '#844531')
      for (let j = 0; j < w; j += 4) line(c, j, 0, j, h, '#37271670', 1)
      for (let j = 0; j < h; j += 4) line(c, 0, j, w, j, '#efe2d850', 1)
      scuff(c, w, h, 390)
      grit(c, w, h, 31)
    })
    fabric = new T.MeshStandardMaterial({
      color: 0xc9c3b4,
      map: t,
      bumpMap: t,
      bumpScale: 0.008,
      roughness: 1,
      side: T.DoubleSide,
    })
  }
  const geom = new ParametricGeometry(
    (u, v, out) => {
      const d = v * (depth + fall) - depth
      const k = Math.max(0, d) / fall
      const folds =
        Math.sin(19 * u + 0.86 * v) + 0.45 * Math.cos(38 * u - 0.63 * v) + 0.2 * Math.cos(71 * u + 0.8 * v)
      const xx = (u - 0.5) * width * (1 + k * 0.092) + Math.sin(v * 4) * 0.016
      const yy = 0.009 + Math.min(0, -d) + 0.008 * Math.sin(7 * u) * k
      const zz = Math.min(d, 0) + 0.019 + 0.031 * Math.sin(2.25 * k)
      out.set(xx, yy + Math.max(0, 1 - k * 20) * 0.006 * folds, zz + (0.012 + 0.007 * k) * folds)
    },
    41,
    30,
  )
  const a = geom.attributes.uv
  for (let i = 0; i < a.count; i++) a.setY(i, 1 - a.getY(i))
  return mesh(p, geom, fabric, x, y, z)
}

export function headphones(parent, x, y, z, yaw = 0, scale = 1) {
  const p = group(parent, x, y, z, yaw)
  p.scale.setScalar(scale)
  const leather = material(0x4f382a, 0.55, 0.03, 'tin')
  for (const s of [-1, 1]) {
    const cup = group(p, 0.117 * s, 0.064, 0.029, s * 0.217)
    cyl(cup, M.black, 0, 0, 0, 0.071, 0.051, 'x', 0.071, 24)
    cyl(cup, M.iron, s * 0.026, 0, 0, 0.065, 0.019, 'x', 0.066, 24)
    cyl(cup, M.black, s * 0.038, 0, 0, 0.06, 0.015, 'x', 0.044, 24)
    cyl(cup, M.brass, s * 0.047, 0, 0, 0.027, 0.004, 'x')
    ring(cup, leather, -s * 0.031, 0, 0, 0.052, 0.017, 'x')
    ring(cup, M.silver, s * 0.026, 0, 0, 0.063, 0.003, 'x')
    tube(
      cup,
      M.iron,
      [
        [0, -0.059, 0.008],
        [s * 0.04, -0.069, -0.024],
        [s * 0.066, 0, -0.059],
        [s * 0.041, 0.069, -0.024],
        [0, 0.059, 0.008],
      ],
      0.0048,
      18,
    )
    box(cup, M.black, s * 0.049, 0, -0.053, 0.039, 0.044, 0.039, 0.009)
  }
  const band = [
    [0.157, 0.068, -0.011],
    [0.144, 0.055, -0.131],
    [0.083, 0.042, -0.207],
    [0, 0.039, -0.228],
    [-0.086, 0.041, -0.209],
    [-0.144, 0.055, -0.138],
    [-0.157, 0.068, -0.011],
  ]
  tube(p, leather, band, 0.024, 28)
  for (const s of [-1, 1])
    tube(
      p,
      M.iron,
      band.map(([x, y, z]) => [x * 1.13, y + s * 0.019, z * 1.086]),
      0.0032,
    )
  const points = []
  for (let i = 0; i <= 99; i++) {
    const f = i / 99,
      a = tau * f
    points.push([
      -0.163 - 0.207 * f + 0.016 * Math.sin(a * 14),
      0.027 + 0.013 * Math.cos(a * 14),
      0.042 + 0.13 * Math.sin(a * 0.52) + 0.02 * Math.cos(a * 14),
    ])
  }
  tube(p, M.black, points, 0.0047, 126)
  tube(
    p,
    M.black,
    [
      [0.167, 0.061, 0.02],
      [0.223, 0.028, 0.124],
      [0.131, 0.017, 0.164],
      [-0.141, 0.017, 0.155],
      [-0.174, 0.024, 0.054],
    ],
    0.0044,
  )
  shadow(p, 0, 0.003, -0.026, 0.533, 0.43, 0.78)
}

export function clips(p, x, y, z, amount = 3) {
  for (let i = 0; i < amount; i++) {
    const item = group(p, x + i * 0.041, y, z + rnd(-0.029, 0.042), rnd(-0.51, 0.51))
    cyl(item, i % 2 ? M.ochre : M.red, 0, 0.008, 0, 0.006, 0.213, 'z', 0.006, 7)
    cyl(item, M.wood, 0, 0.008, 0.113, 0.0007, 0.018, 'z', 0.006, 7)
    cyl(item, M.silver, 0, 0.008, -0.098, 0.0066, 0.02, 'z', 0.0066, 7)
    cyl(item, M.black, 0, 0.008, -0.112, 0.006, 0.01, 'z', 0.006, 7)
  }
}

export function eggTimer(parent, x, y, z) {
  const p = group(parent, x, y, z, -0.15)
  const numbers = canvas(384, 384, (c, w, h) => {
    rect(c, 0, 0, w, h, paper)
    c.translate(192, 192)
    for (let i = 0; i < 60; i++) {
      c.rotate(tau / 60)
      const major = i % 5 === 4
      line(c, 0, -172, 0, major ? -147 : -160, ink, major ? 5 : 2)
    }
    for (let i = 0; i < 12; i++)
      text(
        c,
        String(i * 5),
        Math.sin((tau * i) / 12) * 121,
        -Math.cos((tau * i) / 12) * 121,
        31,
        ink,
        'center',
      )
    grit(c, w, h, 18)
  })
  box(p, M.ivory, 0, 0.109, 0, 0.226, 0.218, 0.103, 0.024)
  print(p, numbers, 0, 0.11, 0.054, 0.193, 0.19)
  ring(p, M.iron, 0, 0.11, 0.052, 0.096, 0.005)
  cyl(p, M.black, 0, 0.11, 0.071, 0.039, 0.037, 'z')
  const arm = group(p, 0, 0.11, 0.098)
  box(arm, M.red, 0, 0.037, 0, 0.004, 0.075, 0.005)
  return arm
}

export function deskEdge(p, w, d) {
  for (const s of [-1, 1]) {
    box(p, M.rust, 0, 0.878, s * (d * 0.5 + 0.004), w - 0.016, 0.051, 0.016, 0.006)
    box(p, M.silver, 0, 0.905, s * (d * 0.5 + 0.005), w - 0.037, 0.004, 0.014)
    box(p, M.iron, s * (w * 0.5 - 0.006), 0.868, 0, 0.017, 0.055, d - 0.022)
  }
  weather(p, 0, 0.879, d * 0.5 + 0.014, w - 0.041, 0.048, 0.82, 'strip')
  for (let j = -4; j <= 4; j++)
    cyl(p, M.iron, w * 0.114 * j, 0.879, d * 0.5 + 0.018, 0.007, 0.004, 'z', 0.007, 6)
}
