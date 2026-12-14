import * as T from 'three/webgpu'
import {
  V,
  M,
  group,
  canvas,
  text,
  rect,
  line,
  grit,
  pi,
  tau,
  box,
  sphere,
  cyl,
  ring,
  tube,
  print,
  mesh,
  rnd,
  ink,
  haze,
  shadow,
} from './art.js'
import { reel } from './objects.js'

export function point(p, x, y, z, color, i, d, decay = 2) {
  const l = new T.PointLight(color, i, d, decay)
  l.position.set(x, y, z)
  p.add(l)
  return l
}
export function rod(p, m, a, b, r, r2 = r, n = 10) {
  const start = V(...a),
    end = V(...b),
    mid = start.clone().lerp(end, 0.5)
  const o = cyl(p, m, mid.x, mid.y, mid.z, r, start.distanceTo(end), 'y', r2, n)
  o.quaternion.setFromUnitVectors(V(0, 1, 0), end.sub(start).normalize())
  return o
}
export function dial(p, x, y, z, r = 0.028, mat = M.black, detail = false) {
  const o = group(p, x, y, z)
  cyl(o, M.iron, 0, 0, 0, r * 1.21, r * 0.18, 'z')
  cyl(o, mat, 0, 0, r * 0.61, r, r * 1.24, 'z', r, detail ? 44 : 12)
  cyl(o, detail ? M.iron : mat, 0, 0, r * 1.24, r * 0.81, r * 0.048, 'z')
  box(o, M.ivory, 0, r * 0.65, r * 1.28, r * 0.09, r * 0.51, r * 0.02)
  if (detail) {
    for (let i = 0; i < 32; i++) {
      const a = (i * tau) / 32
      cyl(o, mat, Math.sin(a) * r, Math.cos(a) * r, r * 0.62, 0.048 * r, r * 1.12, 'z', 0.05 * r, 6)
    }
    ring(o, M.silver, 0, 0, r * 1.27, r * 0.78, 0.018 * r)
    cyl(o, M.black, 0, 0, r * 1.29, r * 0.3, 0.05 * r, 'z')
  }
  return o
}
export function screw(p, x, y, z, r = 0.014, m = M.silver) {
  cyl(p, m, x, y, z, r, 0.006, 'z', r, 7)
  box(p, M.black, x, y, z + 0.0034, r * 1.28, r * 0.19, 0.001).rotation.z = rnd(-1, 1)
}
export function handle(p, x, y, z, width = 0.21, r = 0.013, m = M.silver) {
  for (const i of [-1, 1]) {
    box(p, M.iron, x + i * width * 0.48, y, z, 0.046, 0.06, 0.011, 0.003)
    cyl(p, m, x + i * width * 0.48, y, z + 0.023, r, 0.05, 'z')
  }
  box(p, m, x, y, z + 0.05, width + 0.025, r * 2.25, r * 1.7, 0.006)
}
export function meter(p, x, y, z, w, h, moving = false) {
  const t = canvas(288, 164, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, '#bd8840')
    g.addColorStop(0.63, '#f9ce80')
    g.addColorStop(1, '#bd8840')
    rect(c, 0, 0, w, h, g)
    c.translate(144, 193)
    for (let i = 0; i <= 26; i++) {
      const a = (i - 13) * 0.056
      line(
        c,
        Math.sin(a) * 130,
        -Math.cos(a) * 130,
        Math.sin(a) * (i % 4 ? 144 : 154),
        -Math.cos(a) * (i % 4 ? 144 : 154),
        i > 19 ? '#ab341d' : ink,
        i % 4 ? 2 : 4,
      )
    }
    if (!moving) line(c, 0, -9, rnd(-83, 68), -155, '#4c1d15', 4)
    text(c, 'VU', 0, -88, 26, ink, 'center')
    grit(c, w, h, 8)
  })
  box(p, M.black, x, y, z, w + 0.022, h + 0.022, 0.025, 0.008)
  print(p, t, x, y, z + 0.014, w, h, 0, 0, -1)
  if (moving) {
    const needle = group(p, x, y - h * 0.466, z + 0.017)
    needle.userData.live = true
    box(needle, M.black, 0, h * 0.349, 0, 0.003, h * 0.735, 0.001)
    cyl(needle, M.brass, 0, 0, 0, 0.008, 0.003, 'z')
    return needle
  }
}
export function deck(p, x, y, z, s = 1, tilt = 0, turning) {
  const o = group(p, x, y, z)
  o.scale.setScalar(s)
  o.rotation.x = tilt
  box(o, M.iron, 0, 0, 0, 0.81, 0.89, 0.34, 0.034)
  box(o, M.black, 0, 0, 0.17, 0.784, 0.859, 0.016)
  box(o, M.dark, 0, 0, 0.185, 0.747, 0.832, 0.019)
  for (let i of [-1, 1]) {
    const r = reel(o, i * 0.18, 0.209, 0.245, 0.166)
    if (turning) {
      r.userData.live = true
      turning.push(r)
    }
    meter(o, i * 0.091, -0.217, 0.212, 0.152, 0.084)
    dial(o, i * 0.289, -0.225, 0.206, 0.052)
    cyl(o, M.silver, i * 0.19, 0.001, 0.211, 0.038, 0.048, 'z')
    for (let j of [-1, 1]) screw(o, i * 0.344, j * 0.39, 0.2)
  }
  box(o, M.black, 0, -0.042, 0.229, 0.27, 0.112, 0.074, 0.012)
  box(o, M.iron, 0, -0.032, 0.271, 0.24, 0.05, 0.018)
  for (let i = 0; i < 7; i++)
    box(
      o,
      i === 0 ? M.red : i === 6 ? M.black : M.ivory,
      (i - 3) * 0.06,
      -0.337,
      0.242,
      0.048,
      0.058,
      0.08,
      0.006,
    )
  cyl(o, M.stop, 0.282, -0.344, 0.212, 0.012, 0.014, 'z')
  return o
}
export function scope(p, x, y, z, mode = 0, live = false) {
  const g = group(p, x, y, z)
  box(g, M.iron, 0, 0.23, 0, 0.63, 0.456, 0.46, 0.036)
  box(g, M.ivory, 0, 0.23, 0.232, 0.609, 0.442, 0.018, 0.009)
  box(g, M.black, -0.057, 0.265, 0.245, 0.407, 0.302, 0.028, 0.014)
  const t = canvas(396, 280, (c, w, h) => {
    const grad = c.createRadialGradient(w / 2, h / 2, 18, w / 2, h / 2, 240)
    grad.addColorStop(0, '#20443a')
    grad.addColorStop(1, '#081b15')
    rect(c, 0, 0, w, h, grad)
    for (let i = 0; i < w; i += 36) line(c, i, 0, i, h, '#86bd8438')
    for (let i = 0; i < h; i += 35) line(c, 0, i, w, i, '#86bd8438')
    c.shadowColor = '#5aff8b'
    c.shadowBlur = 8
    c.lineWidth = 2.5
    c.strokeStyle = '#8deea6'
    c.beginPath()
    for (let i = 0; i < 1100; i++) {
      const a = (i / 1100) * tau
      const xx = mode === 2 ? 198 + 153 * Math.sin(a * 3 + 0.6) : (i / 1100) * w
      const yy =
        mode === 2
          ? 140 + 102 * Math.cos(a * 2)
          : mode === 1
            ? 231 - (28 + Math.exp(-Math.pow((i - 560) / 68, 2)) * 185) * rnd(0.15, 1)
            : 140 + 72 * Math.sin(a * 3.5 + 0.85)
      c.lineTo(xx, yy)
    }
    c.stroke()
    for (let i = 0; i < h; i += 3) line(c, 0, i, w, i, '#03070340')
    grit(c, w, h, 9)
  })
  print(g, t, -0.057, 0.265, 0.261, 0.38, 0.277, 0, 0, -1)
  for (let i = 0; i < 3; i++) dial(g, 0.216, 0.155 + 0.104 * i, 0.242, 0.035, i === 1 ? M.black : M.iron)
  for (let i = 0; i < 7; i++) dial(g, -0.19 + i * 0.07, 0.062, 0.242, 0.018, i % 2 ? M.iron : M.black)
  cyl(g, M.stop, -0.261, 0.06, 0.248, 0.012, 0.017, 'z')
  for (let j of [-1, 1]) for (let k of [-1, 1]) screw(g, j * 0.276, 0.23 + 0.193 * k, 0.244, 0.007)
  for (let k = 0; k < 7; k++) box(g, M.black, 0.316, 0.223 + 0.022 * k, 0, 0.004, 0.009, 0.28)
  if (live) return phosphor(t)
}
export function lamp(p, x, y, z, scale = 1) {
  const g = group(p, x, y, z)
  g.scale.setScalar(scale)
  cyl(g, M.ochre, 0, 0.024, 0, 0.138, 0.048, 'y', 0.147, 32)
  ring(g, M.black, 0, 0.014, 0, 0.139, 0.007, 'y')
  cyl(g, M.iron, 0, 0.069, 0, 0.049, 0.056)
  for (let s of [-1, 1]) {
    rod(g, M.ochre, [0, 0.095, s * 0.018], [-0.17, 0.439, s * 0.018], 0.011)
    rod(g, M.ochre, [-0.17, 0.439, s * 0.018], [0.197, 0.685, s * 0.018], 0.012)
    rod(g, M.iron, [-0.149, 0.406, s * 0.018], [0.21, 0.646, s * 0.018], 0.006)
    rod(g, M.iron, [0.032, 0.096, s * 0.018], [-0.121, 0.412, s * 0.018], 0.008)
    cyl(g, M.iron, -0.17, 0.439, s * 0.022, 0.029, 0.015, 'z')
    screw(g, -0.17, 0.439, 0.033, 0.012)
  }
  tube(
    g,
    M.black,
    [
      [0, 0.08, 0],
      [-0.19, 0.43, 0.015],
      [0.12, 0.655, 0.02],
      [0.227, 0.729, 0.01],
      [0.25, 0.661, 0],
    ],
    0.006,
  )
  const hood = group(g, 0.267, 0.625, 0)
  hood.rotation.z = 0.36
  cyl(hood, M.ochre, 0, 0.023, 0, 0.056, 0.126)
  for (let i = 0; i < 12; i++)
    box(
      hood,
      M.black,
      0.056 * Math.sin((i * pi) / 6),
      0.033,
      0.056 * Math.cos((i * pi) / 6),
      0.009,
      0.063,
      0.009,
    )
  const pts = [
    [0.045, 0],
    [0.081, -0.016],
    [0.117, -0.038],
    [0.139, -0.072],
    [0.152, -0.108],
    [0.156, -0.134],
    [0.158, -0.137],
    [0.149, -0.14],
    [0.147, -0.115],
    [0.122, -0.069],
    [0.086, -0.042],
    [0.041, -0.029],
  ]
  mesh(
    hood,
    new T.LatheGeometry(
      pts.map((q) => new T.Vector2(...q)),
      32,
    ),
    M.ochre,
  )
  ring(hood, M.brass, 0, -0.136, 0, 0.153, 0.006, 'y')
  cyl(hood, M.hot, 0, -0.132, 0, 0.148, 0.003)
  sphere(hood, M.bulb, 0, -0.122, 0, 0.049, 0.049, 0.049)
  haze(hood, 0.005, -0.17, 0.05, 0.7, 0.62, '#ffa248', 0.3)
  return g
}
export function mug(p, x, y, z) {
  const c = group(p, x, y, z)
  cyl(c, M.ivory, 0, 0.067, 0, 0.06, 0.125, 'y', 0.055)
  cyl(c, M.black, 0, 0.13, 0, 0.054, 0.002)
  ring(c, 0x2d373a, 0, 0.13, 0, 0.058, 0.004, 'y')
  ring(c, M.ivory, 0.062, 0.071, 0, 0.034, 0.007)
  shadow(c, 0, 0.002, 0, 0.23, 0.165)
}
export function papers(p, x, y, z, n = 5) {
  for (let i = 0; i < n; i++) {
    const o = group(p, x + rnd(-0.025, 0.025), y + 0.005 * i, z + rnd(-0.026, 0.026), rnd(-0.29, 0.29))
    box(o, i % 2 ? 0xb6a880 : 0xd8c395, 0, 0.003, 0, 0.25, 0.005, 0.301)
    if (i === n - 1) {
      for (let k = 0; k < 13; k++)
        box(o, M.iron, -0.018, 0.006, 0.016 * k - 0.09, rnd(0.11, 0.198), 0.0008, 0.0016)
      box(o, M.iron, -0.025, 0.006, -0.119, 0.133, 0.0008, 0.012)
    }
  }
}
export function stool(p, x, z) {
  const o = group(p, x, 0, z, 0.3)
  cyl(o, M.wood, 0, 0.545, 0, 0.208, 0.066)
  ring(o, M.rust, 0, 0.525, 0, 0.205, 0.009, 'y')
  ring(o, M.iron, 0, 0.199, 0, 0.188, 0.013, 'y')
  for (let i of [-1, 1])
    for (let j of [-1, 1]) {
      rod(o, M.iron, [i * 0.15, 0.012, j * 0.15], [i * 0.103, 0.514, j * 0.103], 0.017, 0.022)
      cyl(o, M.black, i * 0.15, 0.027, j * 0.15, 0.025, 0.05)
    }
  shadow(o, 0, 0.007, 0, 0.99, 0.94)
  return o
}
export function bench(p, x, z, yaw, w, d, m = M.green) {
  const o = group(p, x, 0, z, yaw)
  box(o, M.iron, 0, 0.868, 0, w, 0.068, d, 0.017)
  box(o, m, 0, 0.903, 0, w - 0.025, 0.016, d - 0.017, 0.006)
  for (let s of [-1, 1]) {
    const xc = s * (w * 0.5 - 0.337)
    box(o, M.black, xc, 0.437, 0, 0.581, 0.795, d - 0.11)
    box(o, m, xc, 0.442, 0, 0.56, 0.781, d - 0.092)
    for (let i = 0; i < 3; i++) {
      box(o, m, xc, 0.212 + i * 0.248, d * 0.5 - 0.04, 0.535, 0.229, 0.038, 0.009)
      handle(o, xc, 0.25 + i * 0.248, d * 0.5 - 0.02, 0.144, 0.009)
      box(o, M.brass, xc, 0.164 + i * 0.248, d * 0.5 - 0.018, 0.102, 0.041, 0.008)
      box(o, M.ivory, xc, 0.164 + i * 0.248, d * 0.5 - 0.012, 0.088, 0.028, 0.007)
    }
    box(o, M.black, xc, 0.04, 0, 0.53, 0.08, d - 0.17)
  }
  box(o, M.dark, 0, 0.57, -d / 2 + 0.08, w - 0.24, 0.52, 0.047)
  shadow(o, 0, 0.006, 0, w * 1.63, d * 2.24, 0.96)
  return o
}
export function cagedLamp(p, x, y, z, lit = M.hot, s = 1) {
  const g = group(p, x, y, z)
  g.scale.setScalar(s)
  box(g, M.black, 0, 0, 0, 0.438, 0.225, 0.098, 0.038)
  box(g, lit, 0, 0, 0.065, 0.371, 0.153, 0.109, 0.05)
  for (let i = -2; i <= 2; i++) box(g, M.iron, i * 0.072, 0, 0.129, 0.012, 0.188, 0.013)
  for (let i of [-1, 1]) box(g, M.iron, 0, i * 0.04, 0.131, 0.416, 0.011, 0.013)
  haze(g, 0, 0, 0.14, 1.7, 0.9, lit === M.stop ? '#ff4120' : '#ff8b31', 0.35)
  return g
}
export function fan(p, x, y, z, r = 0.34) {
  const g = group(p, x, y, z)
  cyl(g, M.iron, 0, 0, 0, r * 0.31, 0.26, 'z')
  for (let j = 1; j <= 6; j++) ring(g, M.iron, 0, 0, 0.21, (r * j) / 6, 0.005)
  for (let i = 0; i < 12; i++)
    rod(g, M.iron, [0, 0, 0.23], [r * Math.sin((i * pi) / 6), r * Math.cos((i * pi) / 6), 0.207], 0.004)
  for (let i = 0; i < 3; i++) {
    const a = (i * tau) / 3
    sphere(
      g,
      M.wood,
      0.48 * r * Math.sin(a),
      0.48 * r * Math.cos(a),
      0.158,
      0.16 * r,
      0.46 * r,
      0.016,
    ).rotation.z = -a + 0.29
  }
  cyl(g, M.ivory, 0, 0, 0.218, r * 0.2, 0.034, 'z')
  return g
}

// Display a small scope trace from the live mix. The phosphor has a short
// persistence, so a single impact registers between camera frames.
function phosphor(map) {
  const c = map.image.getContext('2d'),
    w = map.image.width,
    h = map.image.height
  const still = document.createElement('canvas')
  still.width = w
  still.height = h
  still.getContext('2d').drawImage(map.image, 0, 0)
  let awake = false
  return (samples) => {
    if (!samples) {
      if (awake) {
        c.drawImage(still, 0, 0)
        map.needsUpdate = true
        awake = false
      }
      return
    }
    awake = true
    c.save()
    c.shadowBlur = 0
    rect(c, 0, 0, w, h, '#071a15be')
    for (let i = 0; i < w; i += 36) line(c, i, 0, i, h, '#86bd8438')
    for (let i = 0; i < h; i += 35) line(c, 0, i, w, i, '#86bd8438')
    c.shadowColor = '#5aff8b'
    c.shadowBlur = 7
    c.lineWidth = 2.1
    c.strokeStyle = '#98ffb2'
    c.beginPath()
    for (let x = 0; x < w; x++) {
      const v = samples[Math.floor((x * samples.length) / w)]
      c.lineTo(x, h * 0.5 + Math.tanh(v * 25) * h * 0.436)
    }
    c.stroke()
    c.restore()
    map.needsUpdate = true
  }
}

// UVs follow the rim instead of projecting an entire sheet across its
// flattened face. The fillets cast an overlapping shadow on the axle.
export function handwheel(wheel, radius) {
  const rim = new T.TorusGeometry(radius, 0.0258, 14, 72)
  const uv = rim.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 0.447 + 0.211)
  mesh(wheel, rim, M.enamel)
  for (let i = 0; i < 3; i++) {
    const spoke = group(wheel)
    spoke.rotation.z = (i * tau) / 3
    const blade = box(spoke, M.enamel, 0, 0.144, 0.0005, 0.058, 0.241, 0.031, 0.009)
    const pos = blade.geometry.attributes.position,
      map = blade.geometry.attributes.uv
    for (let j = 0; j < pos.count; j++) {
      const v = (pos.getY(j) + 0.12) / 0.24
      const scale = 1 + 0.648 * Math.exp(-v * 5.4) + 0.534 * Math.exp((v - 1) * 10)
      pos.setX(j, pos.getX(j) * scale)
      map.setXY(j, map.getX(j) * 0.287 + 0.314 * i, map.getY(j) * 0.85 + 0.05)
    }
    blade.geometry.computeVertexNormals()
    box(spoke, M.enamel, 0, 0.138, 0.014, 0.022, 0.214, 0.009, 0.004)
    sphere(spoke, M.enamel, 0, 0.236, 0, 0.04, 0.031, 0.017)
    // Three worn ridges lift the fingers just off the shaft.
    ring(spoke, M.iron, 0, 0.213, 0.017, 0.0076, 0.00158)
    cyl(spoke, M.rust, 0, 0.213, 0.017, 0.006, 0.004, 'z', 0.006, 6)
  }
  cyl(wheel, M.enamel, 0, 0, 0.008, 0.073, 0.06, 'z', 0.062, 32)
  ring(wheel, M.enamel, 0, 0, 0.033, 0.058, 0.008, 'z', 40)
  cyl(wheel, M.iron, 0, 0, 0.043, 0.052, 0.009, 'z', 0.051, 32)
  cyl(wheel, M.brass, 0, 0, 0.054, 0.044, 0.027, 'z', 0.046, 8)
  cyl(wheel, M.iron, 0, 0, 0.068, 0.03, 0.007, 'z', 0.03, 28)
  cyl(wheel, M.brass, 0, 0, 0.071, 0.025, 0.005, 'z', 0.024, 22)
  box(wheel, M.black, 0, -0.003, 0.074, 0.009, 0.032, 0.002)
  cyl(wheel, M.black, 0, 0.008, 0.074, 0.0097, 0.002, 'z')
}
