import { HZ, PLAYER, SIGNAL } from './profile.js'
import { HandLight } from './hand-light.js'
import { archiveFrame, blockPartitions } from './room-light.js'
import { BreakerLamps, laboratoryProbe, indirectLight, tubes } from './lighting.js'
import { SLIDE, DRAWER, doorCenter, doorFace, drawerFront } from './door.js'
import * as T from 'three/webgpu'
import { SpatialWorld, MASK_SOLID, MASK_SIGHT, LightStyle, clamp, damp } from 'web-fps-engine'
import {
  V,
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
  plane,
  tile,
  print,
  mesh,
  still,
  batch,
  rnd,
  ink,
  paper,
  haze,
  shadow,
  sign,
  random,
} from './art.js'
import {
  rod,
  handwheel,
  point,
  dial,
  screw,
  handle,
  meter,
  deck,
  scope,
  lamp,
  mug,
  papers,
  stool,
  bench,
  cagedLamp,
  fan,
} from './fixtures.js'
import { makeItem, notebook } from './objects.js'
import { wetFloor } from './surfaces.js'
import { Dust } from './particles.js'
import { station } from './guide.js'
import { weather, towel, headphones, deskEdge, clips, eggTimer } from './details.js'
import {
  equipmentPlate,
  repairBench,
  partsDrawer,
  fuseTag,
  mainsLine,
  transportKey,
  photoLever,
  archiveScreen,
  followShift,
} from './night-shift.js'
const W = 6.5,
  N = -5.3,
  S = archiveFrame.z,
  H = 3.85

const metalBlue = material(0x487486, 0.61, 0.27, 'tin')
function stencil(p, num, x, y, z, w, h, color = '#e9dac0', alpha = 0.96) {
  const t = canvas(768, 512, (c, W, H) => {
    c.save()
    c.translate(W * 0.5, H * 0.5)
    c.scale(1.08, 1.04)
    text(c, num, 0, 13, 516, color, 'center', 950, 'Impact,Arial Black,Arial')
    c.restore()
    c.globalCompositeOperation = 'destination-out'
    for (let x of [248, 521]) rect(c, x, 0, 11, H, '#000')
    for (let i = 0; i < 4800; i++) rect(c, rnd(0, W), rnd(0, H), rnd(1, 5), rnd(1, 6), '#000b')
    for (let i = 0; i < 48; i++) line(c, rnd(0, W), rnd(0, H), rnd(0, W), rnd(0, H), '#0006', 0.8)
  })
  const o = print(p, t, x, y, z, w, h, 0, 0, 0.065, true)
  o.material.opacity = alpha
  o.material.depthWrite = false
  return o
}
function wall(p, w, h = H, y = 0, base = 0) {
  if (h > 1.35 && y < 1) {
    tile(p, M.wall, 0, y + 0.69, base, w, 1.38, 0, 0, 1.84)
    box(p, M.iron, 0, y + 1.385, base + 0.012, w, 0.025, 0.027)
    tile(p, M.paint, 0, y + 1.38 + (h - 1.38) * 0.5, base, w, h - 1.38, 0, 0, 3.42)
  } else tile(p, M.paint, 0, y + h / 2, base, w, h, 0, 0, 3.42)
  if (y === 0) {
    box(p, M.dark, 0, 0.069, 0.028, w, 0.14, 0.055)
    box(p, M.iron, 0, 0.137, 0.052, w, 0.014, 0.024)
    const floorShadow = canvas(16, 128, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h)
      g.addColorStop(0, '#000c')
      g.addColorStop(0.33, '#0004')
      g.addColorStop(1, '#0000')
      rect(c, 0, 0, w, h, g)
    })
    const edge = print(p, floorShadow, 0, 0.005, 0.24, w, 0.48, 0, -half, -1, true)
    edge.material.depthWrite = false
  }
}
function wireGlass(p, x, y, z, w, h) {
  const t = canvas(1024, 512, (c, W, H) => {
    for (let i = -H; i < W + H; i += 16) {
      line(c, i, 0, i + H, H, '#121b1799', 1.15)
      line(c, i, 0, i - H, H, '#171b1699', 1.15)
    }
    for (let i = 0; i < 400; i++) {
      const x = rnd(0, W)
      line(c, x, 0, x + rnd(-2, 2), rnd(15, 307), '#a7eeec1d', rnd(0.7, 3))
    }
    for (let i = 0; i < 2900; i++) rect(c, rnd(0, W), rnd(0, H), rnd(0.5, 2.6), rnd(0.6, 3.3), '#d2e7df4a')
    const g = c.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, '#8aa6a6a0')
    g.addColorStop(0.55, '#68bdd128')
    g.addColorStop(1, '#c4e3ea65')
    rect(c, 0, 0, W, H, g)
  })
  const glass = print(p, t, x, y, z, w, h, 0, 0, -1, true)
  glass.material.depthWrite = false
  for (let i of [-1, 1]) box(p, M.iron, x, y + (i * h) / 2, z + 0.01, w + 0.06, 0.065, 0.116)
  for (let i = -2; i <= 2; i++) box(p, M.iron, x + (i * w) / 4, y, z + 0.012, 0.036, h, 0.091)
  return glass.material
}
function hangingTube(p, x, z, y = 3.18, w = 1.86, rot = 0, soft = true) {
  const o = group(p, x, y, z, rot)
  box(o, M.dark, 0, 0, 0, w, 0.099, 0.318)
  box(o, M.iron, 0, -0.05, 0, w - 0.012, 0.022, 0.284)
  for (let i of [-1, 1]) {
    cyl(o, M.black, i * w * 0.41, (H - y) / 2, 0, 0.009, H - y)
    cyl(o, M.cold, 0, -0.082, i * 0.071, 0.024, w - 0.093, 'x')
    box(o, M.ivory, i * w * 0.482, -0.053, 0, 0.041, 0.105, 0.295)
    if (soft) haze(o, i * 0.26, -0.11, 0, 1.52, 0.36, '#88edff', 0.17)
  }
  return o
}
function acoustics(p, w, h, step = 0.5) {
  // Alternating arrays of actual triangular wedges catch the grazing torch beam.
  const blackFoam = material(0x303b3b, 0.97, 0.02, 'tin')
  box(p, M.black, 0, h * 0.5, 0, w, h, 0.08)
  const geo = new T.CylinderGeometry(0.079, 0.079, step - 0.009, 3, 1, false, 0, tau)
  for (let i = 0; i < Math.floor(w / step); i++)
    for (let j = 0; j < Math.floor(h / step); j++) {
      const unit = group(p, -w / 2 + step * (i + 0.5), step * (j + 0.5), 0)
      if ((i + j) % 2) unit.rotation.z = half
      for (let q = 0; q < 4; q++) mesh(unit, geo, blackFoam, (q - 1.5) * step * 0.25, 0, 0.082)
    }
}
function pipeRun(p, x, y, z, length, axis = 'x', r = 0.043, m = M.iron) {
  cyl(p, m, x, y, z, r, length, axis, r, 12)
  for (let t = -length / 2 + 0.1; t < length / 2; t += 1.52) {
    const a = [x, y, z]
    a['xyz'.indexOf(axis)] += t
    cyl(p, M.dark, ...a, r * 1.31, 0.052, axis, r * 1.31, 10)
  }
}
function ghostBeam(p, x, y, z, w, h, color, opacity, tilt = 0) {
  const t = canvas(256, 256, (c, W, H) => {
    for (let j = 0; j < H; j++) {
      const q = j / H
      const power = (1 - q) ** 1.65
      const width = (0.42 + q * 0.57) * W * 0.5
      const g = c.createLinearGradient(W / 2 - width, 0, W / 2 + width, 0)
      for (const [a, b] of [
        [0, 0],
        [0.2, 0.7],
        [0.5, 1],
        [0.8, 0.65],
        [1, 0],
      ])
        g.addColorStop(a, 'rgba(255,255,255,' + power * b + ')')
      rect(c, 0, j, W, 1, g)
    }
  })
  const m = new T.MeshBasicMaterial({
    color,
    map: t,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    opacity,
    side: T.DoubleSide,
  })
  const o = plane(p, m, x, y - h / 2, z, w, h)
  o.rotation.z = tilt
  return o
}
function fieldCard(p, id, x, y, z, w = 0.34, rotation = 0) {
  const st = station(id)
  const t = canvas(560, 334, (c, W, H) => {
    rect(c, 0, 0, W, H, '#d2c9a7')
    rect(c, 0, 0, W, 72, '#2d4540')
    text(c, '实验 ' + st.num + '    ' + st.title, 23, 36, 35, '#e9deb8')
    let s = st.text
    c.font = '27px Microsoft YaHei'
    let row = '',
      n = 0
    for (const k of s) {
      if (c.measureText(row + k).width > 505) {
        text(c, row, 23, 109 + n * 39, 27, ink, 'left', 500)
        n++
        row = ''
      }
      row += k
    }
    text(c, row, 23, 109 + n * 39, 27, ink, 'left', 500)
    rect(c, 22, 272, 515, 2, '#7e7054')
    text(c, 'B 07     /     G  查阅操作手册', 25, 301, 21, '#743425')
    scuff(c, W, H, 180)
    grit(c, W, H, 13)
  })
  const g = group(p, x, y, z)
  g.rotation.z = rotation
  equipmentPlate(g, st, t, w)
  return g
}
export class Lab {
  constructor(scene, camera, quality) {
    this.scene = scene
    this.camera = camera
    this.world = new SpatialWorld({ cell: 1.8 })
    this.targets = []
    this.static = group(scene)
    this.moving = group(scene)
    this.live = {}
    this.evidence = {}
    this.reels = []
    this.signs = []
    this.bulbs = []
    this.breakerLamps = new BreakerLamps()
    this.panels = []
    this.scene.background = new T.Color('#101919')
    this.scene.fog = new T.FogExp2(0x233738, 0.048)
    this.scene.environment = laboratoryProbe()
    this.scene.environmentIntensity = indirectLight(0, 1)
    this.shell()
    this.chamberDoor()
    this.workshop()
    this.powerBox()
    this.receiver()
    this.annex()
    this.safeRoom()
    this.lights(quality)
    const v = this.live
    // Separate moving joints before batching each rigid body. This keeps
    // the door, winding reels and drawer independent of their parent meshes.
    for (const o of [v.key, v.wheel, v.cap, v.switch, ...this.reels]) o.userData.live = true
    for (const o of [v.wheel, v.door, v.drawer, v.knob, ...this.reels]) batch(o)
    batch(v.breakerHandle)
    batch(v.tray)
    // Keep areas behind the steel door and beyond the southern threshold
    // in their own batches. A single facility-wide mesh defeats frustum culling.
    for (const zone of [this.northWing, this.archiveWing]) {
      batch(zone)
      zone.userData.live = true
    }
    batch(this.static)
    this.static.traverse((o) => {
      if (!o.userData.live && !o.isSprite) {
        o.updateMatrix()
        o.matrixAutoUpdate = false
      }
    })
    this.cards = []
    for (const parent of [this.static, this.moving])
      parent.traverse((o) => {
        if (o.userData.card) this.cards.push(o)
      })
    this.readFrom = V()
    this.readRay = V()
    this.readPoint = V()
    this.floor = wetFloor(this, quality)
    this.floor.reflection.exclude(
      v.knob,
      v.key,
      v.cap,
      ...v.wheels,
      ...v.markers.map((m) => m.o),
      ...v.piano,
      ...this.reels,
      this.motes.mesh,
      this.sparks.mesh,
    )
    for (const root of [this.static, this.moving])
      root.traverse((o) => {
        if (o.isMesh && !o.material.transparent) {
          o.receiveShadow = true
          // A paper label sitting flush on its cabinet receives a shadow
          // from the casing. It never needs a second shadow silhouette.
          o.castShadow = !o.material.isMeshBasicMaterial && !o.material.map?.isCanvasTexture
        }
      })
  }
  // Select printed signs independently of use targets. Looking at a
  // label never prevents the nearby handle or item from receiving E.
  readCard(origin, dir) {
    for (const o of this.cards) {
      const { id, width } = o.userData.card
      o.getWorldPosition(this.readPoint)
      if (origin.distanceToSquared(this.readPoint) > 7.15) continue
      const local = o.worldToLocal(this.readFrom.copy(origin))
      if (local.z < 0.013) continue
      const r = o.worldToLocal(this.readRay.copy(origin).add(dir)).sub(local)
      if (r.z > -0.28) continue
      const t = -local.z / r.z
      if (Math.abs(local.x + r.x * t) > width * 0.56 || Math.abs(local.y + r.y * t) > width * 0.346) continue
      if (this.world.lineOfSight(origin, this.readPoint, MASK_SIGHT, 0.14)) return id
    }
    return null
  }
  solid(x, z, w, d, h = 1, y = h * 0.5, mask = MASK_SOLID | MASK_SIGHT) {
    return this.world.addBox({ x, y, z, w, h, d, mask })
  }
  use(id, x, y, z, r, prompt, range = 2.28, holdTime = 0, penalty = 0) {
    const target = { id, x, y, z, r, range, prompt, holdTime, penalty }
    this.targets.push(target)
    return target
  }
  wall(x, z, w, yaw = 0, h = H, y = 0, parent = this.static) {
    const g = group(parent, x, 0, z, yaw)
    wall(g, w, h, y)
    const side = Math.abs(Math.sin(yaw)) > 0.5
    this.solid(x, z, side ? 0.145 : w, side ? w : 0.145, h, y + h * 0.5)
    return g
  }
  shell() {
    const p = this.static
    tile(p, M.ground, 0, 0, (S + N) / 2, W * 2, S - N, 0, -half, 2.24)
    tile(p, M.ceiling, 0, H, (S + N) / 2, W * 2, S - N, 0, half, 3.2)
    for (const i of [-1, 1]) {
      this.wall(i * W, (S + N) / 2, S - N, -i * half)
      this.wall(i * 3.88, S, 5.24, pi)
      if (i === 1)
        for (const x of [-0.93, 1.87]) {
          tile(p, M.ochre, x, 0.008, -0.46, 0.077, 8.83, 0, -half, 0.52)
        }
      for (let j = 0; j < 6; j++) box(p, M.iron, i * 5.21, 0.009, -3.88 + j * 1.34, 0.139, 0.014, 1.3)
      for (let j = 0; j < 5; j++) {
        const z = -4 + j * 1.84
        box(p, M.dark, i * 3.12, 3.542, z, 0.589, 0.405, 1.83)
        box(p, M.iron, i * 3.12, 3.524, z, 0.633, 0.43, 0.064)
        box(p, M.iron, i * 3.12, 3.341, z, 0.521, 0.014, 1.74)
      }
      for (let j of tubes.z) {
        this.breakerLamps.add(hangingTube(p, i * tubes.x, j, tubes.y, tubes.width))
        this.breakerLamps.add(ghostBeam(p, i * tubes.x, tubes.y - 0.077, j, 3.9, 2.78, '#c0f5ff', 0.053, i * 0.038))
      }
      for (let k = 0; k < 3; k++) pipeRun(p, i * (5.94 - 0.183 * k), 3.44, N * 0.02, 9.62, 'z', 0.066, M.iron)
      for (let j of [-3.54, -0.2, 3.5]) {
        box(p, M.iron, i * 6.37, 1.9, j, 0.194, H, 0.183)
        box(p, M.dark, i * 6.27, 1.27, j, 0.021, 2.53, 0.245)
      }
    }
    for (let i = 0; i < 5; i++) {
      const x = -0.65 + i * 0.31
      pipeRun(p, x, 3.618, -0.27, 10, 'z', i === 3 ? 0.113 : 0.071, i % 2 ? M.iron : M.dark)
      tube(
        p,
        M.black,
        [
          [x, 3.64, -4.95],
          [x + 0.42, 3.15, -3.9],
          [x - 0.44, 3.08, -2.41],
          [x - 0.63, 3.59, -1.86],
        ],
        0.018 + i * 0.0025,
      )
    }
    for (let y of [3.24, 3.42]) pipeRun(p, 0, y, N + 0.09, 12.8, 'x', 0.036)
    for (let z of [-4.19, -1.78, 1.84, 4.43]) box(p, M.iron, 0, 3.736, z, 12.9, 0.219, 0.17)
    for (let j = 0; j < 3; j++)
      tube(
        p,
        M.black,
        [
          [-5.89, 3.6, 1 + j * 0.1],
          [-3, 3.18, 0.34],
          [-0.2, 2.86 + j * 0.105, 0.137 + j * 0.08],
          [1.41, 3.56, 0.41],
        ],
        0.018 + j * 0.004,
      )
    const l = group(p, -4.884, 0, N)
    wall(l, 3.218, 1.06)
    this.solid(-4.02, N, 4.96, 0.15, H)
    wall(l, 3.218, 1.101, 2.75)
    wall(group(p, -2.403, 0, N), 1.754)
    stencil(p, '07', -2.34, 2.151, N + 0.012, 1.245, 0.965, '#88331e')
    pipeRun(p, -3.161, 1.858, N + 0.06, 3.659, 'y', 0.043)
    box(p, M.iron, -2.762, 1.586, N + 0.034, 0.292, 0.295, 0.087)
    for (let i = 0; i < 3; i++)
      cyl(p, i === 0 ? M.stop : M.black, -2.843 + 0.085 * i, 1.612, N + 0.096, 0.028, 0.024, 'z')
    box(l, M.iron, 1.578, 1.91, 0.015, 0.11, 1.73, 0.18)
    box(l, M.iron, -1.558, 1.91, 0.015, 0.15, 1.73, 0.18)
    this.live.glass = wireGlass(l, 0, 1.904, 0.006, 3.103, 1.68)
    const booth = group(l, 0, 0, -1.88)
    tile(booth, M.foam, 0, 1.81, -1.44, 3.266, 3.62)
    for (let s of [-1, 1]) tile(booth, M.foam, s * 1.606, 1.82, 0, 3.64, 3.64, -s * half)
    tile(booth, M.grate, 0, 0, 0, 3.209, 3.63, 0, -half)
    this.breakerLamps.add(hangingTube(booth, -0.08, -0.339, 2.67, 1.88))
    const horn = group(booth, 0.096, 1.74, 0.37, 0.79)
    for (let j = 0; j < 3; j++)
      rod(
        horn,
        M.black,
        [0, -0.315, 0],
        [0.456 * Math.sin((j * tau) / 3), -1.67, 0.456 * Math.cos((j * tau) / 3)],
        0.013,
      )
    cyl(horn, M.iron, 0, -0.16, 0, 0.036, 0.44)
    cyl(horn, M.dark, 0, 0, 0, 0.418, 0.275, 'z', 0.042, 36)
    cyl(horn, M.black, 0, 0, 0.144, 0.394, 0.011, 'z')
    ring(horn, M.iron, 0, 0, 0.153, 0.406, 0.012)
    cyl(horn, M.silver, 0, 0, 0.221, 0.021, 0.217, 'z')
    this.breakerLamps.add(haze(booth, 0.05, 1.5, -0.548, 3.16, 3.28, '#7fe3fa', 0.264))
    this.live.boothGlow = haze(booth, 0.712, 1.542, 0.605, 3.33, 3.055, '#b2ecfc', 0)
    this.wall(-1.451, N, 0.19)
    this.wall(4.13, N, 4.74)
    this.wall(0.2, N, 3.16, 0, 1.14, 2.71)
    this.wall(0, S, 2.539, pi, 1.25, 2.6)
    const exit = group(p, 0, 0, S, pi)
    const { post, postWidth, lintel, lintelHeight, halfDepth } = archiveFrame
    for (const i of [-1, 1]) box(exit, M.green, i * post, 1.27, 0, postWidth, 2.595, 2 * halfDepth)
    box(exit, M.green, 0, lintel, 0, 2.58, lintelHeight, 2 * halfDepth)
    sign(exit, '值 班 室', '南    /    归 档   ·   补 给', 0, 2.888, 0.08, 1.38, 0.354, { glow: 0.55 })
    cagedLamp(exit, 0, 3.2, 0.074, M.hot, 0.71)
    for (let i of [-1, 1]) {
      const back = group(p, i * 3.7, 0, 4.73, pi)
      fan(back, -0.45, 2.616, 0)
      fieldCard(back, i < 0 ? 'walk' : 'prefs', i * 1.094, 1.601, 0.026, 0.751, i * 0.013)
      for (let x of [-1.85, 1.52]) pipeRun(back, x, 1.967, 0, 3.751, 'y', 0.047)
      stencil(back, '07', 0.74, 2.123, 0.012, 1.15, 0.885, '#843523')
      for (let k = -1; k < 2; k++) {
        box(back, M.iron, k * 0.96, 0.593, 0.17, 0.85, 1.175, 0.48)
        box(back, M.grate, k * 0.96, 0.625, 0.415, 0.766, 1.016, 0.026)
        for (let j = -3; j < 4; j++) box(back, M.iron, k * 0.96 + j * 0.097, 0.625, 0.44, 0.027, 0.99, 0.036)
      }
      this.solid(i * 3.7, 4.55, 3.19, 0.6, 1.25)
    }
    sign(p, 'B–07  声学实验室', '临海声学研究所   /   监听组', -4.16, 3.011, N + 0.082, 1.9, 0.333, {
      glow: 0.18,
    })
    this.use('guide', -2.18, 0.721, 0.885, 0.25, '翻阅实验手册', 2.1, 0, 0.18)
  }
  chamberDoor() {
    const rail = group(this.static, 0.2, 0, N + 0.077)
    box(rail, M.black, 0, 2.719, 0, 3.93, 0.244, 0.171)
    box(rail, M.iron, 0, 2.773, 0.086, 4.1, 0.157, 0.144)
    for (let i of [-1, 1]) {
      box(rail, M.dark, i * 1.576, 1.346, 0, 0.138, 2.71, 0.27)
      box(rail, M.iron, i * 1.591, 1.324, 0.15, 0.046, 2.592, 0.031)
      for (let j = 0; j < 6; j++) screw(rail, i * 1.59, 0.26 + 0.42 * j, 0.167, 0.019)
    }
    cagedLamp(rail, 0, 3.121, 0.043, M.hot, 1.14)
    tile(rail, M.hazard, 0, 0.009, 0.329, 2.69, 0.265, 0, -half, 1.28)
    pipeRun(rail, 1.252, 3.128, 0.043, 1.978, 'x', 0.022)
    // The wall has a sealed pocket. Clip the portion beyond the jamb,
    // including its shadow, so it never slides through the window.
    const pocket = new T.ClippingGroup()
    pocket.clippingPlanes = [new T.Plane(V(1, 0, 0), 1.379)]
    pocket.clipShadows = true
    this.moving.add(pocket)
    box(rail, M.dark, -1.576, 1.346, -0.131, 0.158, 2.71, 1.064)
    box(rail, M.iron, -1.577, 1.346, 0.409, 0.132, 2.707, 0.026)
    for (let i = 0; i < 7; i++) screw(rail, -1.578, 0.157 + i * 0.394, 0.43, 0.016)
    for (let i of [-1, 1]) {
      const trim = group(rail, -1.576, 0, -0.131 + i * 0.535, i === 1 ? 0 : pi)
      box(trim, M.silver, i * 0.063, 1.34, 0.002, 0.009, 2.682, 0.012)
      box(trim, M.rubber, i * 0.085, 1.34, -0.093, 0.046, 2.675, 0.215)
      box(trim, M.iron, 0, 1.527, 0.031, 0.11, 0.233, 0.063, 0.015)
      for (let n = 0; n < 5; n++) box(trim, M.black, 0, 1.524 + n * 0.016, 0.063, 0.075, 0.007, 0.004)
      cyl(trim, M.black, 0, 1.464, 0.063, 0.024, 0.009, 'z')
      cyl(trim, M.stop, 0, 1.464, 0.067, 0.015, 0.015, 'z')
      pipeRun(trim, 0, 0.712, 0.015, 1.398, 'y', 0.013)
    }
    this.solid(-1.376, N - 0.054, 0.158, 1.064, 2.71)
    const door = (this.live.door = group(pocket, SLIDE.center, 0, SLIDE.depth))
    this.doorBody = this.world.addAABB(
      -1.38,
      0,
      SLIDE.depth - 0.098,
      SLIDE.center + SLIDE.halfWidth,
      2.744,
      SLIDE.depth + 0.094,
      MASK_SOLID | MASK_SIGHT,
    )
    box(door, M.dark, 0, 1.33, 0, 3.117, 2.653, 0.174, 0.028)
    for (let i of [-1, 1]) {
      const g = group(door, 0, 0, 0, i === 1 ? 0 : pi)
      box(g, material(0x647074, 0.52, 0.45, 'tin'), 0, 1.371, 0.081, 2.98, 2.429, 0.025)
      for (let j of [-1, 1]) {
        box(g, M.iron, j * 1.376, 2.652, 0.193, 0.137, 0.448, 0.125)
        for (let y of [2.493, 2.693, 2.81]) screw(g, j * 1.376, y, 0.256, 0.031)
        box(g, M.iron, j * 1.411, 1.328, 0.105, 0.065, 2.53, 0.035)
        for (let k = 1; k < 9; k++) screw(g, j * 1.411, 0.291 * k, 0.129, 0.015, M.dark)
        box(g, M.iron, 0, 1.335 + j * 1.214, 0.115, 2.88, 0.053, 0.052)
      }
      weather(g, 0, 1.368, 0.095, 2.854, 2.355, 0.86, 'door')
      stencil(g, '07', 0.618, 1.392, 0.1, 1.494, 1.119, '#d7c39d', 0.864)
      cyl(g, M.black, -0.633, 1.724, 0.116, 0.225, 0.078, 'z', 0.225, 40)
      ring(g, M.iron, -0.633, 1.724, 0.169, 0.219, 0.028, 'z', 40)
      ring(g, M.brass, -0.633, 1.724, 0.171, 0.196, 0.009)
      const port = material(0x1c3031, 0.117, 0.36)
      sphere(g, port, -0.633, 1.724, 0.159, 0.19, 0.19, 0.024)
      for (const j of [-1, 1])
        box(g, M.iron, -0.678, 1.803 + 0.009 * j, 0.182, 0.163, 0.005, 0.002).rotation.z = 0.221
      for (let j = 0; j < 10; j++)
        screw(
          g,
          -0.633 + Math.sin((j * pi) / 5) * 0.216,
          1.724 + Math.cos((j * pi) / 5) * 0.216,
          0.196,
          0.009,
        )
      cyl(g, M.iron, -0.633, 1.048, 0.139, 0.129, 0.092, 'z')
      cyl(g, M.black, -0.633, 1.048, 0.212, 0.056, 0.132, 'z')
      const wheel = group(g, -0.633, 1.048, 0.291)
      if (i === 1) {
        this.live.wheel = wheel
        const key = (this.live.key = makeItem('key'))
        key.rotation.y = -half
        key.scale.setScalar(1.2)
        wheel.add(key)
      }
      // Recessed pull on both faces, reachable when the handwheel is inside the jamb.
      const pull = i * SLIDE.pull
      box(g, M.dark, pull, 1.163, 0.115, 0.113, 0.508, 0.031, 0.012)
      for (const y of [0.984, 1.346]) {
        cyl(g, M.brass, pull, y, 0.174, 0.032, 0.122, 'z')
        cyl(g, M.iron, pull, y, 0.139, 0.048, 0.019, 'z')
      }
      cyl(g, M.enamel, pull, 1.165, 0.229, 0.024, 0.414)
      handwheel(wheel, SLIDE.wheelRadius)
      for (let j of [-1, 1])
        for (let k of [-1, 1]) screw(g, -0.633 + 0.074 * j, 1.048 + 0.074 * k, 0.201, 0.013)
      const marker = i === 1 ? group(g, 0, 0, 0) : null
      if (marker) fieldCard(marker, 'door', -0.997, 1.352, 0.106, 0.375, -0.035)
    }
    this.use('door', -0.43, 1.11, N + 0.3, 0.51, '握住手轮', 2.55)
    this.use('passage', 1.089, 1.133, N + 0.169, 0.164, '推动隔音门', 2.25, 0, 0.54)
    const u = group(this.static, 2.246, 0, N + 0.13)
    pipeRun(u, 0, 1.892, 0.014, 3.349, 'y', 0.029)
    box(u, M.iron, 0, 1.377, 0.036, 0.225, 0.367, 0.149, 0.012)
    cyl(u, M.stop, 0, 1.456, 0.121, 0.032, 0.031, 'z')
    this.live.switch = box(u, M.ivory, 0, 1.319, 0.129, 0.074, 0.115, 0.112, 0.007)
    sign(u, '照 明', 'LIGHTS', 0, 1.698, 0.055, 0.296, 0.131)
    this.use('lights', 2.246, 1.371, N + 0.269, 0.199, '切换实验室总灯', 1.96)
  }
  workshop() {
    const p = this.static
    const table = bench(p, -2.16, 0.015, 0, 2.61, 1.475)
    deskEdge(table, 2.61, 1.475)
    towel(table, -0.941, 0.917, 0.732, 0.362, 0.468, 0.234)
    headphones(table, 0.219, 0.919, 0.018, -0.633, 1.137)
    clips(table, -0.176, 0.919, 0.435, 3)
    this.solid(-2.16, 0.015, 2.61, 1.483, 0.905)
    this.breakerLamps.add(lamp(table, -1.022, 0.916, 0.264, 1.14))
    tube(
      table,
      M.black,
      [
        [-1.07, 0.961, 0.281],
        [-1.305, 0.917, 0.273],
        [-1.337, 0.71, 0.109],
        [-1.345, 0.03, 0.35],
        [-2, 0.024, 0.459],
        [-2.621, 0.019, -1.91],
      ],
      0.011,
    )
    deck(table, 0.772, 1.173, -0.312, 0.867, -0.773, this.reels)
    mug(table, 0.039, 0.919, -0.294)
    notebook(table, -0.527, 0.919, 0.469, -0.096)
    shadow(table, -0.527, 0.915, 0.469, 0.772, 0.481, 0.73)
    for (let i = 0; i < 3; i++) {
      cyl(table, M.iron, -0.668, 0.94 + i * 0.045, -0.342, 0.147, 0.042)
      ring(table, M.silver, -0.668, 0.955 + i * 0.045, -0.342, 0.146, 0.002, 'y')
    }
    papers(table, 0.767, 0.915, 0.025, 4)
    for (let j = 0; j < 3; j++)
      tube(
        table,
        M.black,
        [
          [0.621, 0.97, -0.074],
          [1.21, 0.955, 0.09],
          [1.323, 0.866, 0.06 + j * 0.048],
          [1.36, 0.281, 0.271],
          [1.41, 0.206, 0.019],
          [1.362, 0.799, -0.101 - j * 0.048],
          [1.18, 0.941, -0.29],
        ],
        0.009,
      )
    this.live.tape = makeItem('tape')
    repairBench(table)
    this.moving.add(this.live.tape)
    this.live.tape.position.set(-1.849, 0.937, 0.441)
    this.live.tape.rotation.set(-half, 0.183, 0, 'YXZ')
    this.live.tape.scale.setScalar(1.37)
    this.live.tapeShadow = shadow(this.moving, -1.85, 0.918, 0.441, 0.397, 0.251)
    this.live.core = makeItem('core')
    this.moving.add(this.live.core)
    this.live.core.position.set(-1.317, 0.957, 0.441)
    this.live.core.scale.setScalar(2.08)
    this.live.core.rotation.y = -0.28
    this.live.coreShadow = shadow(this.moving, -1.317, 0.918, 0.441, 0.312, 0.123)
    this.use('tape', -1.85, 0.985, 0.448, 0.153, '拿起校准磁带')
    this.use('core', -1.318, 0.974, 0.448, 0.127, '取走陶瓷熔芯')
    this.use('memo', -2.684, 0.962, 0.469, 0.226, '阅读值班笔记')
    box(table, M.dark, 0, 0.735, 0.722, 1.387, 0.261, 0.039)
    fieldCard(table, 'inspect', 0.148, 0.687, 0.748, 0.475, 0.022)
    sign(table, '实验手册', '值班组  /  第七室', -0.239, 0.686, 0.75, 0.284, 0.16, { glow: 0.32 })
    fieldCard(table, 'lore', -1.324, 0.616, 0.025, 0.48, -0.024).rotation.y = -half
    fieldCard(table, 'case', 1.314, 0.609, 0, 0.43).rotation.y = half
    stool(p, -3.094, 1.401)
    this.solid(-3.094, 1.401, 0.351, 0.352, 0.563)
    const station = bench(p, -4.12, -4.61, 0, 3.73, 0.956, metalBlue)
    this.solid(-4.12, -4.61, 3.74, 0.962, 0.913)
    for (let i = 0; i < 3; i++) {
      const trace = scope(station, -1.109 + 0.666 * i, 0.916, -0.141, i, i === 1)
      if (trace) this.live.trace = trace
    }
    deck(station, 1.091, 1.338, -0.082, 0.886, -0.068, this.reels)
    mug(station, 0.605, 0.919, 0.197)
    deskEdge(station, 3.73, 0.956)
    headphones(station, -0.12, 0.918, 0.298, 0.226, 0.871)
    papers(station, -1.214, 0.92, 0.294)
    box(station, M.dark, 0, 0.724, 0.481, 2.526, 0.278, 0.038)
    fieldCard(station, 'sound', -0.429, 0.656, 0.509, 0.515, 0.019)
    fieldCard(station, 'film', 0.965, 0.666, 0.507, 0.494, -0.043)
    this.use('monitor', -4.59, 1.179, -4.341, 0.531, '墙后监听 · 通断')
    this.use('movie', -3.039, 1.263, -4.341, 0.395, '播放监听记录')
    const service = group(p, -5.938, 0, 0.556, half)
    clips(service, -0.613, 0.948, 0.224, 4)
    headphones(service, 0.214, 0.953, 0.106, 0.061, 1.12)
    this.solid(-5.938, 0.556, 0.974, 2.62, 0.902)
    box(service, M.dark, 0, 0.466, 0, 2.62, 0.865, 0.97)
    box(service, metalBlue, 0, 0.907, 0, 2.718, 0.075, 1.064, 0.02)
    for (let s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        box(service, metalBlue, s * 0.943, 0.209 + i * 0.262, 0.49, 0.684, 0.244, 0.037, 0.005)
        handle(service, s * 0.943, 0.235 + i * 0.262, 0.519, 0.202)
        box(service, M.ivory, s * 0.943, 0.153 + i * 0.262, 0.519, 0.096, 0.035, 0.012)
      }
      scope(service, s * 0.915, 0.949, -0.12, 1 + s)
    }
    for (let i of [0, 1]) {
      box(service, metalBlue, 0, 0.198 + i * 0.244, 0.488, 1.136, 0.227, 0.033)
      handle(service, 0, 0.209 + i * 0.244, 0.521)
    }
    box(service, M.black, 0, 0.742, 0.489, 1.163, 0.282, 0.036)
    // Register every grid cell covered by the full sweep before shrinking
    // the collider. WFE 0.3 updates the box bounds but keeps its grid cells.
    this.drawerBody = this.world.addAABB(
      DRAWER.x - 0.075,
      0.599,
      DRAWER.z - DRAWER.halfWidth,
      drawerFront(1) + DRAWER.lip,
      0.881,
      DRAWER.z + DRAWER.halfWidth,
      MASK_SOLID,
    )
    const drawer = (this.live.drawer = group(this.moving, DRAWER.x, 0.742, DRAWER.z, half))
    box(drawer, metalBlue, 0, 0, 0, 1.14, 0.278, 0.053, 0.011)
    box(drawer, M.iron, 0, -0.135, -0.306, 1.1, 0.025, 0.574)
    for (let i of [-1, 1]) box(drawer, M.iron, i * 0.539, -0.016, -0.309, 0.027, 0.243, 0.593)
    box(drawer, M.iron, 0, -0.015, -0.565, 1.09, 0.248, 0.037)
    handle(drawer, 0, 0.022, 0.032, 0.303, 0.017)
    papers(drawer, -0.068, -0.115, -0.255, 3)
    papers(drawer, 0.315, -0.114, -0.268, 4)
    weather(drawer, 0, 0, 0.028, 1.124, 0.274, 0.74, 'drawer')
    partsDrawer(drawer)
    const cap = (this.live.cap = makeItem('cap'))
    drawer.add(cap)
    cap.scale.setScalar(2.66)
    cap.position.set(0.004, -0.044, -0.236)
    cap.rotation.y = -0.176
    fieldCard(service, 'drawer', 0.05, 1.381, -0.407, 0.576, -0.042)
    sign(service, '西 柜  ·  检 修', '铜 帽   /   上 层', 0.02, 1.783, -0.399, 0.811, 0.226)
    this.use('drawer', -5.314, 0.77, 0.556, 0.324, '检修抽屉 · 按住左键上下拖动', 2.36)
    this.use('cap', -5.071, 0.759, 0.556, 0.196, '取出铜帽', 2.13, 0, -0.24)
    for (let i = 0; i < 5; i++) {
      const t = group(p, -6.331, 0, -1.489 - 0.181 * i, half)
      pipeRun(t, 0, 1.801, 0, 3.59, 'y', 0.067)
    }
    const rack = group(p, -6.076, 0, 2.875, half)
    this.solid(-6.08, 2.9, 0.761, 1.426, 2.275)
    box(rack, M.dark, 0, 1.116, 0, 1.452, 2.242, 0.684)
    for (let i = 0; i < 5; i++) {
      box(rack, M.green, 0, 0.2 + 0.424 * i, 0.347, 1.392, 0.394, 0.043)
      handle(rack, -0.371, 0.236 + 0.424 * i, 0.378, 0.231)
      handle(rack, 0.371, 0.236 + 0.424 * i, 0.378, 0.231)
      box(rack, M.ivory, 0, 0.228 + 0.424 * i, 0.375, 0.19, 0.071, 0.012)
    }
    fan(rack, 0, 2.739, 0.25)
  }
  powerBox() {
    const g = group(this.static, 3.439, 1.377, N + 0.203)
    const shell = material(0x83825d, 0.52, 0.42, 'tin')
    this.live.panel = g
    box(g, M.black, 0, 0, 0, 1.584, 0.962, 0.348, 0.038)
    box(g, shell, 0, 0, 0.182, 1.584, 0.958, 0.09, 0.025)
    box(g, M.iron, 0, 0, 0.223, 1.513, 0.887, 0.016)
    box(g, shell, 0, 0, 0.239, 1.485, 0.863, 0.022, 0.011)
    weather(g, 0, 0, 0.251, 1.481, 0.862, 0.872, 'panel')
    fuseTag(g, -0.488, 0.329, 0.256, 0.291)
    mainsLine(this.static)
    for (const side of [-1, 1]) {
      cyl(g, M.iron, -0.788, side * 0.246, 0.208, 0.032, 0.184)
      ring(g, M.brass, -0.788, side * 0.246, 0.208, 0.032, 0.005, 'y')
      box(g, M.iron, 0.738, side * 0.084, 0.268, 0.064, 0.063, 0.072, 0.014)
    }
    cyl(g, M.silver, 0.751, 0.002, 0.305, 0.023, 0.221)
    for (let j = -1; j <= 1; j++) {
      pipeRun(g, j * 0.139 - 0.253, 1.323, 0, 1.77, 'y', 0.049)
      cyl(g, M.brass, j * 0.139 - 0.253, 0.503, 0, 0.069, 0.083)
      pipeRun(g, j * 0.096, -0.89, 0, 0.965, 'y', 0.03)
    }
    for (let i of [-1, 1]) for (let j of [-1, 1]) screw(g, i * 0.707, j * 0.39, 0.256, 0.016)
    box(g, M.dark, -0.493, 0, 0.263, 0.394, 0.516, 0.05, 0.008)
    this.live.fuses = []
    for (let i = -1; i <= 1; i++) {
      const x = -0.488 + i * 0.112
      box(g, M.brass, x, 0, 0.303, 0.061, 0.465, 0.033)
      for (let s of [-1, 1]) {
        box(g, M.brass, x, 0.127 * s, 0.332, 0.089, 0.064, 0.103, 0.009)
        screw(g, x, 0.195 * s, 0.332, 0.014)
      }
      const fuse = makeItem('fuse')
      fuse.rotation.z = half
      fuse.scale.setScalar(2.33)
      fuse.position.copy(g.position).add(V(x, 0, 0.372))
      this.moving.add(fuse)
      this.live.fuses.push(fuse)
    }
    box(g, M.iron, -0.139, 0.303, 0.261, 0.292, 0.164, 0.028, 0.011)
    sign(g, '07', '', -0.139, 0.303, 0.277, 0.262, 0.138, { bg: '#675d4e', fg: '#e7d2ad', glow: 0.135 })
    for (const j of [-1, 1]) screw(g, -0.139 + j * 0.115, 0.302, 0.284, 0.012)
    for (let i = 0; i < 2; i++) {
      const x = 0.188 * i + 0.136
      cyl(g, M.iron, x, 0.3, 0.276, 0.072, 0.062, 'z')
      ring(g, M.brass, x, 0.3, 0.31, 0.06, 0.009)
      const b = sphere(
        this.moving,
        i === 0 ? M.stop : M.hot,
        g.position.x + x,
        g.position.y + 0.3,
        g.position.z + 0.317,
        0.052,
        0.052,
        0.039,
      )
      this.live['led' + i] = b
    }
    this.live.wheels = []
    for (let i = 0; i < 3; i++) {
      const x = -0.144 + i * 0.182
      box(g, M.brass, x, -0.012, 0.263, 0.169, 0.256, 0.035, 0.011)
      box(g, M.black, x, -0.012, 0.284, 0.131, 0.207, 0.017)
      for (let j of [-1, 1]) for (let k of [-1, 1]) screw(g, x + 0.069 * j, -0.012 + 0.1 * k, 0.286, 0.0068)
      const wheel = group(this.moving, g.position.x + x, g.position.y - 0.014, g.position.z + 0.202)
      cyl(wheel, M.black, 0, 0, 0, 0.141, 0.109, 'x', 0.141, 40)
      for (let d = 0; d < 10; d++) {
        const a = (d * tau) / 10
        const number = canvas(112, 96, (c, w, h) => {
          rect(c, 0, 0, w, h, '#1b1d1b')
          text(c, String(d), w / 2, 51, 81, '#f8dfab', 'center', 700, 'Consolas')
          grit(c, w, h, 13)
        })
        print(wheel, number, 0, 0.141 * Math.sin(a), 0.141 * Math.cos(a), 0.103, 0.087, 0, -a, 0.58)
      }
      this.live.wheels.push(wheel)
      dial(g, x, -0.268, 0.26, 0.061, M.black, true)
    }
    const chart = canvas(254, 368, (c, w, h) => {
      rect(c, 0, 0, w, h, paper)
      for (let i = 0; i < 3; i++) {
        const x = 52 + i * 73
        line(c, x, 72, x, 253, ink, 4)
        rect(c, x - 11, 112, 22, 85, ink)
        rect(c, x - 8, 115, 16, 79, paper)
        text(c, String(i + 1), x, 52, 24, ink, 'center')
      }
      for (const y of [72, 253]) line(c, 52, y, 198, y, ink, 4)
      text(c, 'B   /   07', 124, 302, 27, ink, 'center')
      grit(c, w, h, 24)
    })
    print(g, chart, 0.513, 0.078, 0.259, 0.236, 0.333)
    for (let j of [-1, 1])
      for (let k of [-1, 1])
        box(g, M.ochre, 0.513 + 0.113 * j, 0.078 + 0.159 * k, 0.265, 0.073, 0.019, 0.006).rotation.z =
          j * k * 0.68
    // A double-pole mechanical contactor. The projections in Stage use the
    // same centre as the brass pivot, for both touch and pointer interaction.
    box(g, M.iron, 0.512, -0.247, 0.264, 0.272, 0.257, 0.022, 0.012)
    for (const s of [-1, 1]) {
      box(g, M.black, 0.512 + s * 0.063, -0.247, 0.277, 0.038, 0.221, 0.009, 0.004)
      for (let k of [-1, 1]) screw(g, 0.512 + s * 0.109, -0.247 + k * 0.099, 0.277, 0.008)
    }
    const lever = (this.live.breakerHandle = group(
      this.moving,
      g.position.x + 0.512,
      g.position.y - 0.247,
      g.position.z + 0.294,
    ))
    cyl(lever, M.brass, 0, 0, 0, 0.023, 0.209, 'x')
    for (const s of [-1, 1]) {
      box(lever, M.brass, s * 0.061, 0, 0.067, 0.018, 0.014, 0.127, 0.004)
      cyl(lever, M.silver, s * 0.094, 0, 0.136, 0.018, 0.014, 'x')
    }
    cyl(lever, M.enamel, 0, 0, 0.135, 0.021, 0.186, 'x', 0.021, 24)
    for (let i = -4; i <= 4; i++) ring(lever, M.rust, i * 0.016, 0, 0.135, 0.021, 0.0018, 'x', 16)
    sign(g, '合 闸', '', 0.51, 0.306, 0.26, 0.218, 0.078, { bg: '#443321', glow: 0.264 })
    for (const signX of [-0.14, 0.14]) box(g, M.iron, signX, -0.592, 0.244, 0.017, 0.277, 0.012)
    fieldCard(g, 'panel', 0.014, -0.744, 0.264, 0.616, 0.018)
    this.solid(3.44, -5.047, 1.61, 0.418, 1.88)
    this.use('panel', 3.439, 1.377, -4.689, 0.547, '检查配电箱 · 保险与密码', 2.556)
  }
  receiver() {
    const rack = bench(this.static, 5.979, -1.622, -half, 3.202, 0.971)
    this.solid(5.98, -1.618, 0.989, 3.21, 0.931)
    const g = group(this.static, 5.924, 1.258, -1.622, -half)
    this.live.radio = g
    const green = material(0x666c4b, 0.56, 0.39, 'tin')
    box(g, green, 0, 0, 0, 1.292, 0.663, 0.51, 0.043)
    box(g, M.dark, 0, 0, 0.261, 1.259, 0.617, 0.025)
    box(g, green, 0, 0, 0.273, 1.214, 0.593, 0.018)
    weather(g, 0, 0, 0.283, 1.213, 0.592, 0.693, 'panel')
    for (let s of [-1, 1]) {
      const t = group(g, s * 0.599, 0, 0.276)
      t.rotation.z = half
      handle(t, 0, 0, 0.016, 0.45, 0.018)
      for (let j of [-1, 1]) screw(g, s * 0.544, 0.256 * j, 0.286, 0.011)
    }
    this.live.meter = meter(g, -0.392, 0.157, 0.286, 0.241, 0.122, true)
    cyl(g, M.grate, -0.398, -0.091, 0.299, 0.137, 0.027, 'z', 0.137, 32)
    ring(g, M.brass, -0.398, -0.091, 0.323, 0.133, 0.009)
    box(g, M.black, 0.146, 0.155, 0.295, 0.752, 0.195, 0.031, 0.011)
    const scale = canvas(860, 156, (c, w, h) => {
      rect(c, 0, 0, w, h, '#30261c')
      for (let i = 0; i <= 100; i++) {
        const x = 30 + i * 8
        line(c, x, 107, x, i % 5 === 0 ? 65 : 91, '#e6b261', i % 5 === 0 ? 2.5 : 1)
        if (i % 10 === 0) text(c, String(88 + i / 5), x, 43, 26, '#f2ce7b', 'center', 500, 'Consolas')
      }
      line(c, 13, 108, 849, 108, '#df9b3c', 2)
      const target = 30 + (HZ - 88) * 40
      line(c, target, 78, target, 137, '#f85338', 5)
      grit(c, w, h, 11)
    })
    this.evidence.dial = print(g, scale, 0.146, 0.155, 0.315, 0.719, 0.153, 0, 0, -1)
    const dynamic = group(this.moving, g.position.x, g.position.y, g.position.z, g.rotation.y)
    this.evidence.transport = transportKey(dynamic)
    const lockbox = group(g, -0.384, 0.415, 0.055)
    box(lockbox, green, 0, 0, 0, 0.423, 0.173, 0.346, 0.012)
    box(lockbox, M.brass, 0, 0, 0.177, 0.401, 0.155, 0.012, 0.004)
    box(lockbox, M.black, 0, 0, 0.185, 0.357, 0.116, 0.009, 0.003)
    for (const s of [-1, 1]) screw(lockbox, s * 0.186, 0, 0.191, 0.009)
    const tray = (this.live.tray = group(dynamic, -0.384, 0.415, 0.25))
    box(tray, M.dark, 0, 0, 0, 0.354, 0.112, 0.016, 0.004)
    for (const s of [-1, 1]) {
      cyl(tray, M.silver, s * 0.133, 0, 0.01, 0.009, 0.011, 'z')
      box(tray, M.iron, 0, s * 0.044, 0.013, 0.328, 0.005, 0.008)
    }
    box(tray, M.iron, 0, -0.046, -0.097, 0.337, 0.015, 0.209)
    sign(tray, '07', '', 0, 0, 0.01, 0.112, 0.058, { bg: '#524933', glow: 0.4 })
    const released = (this.live.releasedKey = makeItem('key'))
    dynamic.add(released)
    released.scale.setScalar(1.87)
    this.live.radioLamp = sphere(dynamic, M.black, 0.173, -0.018, 0.319, 0.016, 0.019, 0.016)
    this.live.tuner = box(dynamic, M.stop, -0.11, 0.155, 0.319, 0.0054, 0.158, 0.006)
    this.live.knob = dial(dynamic, 0.382, -0.103, 0.289, 0.129, M.black, true)
    this.live.piano = []
    for (let i = 0; i < 4; i++) {
      const x = -0.146 + i * 0.094
      const key = group(dynamic, x, -0.126, 0.288)
      box(key, M.ivory, 0, -0.042, 0.044, 0.087, 0.086, 0.113, 0.012)
      box(key, M.black, 0, -0.046, 0.103, 0.008, 0.019, 0.002)
      this.live.piano.push(key)
      sign(g, String(i + 1), '', x, -0.048, 0.301, 0.049, 0.045, { bg: '#2e331d', glow: 0.66 })
    }
    dial(g, -0.205, 0.002, 0.29, 0.032)
    ring(g, M.brass, 0.173, -0.018, 0.319, 0.019, 0.0032)
    const note = canvas(430, 243, (c, w, h) => {
      rect(c, 0, 0, w, h, '#d6b372')
      text(c, HZ.toFixed(1), 216, 115, HZ >= 100 ? 113 : 136, '#47321e', 'center', 500, 'Georgia')
      line(c, 59, 194, 357, 167, ink, 6)
      grit(c, w, h, 26)
    })
    print(g, note, 0.096, 0.578, -0.226, 0.456, 0.257).rotation.z = 0.075
    for (let i of [-1, 1])
      box(g, M.ivory, 0.096 + i * 0.193, 0.685, -0.217, 0.112, 0.031, 0.004).rotation.z = i * 0.521
    scope(rack, 1.071, 0.932, -0.156, 2)
    this.live.radioTrace = scope(rack, 1.071, 1.392, -0.156, 0, true)
    papers(rack, 0.938, 0.921, 0.215)
    mug(rack, -1.064, 0.917, 0.168)
    this.breakerLamps.add(lamp(rack, -1.349, 0.914, -0.216, 1.42))
    deskEdge(rack, 3.202, 0.971)
    headphones(rack, -0.748, 0.92, 0.266, 0.244, 1.115)
    tube(
      rack,
      M.black,
      [
        [-0.65, 0.96, 0.267],
        [-0.476, 0.957, 0.519],
        [-0.432, 0.816, 0.531],
        [-0.297, 0.693, 0.539],
        [-0.217, 0.796, 0.533],
        [-0.214, 1.16, 0.317],
      ],
      0.008,
    )
    box(rack, M.dark, 0, 0.741, 0.475, 1.985, 0.215, 0.04)
    fieldCard(rack, 'radio', 0, 0.732, 0.508, 0.617, -0.014)
    this.use('radio', 5.452, 1.238, -1.622, 0.493, '操作调音台', 2.354)
    const lockers = group(this.static, 6.018, 0, 2.017, -half)
    this.solid(6.019, 2.017, 0.923, 2.688, 2.538)
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.66
      let o
      if (i === 1) {
        // Bay 02 has an actual cavity and a hinged leaf. Keep the row's
        // walking collider intact so the player's feet stay clear on exit.
        for (const side of [-1, 1]) {
          box(lockers, M.dark, x + side * 0.315, 1.214, 0, 0.028, 2.369, 0.815)
          box(lockers, M.dark, x, 1.214 + side * 1.147, 0, 0.63, 0.075, 0.815)
        }
        box(lockers, M.dark, x, 1.214, -0.386, 0.63, 2.369, 0.043)
        const hinge = (this.live.locker = group(lockers, x + 0.298, 1.237, 0.43))
        hinge.userData.live = true
        o = group(hinge, -0.298)
        // The eye sits 19 cm behind this opening. The gaps remain transparent
        // at every aspect ratio and reveal the moving threat directly.
        box(o, M.green, 0, -0.478, 0, 0.596, 1.288, 0.062, 0.008)
        box(o, M.green, 0, 0.79, 0, 0.596, 0.664, 0.062, 0.008)
        for (const side of [-1, 1]) box(o, M.green, side * 0.268, 0.312, 0, 0.06, 0.303, 0.06)
        for (let j = 0; j < 4; j++)
          box(o, M.dark, 0, 0.201 + j * 0.074, 0, 0.495, 0.019, 0.058).rotation.x = 0.23
      } else {
        box(lockers, M.dark, x, 1.214, 0, 0.658, 2.369, 0.815, 0.014)
        box(lockers, M.black, x, 1.237, 0.413, 0.614, 2.266, 0.039)
        o = group(lockers, x, 1.237, 0.43)
        box(o, material(0x77826a, 0.52, 0.31, 'tin'), 0, 0, 0, 0.596, 2.244, 0.062, 0.014)
      }
      for (let j = 0; j < 5; j++)
        for (let a of [-1, 1]) {
          box(o, M.black, 0, a * 0.922 + j * 0.042 - 0.091, 0.034, 0.346, 0.021, 0.016)
          box(o, M.iron, 0, a * 0.922 + j * 0.042 - 0.081, 0.039, 0.365, 0.018, 0.021).rotation.x = 0.45
        }
      box(o, M.black, -0.197, -0.046, 0.037, 0.059, 0.253, 0.019)
      if (i === 1) {
        const pull = (this.live.lockerPull = group(o, -0.197, -0.025, 0.088))
        cyl(pull, M.brass, 0, 0, 0, 0.019, 0.198)
        for (const y of [-0.083, 0.083]) cyl(pull, M.brass, 0, y, -0.023, 0.015, 0.05, 'z')
      } else cyl(o, M.brass, -0.197, -0.025, 0.06, 0.015, 0.152)
      stencil(o, '0' + (i + 1), 0, i === 1 ? 0.628 : 0.536, 0.034, 0.274, 0.225)
      if (i === 1) {
        fieldCard(o, 'hide', 0.068, -0.101, 0.043, 0.386, 0.02)
        batch(o)
      }
      if (i % 2 === 0) {
        box(lockers, M.iron, x, 2.535, 0, 0.557, 0.257, 0.477, 0.015)
        handle(lockers, x, 2.514, 0.24, 0.17)
      }
    }
    this.use('locker', 5.521, 1.209, 1.687, 0.956, '躲进铁柜', 2.173)
    const bank = group(this.static, 6.04, 0, -3.963, -half)
    this.solid(6.04, -3.963, 0.837, 1.089, 2.29)
    box(bank, M.dark, 0, 1.128, 0, 1.037, 2.232, 0.789)
    for (let j = 0; j < 5; j++) {
      box(bank, M.iron, 0, 0.32 + j * 0.386, 0.391, 0.956, 0.36, 0.063, 0.015)
      for (let k = -2; k <= 2; k++) dial(bank, k * 0.172, 0.267 + j * 0.386, 0.433, 0.039)
      for (let k of [-1, 1]) meter(bank, k * 0.215, 0.396 + j * 0.386, 0.442, 0.247, 0.083)
    }
  }
  annex() {
    const p = (this.northWing = group(this.static))
    this.northLive = group(this.moving)
    tile(p, M.ground, 0, 0, -7.939, 6.46, 5.302, 0, -half, 2.24)
    tile(p, M.ceiling, 0, 3.367, -7.928, 6.46, 5.28, 0, half)
    for (let s of [-1, 1]) {
      this.wall(s * 3.201, -7.95, 5.33, -s * half, 3.38, 0, p)
      this.wall(s * 2.285, -10.56, 1.85, 0, 3.38, 0, p)
      wall(group(p, s * 2.486, 0, -5.43, pi), 1.646, 3.38)
      this.solid(s * 2.475, -5.429, 1.584, 0.12, 3.381)
      pipeRun(p, s * 2.623, 3.086, -8.001, 5.421, 'z', 0.091)
    }
    wall(group(p, 0.171, 0, -5.434, pi), 3.272, 0.699, 2.7)
    const lab = bench(p, -2.699, -8.182, half, 2.738, 0.922)
    this.live.photo = lab
    this.evidence.press = photoLever(lab, this.northLive)
    this.live.pressGrip = this.evidence.press.grip
    this.solid(-2.7, -8.182, 0.929, 2.741, 0.912)
    deskEdge(lab, 2.738, 0.922)
    towel(lab, 0.964, 0.915, 0.453, 0.295, 0.385, 0.19)
    this.live.timer = eggTimer(lab, 0.622, 0.921, 0.182)
    this.live.timer.userData.live = true
    stencil(lab, '07', 0.844, 2.019, -0.491, 0.754, 0.607, '#26160f')
    box(lab, M.ivory, 0, 0.947, 0.06, 0.759, 0.058, 0.545, 0.029)
    box(lab, M.rust, 0, 0.975, 0.06, 0.694, 0.011, 0.479, 0.005)
    for (let j of [-1, 1]) {
      box(lab, M.ivory, j * 0.364, 0.997, 0.06, 0.027, 0.083, 0.514)
      box(lab, M.ivory, 0, 0.997, 0.318 * j + 0.06 - 0.065 * j, 0.752, 0.083, 0.028)
    }
    for (const side of [-1, 1]) weather(lab, 0, 1.001, side * 0.254 + 0.075, 0.745, 0.072, 0.914, 'strip')
    const photo = (this.live.print = print(
      this.northLive,
      still('film'),
      -2.632,
      0.983,
      -8.16,
      0.383,
      0.231,
      half,
      -half,
      0.2,
    ))
    photo.material.transparent = true
    photo.material.opacity = 0.052
    for (let j = 0; j < 4; j++) {
      const x = 0.575 + j * 0.17
      const m = material(0x693318, 0.18, 0.16, 'tin')
      const h = rnd(0.14, 0.308)
      cyl(lab, m, x, 0.912 + h * 0.5, -0.147, 0.066, h)
      cyl(lab, m, x, 0.912 + h + 0.035, -0.147, 0.027, 0.068, 'y', 0.066)
      cyl(lab, M.black, x, 0.912 + h + 0.083, -0.147, 0.028, 0.042)
    }
    const head = group(lab, -0.969, 0.926, -0.178)
    box(head, M.black, 0, 0.045, 0, 0.541, 0.068, 0.445)
    cyl(head, M.iron, 0, 0.443, -0.156, 0.032, 0.889)
    box(head, M.iron, 0, 0.839, 0.015, 0.261, 0.286, 0.335, 0.029)
    for (let i = 0; i < 8; i++)
      box(head, M.black, 0, 0.701 - i * 0.019, 0.055, 0.196 - (i % 2) * 0.027, 0.021, 0.192)
    cyl(head, M.iron, 0, 0.506, 0.071, 0.069, 0.096)
    for (let i = 0; i < 3; i++) {
      const s = group(lab, (i - 1) * 0.438, 1.739 + (i === 1 ? -0.061 : 0.017), -0.231)
      s.rotation.z = rnd(-0.105, 0.105)
      box(s, M.ivory, 0, 0, 0, 0.363, 0.247, 0.005)
      print(s, still(['lab', 'film', 'duty'][i]), 0, 0, 0.004, 0.335, 0.203)
      box(s, M.wood, 0, 0.133, 0.013, 0.022, 0.076, 0.021)
    }
    tube(
      lab,
      M.black,
      [
        [-1.27, 2.033, -0.293],
        [0, 1.815, -0.24],
        [1.28, 2.021, -0.293],
      ],
      0.005,
    )
    pipeRun(lab, 0, 2.864, 0.096, 0.947, 'y', 0.015)
    cyl(lab, M.black, 0, 2.313, 0.096, 0.059, 0.184, 'y', 0.176)
    sphere(lab, M.stop, 0, 2.21, 0.096, 0.07, 0.06, 0.07)
    haze(lab, 0, 2.169, 0.096, 0.902, 0.855, '#ff1d07', 0.44)
    box(lab, M.dark, 0, 0.715, 0.471, 1.516, 0.271, 0.035)
    fieldCard(lab, 'photo', 0.142, 0.662, 0.498, 0.612)
    this.use('photo', -2.535, 1.041, -8.164, 0.382, '检查显影盘', 2.134)
    const peephole = group(p, 3.088, 0, -9.291, -half)
    box(peephole, M.dark, 0, 1.471, 0, 1.286, 2.727, 0.173)
    cyl(peephole, M.black, 0, 1.565, 0.133, 0.134, 0.116, 'z')
    ring(peephole, M.brass, 0, 1.565, 0.19, 0.136, 0.023)
    cyl(peephole, M.cold, 0, 1.565, 0.194, 0.048, 0.004, 'z')
    for (let i = 0; i < 8; i++)
      screw(peephole, 0.139 * Math.sin(i * pi * 0.25), 1.565 + 0.139 * Math.cos(i * pi * 0.25), 0.215, 0.008)
    fieldCard(peephole, 'loop', 0, 1.138, 0.093, 0.493)
    this.use('peek', 2.869, 1.561, -9.291, 0.263, '透过窥孔观察', 1.873)
    const strip = group(p, 3.131, 0, -7.253, -half)
    fieldCard(strip, 'light', 0.454, 1.52, 0.017, 0.686)
    fieldCard(strip, 'stress', -0.445, 1.52, 0.026, 0.726)
    cagedLamp(strip, 0, 2.056, 0, M.stop, 0.795)
    sign(p, '隔 音 廊', 'VII     /     返 程 勿 停', 0, 2.893, -10.374, 1.22, 0.298, { glow: 0.365 })
    this.solid(0, -10.577, 2.789, 0.153, 0.732, 2.967)
    tile(p, M.grate, 0, 0, -14.605, 2.762, 8.083, 0, -half, 1.064)
    tile(p, M.dark, 0, 2.916, -14.605, 2.773, 8.084, 0, half)
    for (let j = 0; j < 17; j++) {
      const z = -10.641 - 0.491 * j
      box(p, M.iron, 0, 0.008, z, 2.45, 0.014, 0.028)
      for (const s of [-1, 1]) cyl(p, M.brass, s * 0.619, 0.018, z, 0.016, 0.009, 'y', 0.016, 8)
    }
    for (let s of [-1, 1]) {
      this.solid(s * 1.39, -14.612, 0.29, 8.403, 3.62)
      const insulation = group(p, s * 1.441, 0, -14.601, -s * half)
      acoustics(insulation, 8.418, 2.92, 0.486)
      pipeRun(p, s * 0.852, 2.747, -14.621, 8.098, 'z', 0.069)
      pipeRun(p, s * 0.636, 2.781, -14.621, 8.098, 'z', 0.083)
      box(p, M.iron, s * 0.62, 0.006, -14.618, 0.073, 0.012, 8.118)
      for (let i = 0; i < 5; i++) {
        box(p, M.stop, s * 1.19, 0.17, -10.941 - 1.727 * i, 0.023, 0.033, 0.936)
        if (i % 2 === 0) haze(p, s * 1.093, 0.151, -10.941 - 1.727 * i, 0.467, 0.308, '#f83a14', 0.357)
      }
    }
    this.live.markers = []
    for (let i = 0; i < 4; i++) {
      const z = -10.591 - 2.52 * i
      for (let s of [-1, 1]) {
        box(p, M.iron, s * 1.243, 1.107, z, 0.138, 2.219, 0.191)
        box(p, M.black, s * 1.237, 1.064, z + 0.095, 0.085, 2.092, 0.023)
        rod(p, M.iron, [s * 1.23, 2.187, z], [s * 0.801, 2.601, z], 0.108, 0.109, 6)
        screw(p, s * 1.235, 1.952, z + 0.12, 0.031)
      }
      box(p, M.iron, 0, 2.613, z, 1.648, 0.145, 0.195)
      box(p, M.stop, 0, 2.528, z, 0.506, 0.023, 0.082)
      haze(p, 0, 2.497, z + 0.015, 1.039, 0.368, '#ff4b30', 0.19)
      for (let j = 0; j < 3; j++) {
        const mark = group(this.northLive, 1.137, 1.552, z - 0.753, -half)
        sign(mark, '0' + (7 + j), 'B  /  MONO', 0, 0, 0, 0.48, 0.487, { bg: '#b97832', fg: ink, glow: 0.59 })
        this.live.markers.push({ o: mark, n: j })
      }
    }
    const end = group(p, 0, 0, -18.625)
    acoustics(end, 2.899, 2.956, 0.487)
    this.solid(0, -18.539, 2.834, 0.28, 3.317)
    box(end, M.dark, 0, 0.461, 0.608, 1.043, 0.92, 0.753)
    box(end, M.iron, 0, 0.93, 0.602, 1.094, 0.07, 0.791)
    this.solid(0, -17.994, 1.063, 0.753, 1.81)
    deck(end, 0, 1.368, 0.608, 0.964, -0.12, this.reels)
    this.live.master = this.reels.at(-1)
    cagedLamp(end, 0, 2.149, 0.248, M.hot, 0.846)
    fieldCard(end, 'chase', 0, 0.671, 0.999, 0.733, -0.019)
    this.use('reel', 0, 1.448, -17.601, 0.521, '按住取下母盘', 2.295, 0.84)
  }
  safeRoom() {
    const p = (this.archiveWing = group(this.static))
    tile(p, M.wood, 0, 0.001, 6.552, 6.41, 3.465, 0, -half, 2.54)
    tile(p, M.ceiling, 0, 3.22, 6.55, 6.42, 3.471, 0, half)
    for (let i of [-1, 1]) {
      this.wall(i * 3.203, 6.55, 3.45, -i * half, 3.24, 0, p)
      wall(group(p, i * 2.231, 0, 4.899), 1.931, 3.27)
    }
    this.wall(0, 8.257, 6.416, pi, 3.24, 0, p)
    const desk = bench(p, 0.386, 7.691, pi, 2.68, 1.042, M.wood)
    this.solid(0.386, 7.689, 2.682, 1.04, 0.916)
    const pc = group(desk, 0, 0.922, -0.112)
    box(pc, M.ivory, 0, 0.07, 0, 0.713, 0.124, 0.517, 0.021)
    box(pc, M.black, 0.184, 0.071, 0.258, 0.215, 0.019, 0.019)
    box(pc, M.ivory, 0, 0.423, 0, 0.721, 0.561, 0.534, 0.049)
    box(pc, M.iron, 0, 0.422, 0.267, 0.602, 0.461, 0.076, 0.036)
    box(pc, M.black, 0, 0.422, 0.291, 0.564, 0.421, 0.087, 0.04)
    this.evidence.terminal = archiveScreen(pc)
    box(pc, M.ivory, 0, 0.029, 0.443, 0.654, 0.032, 0.219, 0.012)
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 17; j++)
        box(pc, i === 4 ? M.dark : 0xc9c2a1, (j - 8) * 0.035, 0.053, 0.372 + 0.034 * i, 0.032, 0.018, 0.032)
    deskEdge(desk, 2.68, 1.042)
    clips(desk, -0.498, 0.921, 0.322, 2)
    lamp(desk, -1.046, 0.916, 0.019, 1.153)
    papers(desk, -0.706, 0.918, 0.282)
    mug(desk, 0.67, 0.915, 0.206)
    const map = canvas(720, 376, (c, w, h) => {
      rect(c, 0, 0, w, h, paper)
      for (let i = 0; i < w; i += 18) line(c, i, 0, i, h, '#373b2927')
      for (let j = 0; j < h; j += 18) line(c, 0, j, w, j, '#373b2927')
      c.strokeStyle = ink
      c.lineWidth = 4
      for (let [x, y, w, h] of [
        [154, 112, 402, 166],
        [306, 279, 94, 69],
        [305, 68, 118, 43],
        [338, 9, 51, 57],
        [193, 171, 115, 53],
        [463, 141, 62, 74],
      ])
        c.strokeRect(x, y, w, h)
      text(c, 'B–07', 47, 48, 37, '#61251f')
      text(c, '南', 350, 312, 26, ink, 'center')
      text(c, '隔音廊', 463, 41, 21, ink)
      text(c, '●', 349, 252, 21, '#982319')
      scuff(c, w, h, 1457)
      grit(c, w, h, 22)
    })
    print(desk, map, 0, 2.107, -0.544, 1.84, 0.964)
    for (let i = 0; i < 2; i++)
      print(desk, still(i ? 'lab' : 'film'), -1.216, 1.892 + i * 0.34, -0.541, 0.432, 0.284).rotation.z = i
        ? -0.063
        : 0.043
    fan(desk, -1.993, 2.644, -0.475, 0.361)
    box(desk, M.wood, 0, 0.741, 0.51, 1.46, 0.24, 0.032)
    fieldCard(desk, 'save', 0.383, 0.72, 0.536, 0.531)
    stencil(desk, '07', 1.588, 2.482, -0.536, 1.023, 0.755, '#8a3523')
    stool(p, -0.499, 6.594)
    this.solid(-0.499, 6.594, 0.391, 0.383, 0.557)
    for (let s of [-1, 1]) {
      const shelf = group(p, s * 2.85, 0, 6.673, -s * half)
      this.solid(s * 2.85, 6.68, 0.633, 2.822, 2.85)
      box(shelf, M.dark, 0, 1.417, -0.209, 2.86, 2.799, 0.156)
      for (let i of [-1, 1]) box(shelf, M.iron, 1.417 * i, 1.41, 0, 0.058, 2.822, 0.587)
      for (let i = 0; i < 6; i++) {
        box(shelf, M.iron, 0, 0.053 + i * 0.452, 0, 2.82, 0.038, 0.581)
        for (let j = 0; j < 19; j++) {
          const col = random.pick([M.wood, M.dark, M.iron, M.black, M.green, M.rust])
          const h = rnd(0.227, 0.397),
            x = (j - 9) * 0.146,
            y = i * 0.452 + 0.073
          box(shelf, col, x, y + h * 0.5, 0.04, 0.132, h, 0.358)
          box(shelf, M.ivory, x, y + h * 0.73, 0.222, 0.087, 0.093, 0.008)
          box(shelf, M.black, x, y + h * 0.72, 0.227, 0.049, 0.006, 0.004)
        }
      }
    }
    this.use('archive', 0.382, 1.228, 7.19, 0.575, '归档机 · 存档 / 补给')
  }
  lights(quality) {
    const g = this.scene
    this.fill = new T.HemisphereLight(0xb6d9e4, 0x918668, 0.27)
    g.add(this.fill)
    const fixed = (x, y, z, color, i, d, decay = 2) => {
      const l = point(g, x, y, z, color, i, d, decay)
      l.userData.base = i
      this.bulbs.push(l)
      return l
    }
    this.ceilingLight = fixed(-2.141, 2.884, -2.83, 0xa4edff, 12.4, 7.7)
    fixed(2.592, 2.96, 0.883, 0xc2e9f5, 12.16, 8.597)
    fixed(-2.544, 1.543, 0.402, 0xffb263, 2.967, 3.3)
    fixed(3.399, 2.193, -3.854, 0xffdfad, 3.87, 4.54)
    fixed(-4.417, 2.243, 0.613, 0x91d9ff, 5.77, 4.76)
    fixed(-0.653, 2.416, -12.626, 0x7ac5d6, 3.5, 5.13)
    fixed(0.793, 1.291, -14.473, 0xff4626, 1.48, 3.6)
    this.receiverLamp = fixed(5.226, 2.081, -1.817, 0xffba63, 3.884, 3.68)
    fixed(-4.917, 2.28, -6.437, 0x72e1ff, 4.23, 3.18)
    this.beacon = point(g, 0.215, 2.97, -4.821, 0xff641d, 3.26, 4.1)
    this.duty = point(g, 1.137, 1.74, 7.18, 0xffa952, 7.332, 5.697, 1.765)
    this.red = point(g, -2.083, 1.896, -8.092, 0xff3011, 1.696, 3.65)
    this.hall = point(g, 0.214, 2.077, -17.39, 0xff9034, 2.765, 4.521)
    blockPartitions(this)
    this.handLight = new HandLight(this, quality)
    this.flash = this.handLight.flash
    this.flame = this.handLight.flame
    this.flicker = new LightStyle('flicker_a', { hz: 4.5, smooth: true })
    this.motes = new Dust(188, 0.0032, 0xe5dbc9, 0.38)
    g.add(this.motes.mesh)
    this.sparks = new Dust(84, 0.011, 0xffb83e, 0.9, { maxDiameter: 0.021, seed: 377 })
    g.add(this.sparks.mesh)
    this.brownout = 1
    this.steam = []
    for (let i = 0; i < 12; i++) {
      const spr = haze(
        this.northLive,
        rnd(-1, 1),
        rnd(0.089, 0.351),
        rnd(-17.8, -10.74),
        rnd(1.23, 2.87),
        rnd(0.44, 0.88),
        '#c8a68e',
        0.095,
      )
      this.steam.push(spr)
    }
  }
  movingBounds(doorX, drawerX) {
    this.world.updateAABB(
      this.drawerBody,
      DRAWER.x - 0.075,
      drawerX + DRAWER.lip,
      DRAWER.z - DRAWER.halfWidth,
      DRAWER.z + DRAWER.halfWidth,
    )
    this.world.updateAABB(
      this.doorBody,
      Math.max(-1.38, doorX - SLIDE.halfWidth),
      doorX + SLIDE.halfWidth,
      SLIDE.depth - 0.098,
      SLIDE.depth + 0.094,
    )
  }
  canOccupy({ pose, progress }) {
    // Query the saved world, including partially open obstacles. This
    // synchronous probe leaves all live meshes and pick targets untouched.
    try {
      this.movingBounds(doorCenter(progress.door), drawerFront(progress.drawer))
      const height = (pose.crouch ? PLAYER.crouchEye : PLAYER.eye) + 0.13
      return !this.world.blocked(pose.x, 0, pose.z, PLAYER.radius - 0.0001, height, MASK_SOLID)
    } finally {
      this.movingBounds(this.live.door.position.x, this.live.drawer.position.x)
    }
  }
  sync(state, bag, interact) {
    const v = this.live,
      p = state.progress
    const enabled = (id, visible) => {
      interact.setEnabled(id, visible)
      if (v[id]) v[id].visible = visible
    }
    enabled('tape', !bag.has('tape'))
    enabled('core', !p.fuse && !bag.has('fuse') && !bag.has('core'))
    enabled('cap', p.drawer > 0.56 && !p.fuse && !bag.has('fuse') && !bag.has('cap'))
    interact.setEnabled('reel', !p.reel)
    v.fuses[1].visible = p.fuse
    v.led0.material = p.power ? M.mint : M.stop
    v.led1.material = p.fuse ? M.hot : M.black
    v.switch.rotation.x = state.blackout ? 0.39 : -0.39
    v.drawer.position.x = drawerFront(p.drawer)
    interact.get('drawer').use.x = v.drawer.position.x + 0.129
    interact.get('cap').use.x = v.drawer.position.x - 0.215
    const doorX = doorCenter(p.door)
    v.door.position.x = doorX
    this.movingBounds(doorX, v.drawer.position.x)
    const face = doorFace(this.camera.position.z)
    const spindle = interact.get('door').use,
      leaf = interact.get('passage').use
    spindle.x = doorX + face * SLIDE.wheel
    spindle.z = SLIDE.depth + face * 0.308
    spindle.enabled = spindle.x > -1.233
    leaf.z = SLIDE.depth + face * 0.141
    // Pick the visible part of the translating steel leaf, including the
    // gap stretching from the handwheel to the painted number.
    const aim = this.camera.getWorldDirection((this.aim ??= V()))
    const distance = Math.abs(aim.z) < 1e-6 ? -1 : (leaf.z - this.camera.position.z) / aim.z
    const minX = Math.max(-1.275, doorX - 1.471),
      maxX = Math.min(1.673, Math.max(-1.205, doorX + 1.5))
    leaf.x = clamp(this.camera.position.x + aim.x * distance, minX, maxX)
    leaf.y = clamp(this.camera.position.y + aim.y * distance, 0.61, 1.937)
    leaf.enabled = Number.isFinite(distance) && distance > 0
    v.key.visible = p.unlocked
    v.key.position.z = 0.155
    v.master.visible = !p.reel
    for (const { o, n } of v.markers) o.visible = n === p.hall
    v.print.material.opacity = p.photo ? 1 : 0.045
  }
  update(dt, t, game) {
    const { s, settings, bag, interact } = game,
      p = s.progress,
      kit = s.kit,
      cam = this.camera
    const v = this.live
    const far = cam.position.z < -5.55
    this.northWing.visible = this.northLive.visible =
      p.door > 0.001 || cam.position.z <= N + 0.02 || game.top === 'peek'
    this.sync(s, bag, interact)
    if (this.stationId !== game.demo) {
      this.stationId = game.demo
      for (const {
        userData: { card },
      } of this.cards)
        card.show(card.id === game.demo)
    }
    followShift(this.evidence, game, dt)
    // Return the desk to its recorded state for the flashback. The actual
    // inventory, puzzle graph and pick targets remain in the present.
    if (game.sequence.isPlaying && game.sequence.id === 'memory' && game.sequence.weight > 0.35)
      v.tape.visible = v.core.visible = true
    v.tapeShadow.visible = v.tape.visible
    v.coreShadow.visible = v.core.visible
    const footage = game.sequence.isPlaying && game.sequence.id === 'film'
    const focus = footage ? T.MathUtils.smoothstep(game.sequence.time, 3.93, 5.56) * game.sequence.weight : 0
    v.glass.opacity = 1 - 0.49 * focus
    v.boothGlow.visible = focus > 0.001
    v.boothGlow.material.opacity = 0.424 * focus
    if (footage) game.threat.replay(game.sequence.time)
    this.brownout = damp(this.brownout, s.blackout ? 0.019 : 1, 6, dt)
    const fade = settings.reducedFlash ? 1 : 0.96 + this.flicker.sample(t) * 0.04
    const lamp = this.brownout * fade
    this.breakerLamps.setPower((lamp - 0.019) / 0.981)
    this.scene.environmentIntensity = indirectLight(cam.position.z, lamp)
    for (const l of this.bulbs) l.intensity = lamp * l.userData.base
    this.receiverLamp.intensity *= p.power ? 1 : 0.317
    this.fill.intensity = (far ? 0.116 : 0.152 + 0.254 * this.brownout) + (kit.mode === 'scope' ? 0.58 : 0)
    this.beacon.color.setHex(p.power ? 0x61ffa3 : 0xff7620)
    this.beacon.intensity = p.power ? 2.17 : 4.762
    this.red.intensity = 1.493 + (game.develop || 0) * 1.758
    if (game.sound.meter(dt)) {
      v.trace(game.monitor ? game.sound.samples : null)
      v.radioTrace(game.top === 'radio' && p.power ? game.sound.samples : null)
    }
    const signal =
      game.top === 'radio' && p.power
        ? Math.min(1, game.sound.level * 0.91 + (game.board.tuned ? 0.22 : 0))
        : 0
    v.meter.rotation.z = damp(v.meter.rotation.z, 0.637 - signal * 1.39, signal > 0.37 ? 21 : 9, dt)
    this.live.timer.rotation.z = -tau * game.develop
    const hardware = game.device
    const offset = hardware.fuseOffset
    v.fuses[1].position.z = v.panel.position.z + 0.372 + 0.35 * offset
    v.fuses[1].rotation.y = offset * 0.585
    v.breakerHandle.rotation.x = 0.682 - 1.365 * hardware.lever(p.power)
    const extension = hardware.eject,
      carried = hardware.take
    v.tray.position.z = 0.25 + 0.169 * extension
    v.releasedKey.visible = extension > 0.024 && carried < 0.995
    v.releasedKey.position.set(
      -0.384 + 0.293 * carried,
      0.416 + Math.sin(Math.PI * carried) * 0.058 - 0.411 * carried,
      0.197 + 0.286 * extension + 0.467 * carried,
    )
    v.releasedKey.rotation.set(0.279 - carried * 0.594, 0.225 + carried * 0.674, -0.073 + carried * 0.52)
    v.radioLamp.material = !p.power ? M.black : game.board.tuned ? M.mint : M.stop
    this.live.tuner.position.x = 0.146 - 0.334 + (s.frequency - 88) * 0.0334
    this.live.knob.rotation.z = -(s.frequency - 88) * SIGNAL.dialRadians
    v.piano.forEach((k, i) => (k.rotation.x = damp(k.rotation.x, game.notesDown?.[i] > 0 ? 0.36 : 0, 29, dt)))
    v.wheels.forEach((o, i) => {
      const target = (Number(game.code?.[i] || 0) * tau) / 10
      const d = target - o.rotation.x
      o.rotation.x += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-23 * dt))
    })
    v.wheel.rotation.z = damp(
      v.wheel.rotation.z,
      (p.unlocked ? -1.172 : 0) + (game.wobble || 0) * Math.sin(t * 35) * 0.344,
      14.2,
      dt,
    )
    for (let i = 0; i < this.reels.length; i++)
      this.reels[i].rotation.z += dt * (game.monitor || game.sequence?.isPlaying ? 2.68 : 0.37)
    for (let i = 0; i < this.steam.length; i++) {
      const el = this.steam[i]
      el.position.x = 0.94 * Math.sin(0.26 * t + i)
      el.material.opacity = 0.049 + 0.022 * Math.sin(0.7 * t + i)
    }
    this.motes.drift(dt, cam)
    this.sparks.update(dt, 3.9, 0.55, cam)
    this.handLight.update(dt, t, game)
    // Reuse the idle handheld point light to backlight a dark-room glimpse.
    // A fixed light count keeps both GPU programs warm during the reveal.
    const apparition = game.threat.vision
    if (apparition && kit.mode === 'none' && !game.hidden) {
      const { x, z, t: age } = apparition
      const yaw = game.threat.model.root.rotation.y
      const easeIn = clamp(age / (settings.reducedFlash ? 0.47 : 0.25), 0, 1)
      const easeOut = clamp((1.74 - age) / 0.45, 0, 1)
      this.flame.color.setHex(0x9cd9db)
      this.flame.position.set(
        x - 0.59 * Math.sin(yaw) + 0.36 * Math.cos(yaw),
        1.753,
        z - 0.59 * Math.cos(yaw) - 0.36 * Math.sin(yaw),
      )
      this.flame.distance = 3.04
      this.flame.intensity = 1.26 * easeIn * easeOut
    } else this.flame.color.setHex(0xffac56)
    if (game.develop) v.print.material.opacity = 0.05 + 0.95 * game.develop
  }
}
