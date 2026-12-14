import * as T from 'three/webgpu'
import jadeURL from '../concepts/mat-jade.png'
import steelURL from '../concepts/mat-steel.png'
import enamelURL from '../concepts/mat-enamel.png'
import plasterURL from '../concepts/mat-plaster.png'
import floorURL from '../concepts/mat-floor.png'
import filmURL from '../concepts/03-chamber.png'
import labURL from '../concepts/01-lab.png'
import dutyURL from '../concepts/04-duty.png'
const bitmapSources = {
  tile: jadeURL,
  tin: steelURL,
  enamel: enamelURL,
  plaster: plasterURL,
  floor: floorURL,
  film: filmURL,
  lab: labURL,
  duty: dutyURL,
}
const bitmaps = {}
const promises = []
for (const [id, url] of Object.entries(bitmapSources)) {
  const image = new Image()
  image.src = url
  const tex = new T.Texture(image)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  bitmaps[id] = tex
  promises.push(
    image.decode().then(() => {
      tex.needsUpdate = true
    }),
  )
}
export const mediaReady = Promise.all(promises)
export const still = (id) => bitmaps[id]
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createRng } from 'web-fps-engine'

export const pi = Math.PI,
  half = pi * 0.5,
  tau = pi * 2
export const V = (...args) => new T.Vector3(...args)
export const random = createRng(19770117)
export const rnd = (a, b) => a + (b - a) * random()
export const ink = '#242722',
  paper = '#d6cba6',
  jade = '#274644',
  amber = '#db8536'
const faces = '"Microsoft YaHei","PingFang SC","Noto Sans SC",Arial,sans-serif'
export function canvas(w, h, fn) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  fn(ctx, w, h)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 4
  return t
}
export function text(c, s, x, y, px, color, align = 'left', weight = 700, font = faces) {
  c.font = weight + ' ' + px + 'px ' + font
  c.textAlign = align
  c.textBaseline = 'middle'
  c.fillStyle = color
  c.fillText(s, x, y)
}
export function rect(c, x, y, w, h, color) {
  c.fillStyle = color
  c.fillRect(x, y, w, h)
}
export function line(c, x, y, x2, y2, color, w = 1) {
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(x2, y2)
  c.strokeStyle = color
  c.lineWidth = w
  c.stroke()
}
// Scan the paper in linear runs from a reusable stochastic strip. A different
// offset on each row avoids visible repetition without 3 RNG calls per pixel.
const paperGrain = (() => {
  const rng = createRng(90392)
  return Float32Array.from({ length: 65536 }, () => rng() + rng() + rng() - 1.5)
})()
export function grit(c, w, h, power = 25, seed = 17) {
  const r = createRng(seed)
  const image = c.getImageData(0, 0, w, h)
  const d = image.data
  let i = 0
  for (let y = 0; y < h; y++) {
    const offset = (r() * 65536) | 0
    for (let x = 0; x < w; x++, i += 4) {
      const g = paperGrain[(x + offset) & 65535] * power
      d[i] += g
      d[i + 1] += g
      d[i + 2] += g
    }
  }
  c.putImageData(image, 0, 0)
}
function stain(c, w, h, n, alpha = 0.18) {
  for (let i = 0; i < n; i++) {
    const x = rnd(0, w),
      y = rnd(0, h),
      r = rnd(3, 90)
    const gr = c.createRadialGradient(x, y, 0, x, y, r)
    gr.addColorStop(0, 'rgba(37,25,12,' + rnd(0, alpha) + ')')
    gr.addColorStop(1, 'rgba(42,29,14,0)')
    rect(c, x - r, y - r, r * 2, r * 2, gr)
  }
}
export function scuff(c, w, h, n = 300) {
  for (let i = 0; i < n; i++) {
    const x = random() * w,
      y = random() * h
    line(c, x, y, x + rnd(-5, 7), y + rnd(-4, 2), random() < 0.43 ? '#efdfb843' : '#100d0b45', rnd(0.5, 2))
  }
}
function surface(type) {
  if (bitmaps[type]) return bitmaps[type]
  const t = canvas(512, 512, (c, w, h) => {
    rect(c, 0, 0, w, h, '#d3d2c8')
    if (type === 'tile' || type === 'floor') {
      const s = type === 'tile' ? 64 : 128
      rect(c, 0, 0, w, h, '#514f4a')
      for (let x = 0; x < w; x += s)
        for (let y = 0; y < h; y += s) {
          const b = rnd(68, 87)
          rect(c, x + 1, y + 1, s - 2, s - 2, 'hsl(50 6% ' + b + '%)')
          line(c, x + 1, y + 2, x + s - 2, y + 2, '#f9f4db99', 1.7)
          line(c, x + s - 2, y + 1, x + s - 2, y + s - 1, '#241f1b55', 1.6)
          if (random() < 0.17) {
            let a = x,
              b = y + rnd(0, s)
            for (let i = 0; i < 7; i++) {
              let z = a + rnd(0, s / 6),
                k = b + rnd(-s / 5, s / 5)
              line(c, a, b, z, k, '#544b3e8a', rnd(0.3, 1.5))
              a = z
              b = k
            }
          }
        }
    } else if (type === 'wood') {
      for (let y = 0; y < h; y++) {
        const l = rnd(49, 79) + Math.sin(y * 0.3) * 4
        c.strokeStyle = 'hsl(33 30% ' + l + '%)'
        c.beginPath()
        for (let x = 0; x <= w; x += 8)
          c.lineTo(x, y + Math.sin(x * 0.02 + y * 0.007) * 1.5 + Math.sin(x * 0.05) * 0.8)
        c.stroke()
      }
      for (let y = 0; y < h; y += 86) line(c, 0, y, w, y, '#443021d8', 3)
    } else if (type === 'plaster') {
      for (let j = 0; j < 85; j++) {
        const x = rnd(0, w),
          y = rnd(0, 440)
        line(c, x, y, x + rnd(-2, 2), y + rnd(20, 150), '#67543c1c', rnd(1, 13))
      }
      for (let j = 0; j < 6; j++) {
        let x = rnd(0, w),
          y = rnd(0, h)
        for (let i = 0; i < 16; i++) {
          const a = x + rnd(-8, 9),
            b = y + rnd(-3, 11)
          line(c, x, y, a, b, '#443a2a80', rnd(0.1, 1.2))
          x = a
          y = b
        }
      }
    } else if (type === 'mesh') {
      rect(c, 0, 0, w, h, '#373c3a')
      for (let y = 0; y < h; y += 16)
        for (let x = 0; x < w; x += 8) {
          rect(c, x, y, 6, 12, '#a5aaa3')
          rect(c, x, y, 1, 12, '#f3f5f1')
        }
    } else if (type === 'foam') {
      for (let y = 0; y < h; y += 64)
        for (let x = 0; x < w; x += 64) {
          c.save()
          c.translate(x + 32, y + 32)
          if (((x + y) / 64) % 2) c.rotate(half)
          rect(c, -32, -32, 64, 64, '#363736')
          for (let j = -32; j < 32; j += 16) {
            const g = c.createLinearGradient(j, 0, j + 16, 0)
            g.addColorStop(0, '#272d2b')
            g.addColorStop(0.36, '#f2efe0')
            g.addColorStop(1, '#4e5452')
            rect(c, j, -31, 16, 62, g)
          }
          c.restore()
        }
    } else if (type === 'hazard') {
      rect(c, 0, 0, w, h, '#d99a31')
      for (let x = -512; x < 512; x += 128) line(c, x, 0, x + 512, 512, '#171d1e', 44)
    }
    stain(c, w, h, type === 'plaster' ? 180 : 85)
    scuff(c, w, h, 1200)
    grit(c, w, h, type === 'plaster' ? 47 : 27)
  })
  t.wrapS = t.wrapT = T.RepeatWrapping
  return t
}

const maps = new Map(),
  mats = new Map()
export function material(color, rough = 0.65, metal = 0.08, type = '') {
  const key = [color, rough, metal, type].join('/')
  if (mats.has(key)) return mats.get(key)
  let map
  if (type) {
    if (!maps.has(type)) maps.set(type, surface(type))
    map = maps.get(type)
  }
  const m = new T.MeshStandardMaterial({ color, metalness: metal, roughness: rough, map: map || null })
  if (type === 'tin') {
    m.color.multiplyScalar(2.05)
    m.bumpMap = map
    m.bumpScale = 0.006
  }
  if (type === 'enamel') {
    m.bumpMap = map
    m.bumpScale = 0.0049
  }
  if (type === 'tile' || type === 'floor' || type === 'plaster' || type === 'wood') {
    m.bumpMap = map
    m.bumpScale = type === 'plaster' ? 0.009 : 0.017
    if (type === 'wood') m.roughnessMap = map
  }
  // Preserve the colour texture while skipping derivative bump samples on mobile.
  if (/Android/i.test(globalThis.navigator?.userAgent || '')) m.bumpMap = null
  mats.set(key, m)
  return m
}
export const basic = (color, intensity = 1) =>
  new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(intensity) })
export const resolve = (m) => (m?.isMaterial ? m : material(m))
export function group(parent, x = 0, y = 0, z = 0, yaw = 0) {
  const o = new T.Group()
  o.position.set(x, y, z)
  o.rotation.y = yaw
  parent?.add(o)
  return o
}
export function mesh(p, g, m, x = 0, y = 0, z = 0) {
  const o = new T.Mesh(g, resolve(m))
  o.position.set(x, y, z)
  p?.add(o)
  return o
}
const unit = new T.BoxGeometry(),
  flat = new T.PlaneGeometry(1, 1),
  ball = new T.SphereGeometry(1, 14, 10)
export function box(p, m, x, y, z, w, h, d, r = 0) {
  if (r)
    return mesh(p, new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w * 0.49, h * 0.49, d * 0.49)), m, x, y, z)
  const o = mesh(p, unit, m, x, y, z)
  o.scale.set(w, h, d)
  return o
}
export function sphere(p, m, x, y, z, w, h = w, d = w) {
  const o = mesh(p, ball, m, x, y, z)
  o.scale.set(w, h, d)
  return o
}
export function cyl(p, m, x, y, z, r, h, axis = 'y', r2 = r, n = 18) {
  const o = mesh(p, new T.CylinderGeometry(r, r2, h, n), m, x, y, z)
  if (axis === 'z') o.rotation.x = half
  if (axis === 'x') o.rotation.z = -half
  return o
}
export function ring(p, m, x, y, z, r, t, axis = 'z', n = 28) {
  const o = mesh(p, new T.TorusGeometry(r, t, 7, n), m, x, y, z)
  if (axis === 'x') o.rotation.y = half
  if (axis === 'y') o.rotation.x = half
  return o
}
export function tube(p, m, pts, r, n = 24) {
  return mesh(p, new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((v) => V(...v))), n, r, 6, false), m)
}
export function plane(p, m, x, y, z, w, h, yaw = 0, rx = 0) {
  const o = mesh(p, flat, m, x, y, z)
  o.scale.set(w, h, 1)
  o.rotation.set(rx, yaw, 0, 'YXZ')
  return o
}
export function tile(p, m, x, y, z, w, h, yaw = 0, rx = 0, scale = 2.4) {
  const g = new T.PlaneGeometry(w, h)
  const a = g.attributes.uv
  for (let i = 0; i < a.count; i++) a.setXY(i, (a.getX(i) * w) / scale, (a.getY(i) * h) / scale)
  const o = mesh(p, g, m, x, y, z)
  o.rotation.set(rx, yaw, 0, 'YXZ')
  return o
}
export function mapped(t, lit = true, glow = 0, trans = false) {
  return lit
    ? new T.MeshStandardMaterial({
        map: t,
        roughness: 0.67,
        emissiveMap: glow ? t : null,
        emissive: glow ? 0xffffff : 0,
        emissiveIntensity: glow,
        transparent: trans,
      })
    : new T.MeshBasicMaterial({ map: t, transparent: trans })
}
export function print(p, t, x, y, z, w, h, yaw = 0, rx = 0, glow = 0.085, transparent = false) {
  return plane(p, mapped(t, glow !== -1, glow, transparent), x, y, z, w, h, yaw, rx)
}
export function sign(p, title, sub, x, y, z, w, h, options = {}) {
  const { bg = jade, fg = paper, accent = '', glow = 0.18, angle = 0 } = options
  const t = canvas(768, Math.max(112, Math.round((768 * h) / w)), (c, W, H) => {
    rect(c, 0, 0, W, H, bg)
    if (accent) rect(c, 0, 0, 23, H, accent)
    c.strokeStyle = fg
    c.lineWidth = 2
    c.strokeRect(11, 11, W - 22, H - 22)
    for (const x of [25, W - 25])
      for (const y of [24, H - 24]) {
        c.fillStyle = '#151915cf'
        c.beginPath()
        c.arc(x, y, 5, 0, tau)
        c.fill()
      }
    const font = Math.min(H * (sub ? 0.405 : 0.61), 675 / title.length)
    text(c, title, W / 2, H * (sub ? 0.37 : 0.5), font, fg, 'center', 800)
    if (sub) text(c, sub, W / 2, H * 0.749, Math.min(H * 0.192, 1035 / sub.length), fg, 'center', 500)
    stain(c, W, H, 20)
    scuff(c, W, H, 180)
    grit(c, W, H, 16)
  })
  const o = print(p, t, x, y, z, w, h, 0, 0, glow)
  o.rotation.z = angle
  return o
}
let blob
export function shadow(p, x, y, z, w, d, opacity = 0.72) {
  if (!blob)
    blob = canvas(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      g.addColorStop(0, '#000')
      g.addColorStop(0.45, '#000b')
      g.addColorStop(1, '#0000')
      rect(c, 0, 0, 128, 128, g)
    })
  const m = new T.MeshBasicMaterial({
    map: blob,
    color: 0x040606,
    transparent: true,
    opacity,
    depthWrite: false,
  })
  return plane(p, m, x, y, z, w, d, 0, -half)
}
let soft
export function haze(p, x, y, z, w, h, color, a = 0.22, add = true) {
  if (!soft)
    soft = canvas(128, 128, (c) => {
      let g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      for (const [at, al] of [
        [0, 1],
        [0.13, 0.71],
        [0.37, 0.26],
        [0.75, 0.047],
        [1, 0],
      ])
        g.addColorStop(at, 'rgba(255,255,255,' + al + ')')
      rect(c, 0, 0, 128, 128, g)
    })
  const s = new T.Sprite(
    new T.SpriteMaterial({
      map: soft,
      color,
      opacity: a,
      transparent: true,
      depthWrite: false,
      blending: add ? T.AdditiveBlending : T.NormalBlending,
    }),
  )
  s.scale.set(w, h, 1)
  s.position.set(x, y, z)
  p.add(s)
  return s
}
// Batch static subtrees by material, keeping movable doors, hands and gauges free.
export function batch(root) {
  root.updateWorldMatrix(true, true)
  const inv = root.matrixWorld.clone().invert(),
    groups = new Map()
  function collect(o) {
    if (o !== root && o.userData.live) return
    if (o.isMesh && !o.material.transparent) {
      const m = o.material
      if (!groups.has(m)) groups.set(m, [])
      groups.get(m).push(o)
    }
    for (const child of o.children) collect(child)
  }
  collect(root)
  for (const [m, objs] of groups) {
    if (objs.length < 2) continue
    const gs = objs.map((o) => {
      // Keep indexed cylinders, boxes and tubing indexed. Only rounded
      // pieces created without an index need a sequential buffer.
      const g = o.geometry.clone()
      if (!g.index) {
        const n = g.attributes.position.count
        const index = n > 65535 ? new Uint32Array(n) : new Uint16Array(n)
        for (let j = 0; j < n; j++) index[j] = j
        g.setIndex(new T.BufferAttribute(index, 1))
      }
      g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld))
      return g
    })
    const g = mergeGeometries(gs)
    if (!g) continue
    objs.forEach((o) => o.removeFromParent())
    const o = mesh(root, g, m)
    o.castShadow = true
    o.receiveShadow = true
  }
}
export const M = {
  black: material(0x141c1c, 0.72, 0.23),
  iron: material(0x485052, 0.48, 0.5, 'tin'),
  silver: material(0xc6cac1, 0.32, 0.62, 'tin'),
  rust: material(0x985332, 0.71, 0.38, 'tin'),
  brass: material(0xbc883e, 0.43, 0.58, 'tin'),
  rubber: material(0x161b18, 0.95),
  ivory: material(0xd4cfb0, 0.59, 0.14, 'tin'),
  green: material(0x48736d, 0.56, 0.26, 'tin'),
  dark: material(0x293c3a, 0.61, 0.34, 'tin'),
  red: material(0xb53922, 0.46, 0.29, 'tin'),
  enamel: material(0xe7e9e5, 0.464, 0.381, 'enamel'),
  ochre: material(0xe49226, 0.52, 0.22, 'tin'),
  wood: material(0x997150, 0.62, 0.03, 'wood'),
  paint: material(0xe7e9dc, 0.82, 0.02, 'plaster'),
  wall: material(0xbedfe2, 0.32, 0.05, 'tile'),
  ground: material(0xe3e8e6, 0.27, 0.14, 'floor'),
  ceiling: material(0x838778, 0.88, 0.03, 'plaster'),
  grate: material(0x636f6e, 0.57, 0.28, 'mesh'),
  foam: material(0x48524d, 0.98, 0.01, 'foam'),
  hazard: material(0xfce4be, 0.71, 0.05, 'hazard'),
  hot: basic('#ffab54', 2.45),
  mint: basic('#8be9b2', 1.65),
  cold: basic('#adf5f2', 2),
  bulb: basic('#ffe4ad', 3.4),
  stop: basic('#ff5032', 1.9),
}
