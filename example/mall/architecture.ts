import { Mall, Room, OCCLUDER, SOLID, WALL, type Lift } from './layout'
import { TILE } from './materials'
import { STOREY } from './reference'

function deck(mall: Mall, level: number) {
  const r = mall.root.local(0, level * STOREY, 0),
    m = mall.m
  const x = level > 0 ? 86 : level === -1 ? 90 : 100
  const z = level > 0 ? 56 : level === -1 ? 60 : 75
  const tile = level < -1 ? m.asphalt : level === -1 ? m.stone : m.marble
  function slab(x0: number, x1: number, z0: number, z1: number) {
    const id = r.box(tile, (x0 + x1) / 2, -0.22, (z0 + z1) / 2, x1 - x0, 0.44, z1 - z0, 16)
    mall.floorArea += (x1 - x0) * (z1 - z0)
    // Mark soffits separately so the ceiling can carry indirect light without the tile joints.
    if (level > -2)
      r.box(level === -1 ? m.concrete : m.plaster, (x0 + x1) / 2, -0.485, (z0 + z1) / 2, x1 - x0, 0.09, z1 - z0)
    return id
  }
  slab(-x, x, -z, -18)
  slab(-x, x, 18, z)
  slab(-x, -44, -18, 18)
  slab(44, x, -18, 18)
  if (level <= 0) slab(-30, 30, -18, 18)
  for (const side of [-1, 1]) {
    const rect = (lo: number, hi: number, a: number, b: number) => slab(side < 0 ? -hi : lo, side < 0 ? -lo : hi, a, b)
    rect(30, 36, -18, -6)
    rect(30, 36, 6, 18)
    if (level <= 0) {
      if (level === -2) rect(30, 36, -6, 6)
      rect(36, 40.5, -18, 18)
      rect(40.5, 44, -18, -6)
      rect(40.5, 44, 6, 18)
    }
    r.box(level < 0 ? m.concrete : m.stone, side * (x - 0.2), 2.8, 0, 0.4, 5.6, 2 * z, OCCLUDER)
    r.box(level < 0 ? m.concrete : m.stone, 0, 2.8, side * (z - 0.2), 2 * x, 5.6, 0.4, OCCLUDER)
  }
  if (level > 0) {
    for (const side of [-1, 1]) {
      // The four notches are actual landings, with aligned openings in the rail.
      const rim = r.local(0, 0, 18 * side, side > 0 ? 0 : Math.PI)
      rail(rim, 0, 60, true)
      for (const sign of [-1, 1]) {
        rail(rim, 40 * sign, 8, true)
        for (const x of [30, 36]) rail(rim.local(x * sign, 0, -6, Math.PI / 2), 0, 12, true)
      }
      const end = r.local(side * 44, 0, 0, (side * Math.PI) / 2)
      for (const sign of [-1, 1]) rail(end, sign * 12, 12, true)
    }
  } else if (level >= -1) {
    for (const x of [-36, -30, 30, 36]) rail(r.local(x, 0, 0, Math.PI / 2), 0, 12, false)
  }
  if (level === 4) {
    for (const side of [-1, 1]) {
      r.box(m.plaster, 0, 5.57, side * 37, 172, 0.45, 38, 16)
      r.box(m.plaster, side * 65, 5.57, 0, 42, 0.45, 36, 16)
    }
  }
  if (level >= 0) {
    for (const side of [-1, 1]) {
      const walk = r.local(0, 0, side * 22.7, side < 0 ? 0 : Math.PI)
      for (const z of [-3.45, -3.22, 3.4]) walk.box(z < -3.3 ? m.brass : m.ink, 0, 0.006, z, 124, 0.012, 0.09)
      for (let i = -4; i <= 4; i++) {
        const x = i * 14
        walk.box(m.wood, x, 5.18, 0, 13.95, 0.24, 0.9)
        for (const z of [-0.5, 0.5]) walk.box(m.white, x, 5.02, z, 13.92, 0.06, 0.08)
        for (const off of [-4, 0, 4]) walk.obj(mall.g.tube, m.white, x + off, 5, 0, 0.48, 0.08, 0.48)
        walk.light(x, 4.9, 0, 0xffe4bc, 11, 16, 0.33)
        if ((i & 1) !== 0) {
          const column = walk.local(x + 6.6, 0, -2.6)
          column.obj(mall.g.tube, m.stone, 0, 2.73, 0, 0.83, 5.46, 0.83)
          column.block(0, 2.73, 0, 0.84, 5.46, 0.84)
          for (const y of [0.2, 4.7, 5.12]) column.obj(mall.g.tube, m.brass, 0, y, 0, 0.91, 0.1, 0.91)
          column.obj(mall.g.tube, m.walnut, 0, 0.46, 0, 0.87, 0.87, 0.87)
          column.sign(TILE.floor + level + 2, 0, 2.3, 0.48, 0.8, 0.34)
        }
      }
      for (const z of [-12, 12]) {
        const hall = r.local(55 * side, 0, z, (side * Math.PI) / 2)
        for (const offset of [-3, 3]) hall.box(m.white, offset, 5.18, 0, 0.18, 0.06, 12)
        hall.light(0, 5, 0, 0xfce6c8, 12, 13)
      }
      const signs = r.local(50 * side, 0, 0, (-side * Math.PI) / 2)
      signs.sign(TILE.directory, 0, 4.01, 0, 5.5, 1.3)
      for (const s of [-1, 1]) signs.box(m.brass, s * 2.36, 4.97, 0, 0.05, 0.85, 0.05)
    }
  }
}

function rail(r: Room, x: number, length: number, trim: boolean) {
  const m = r.m
  r.box(m.glass, x, 0.62, 0, length, 1.07, 0.056, SOLID)
  r.box(m.charcoal, x, 0.09, 0, length, 0.18, 0.2)
  r.box(m.brass, x, 1.18, 0, length, 0.07, 0.1)
  for (let i = 0; i <= length / 2; i++)
    r.box(m.silver, x - length / 2 + i * 2, 0.67, 0, 0.052, 1.02, 0.086, 0, 0, 0, 65)
  if (trim) {
    r.box(m.walnut, x, -0.37, 0, length, 0.73, 0.33)
    r.box(m.amber, x, -0.08, 0, length, 0.072, 0.36)
    r.box(m.brass, x, -0.65, 0, length, 0.065, 0.36)
    r.box(m.white, x, -0.76, 0, length, 0.04, 0.29)
    for (let i = 0; i < length; i += 0.5)
      r.box(m.wood, x - length / 2 + i + 0.1, -0.37, 0, 0.095, 0.42, 0.36, 0, 0, 0, 48)
  }
}

function transport(mall: Mall) {
  const r = mall.root,
    m = mall.m
  for (const side of [1, -1]) {
    const x = side * 42.23
    for (const z of [0, -4, 4]) {
      const cab: Lift = { x, z, parts: [], left: -1, right: -1 }
      const room = r.local(x, 0, z, (side * Math.PI) / 2)
      const panel = (mat: number, dx: number, y: number, dz: number, w: number, h: number, d: number) => {
        const id = room.box(mat, dx, y, dz, w, h, d)
        cab.parts.push([id, y])
        mall.scene.mobile.push(id)
        return id
      }
      panel(m.ink, 0, -0.135, 0, 3.7, 0.27, 3.5)
      panel(m.walnut, 0, 3.26, 0, 3.7, 0.24, 3.5)
      panel(m.white, 0, 3.1, 0, 2.84, 0.08, 2.82)
      panel(m.glass, 0, 1.58, -1.68, 3.58, 3.16, 0.08)
      for (const s of [-1, 1]) {
        panel(m.glass, 1.81 * s, 1.59, 0, 0.068, 3.18, 3.4)
        panel(m.brass, 1.81 * s, 1.07, 0, 0.09, 0.065, 3.4)
        for (const t of [-1, 1]) panel(m.brass, 1.79 * s, 1.6, 1.66 * t, 0.1, 3.2, 0.1)
        room.box(m.charcoal, 1.93 * s, 8, 0, 0.13, 40, 0.16, WALL)
        room.box(m.amber, 1.93 * s, 8, -1.7, 0.068, 40, 0.08)
      }
      panel(m.brass, 0, 1.07, -1.68, 3.6, 0.065, 0.12)
      cab.left = panel(m.smoked, -0.9, 1.6, 1.67, 1.8, 3.2, 0.065)
      cab.right = panel(m.smoked, 0.9, 1.6, 1.67, 1.8, 3.2, 0.065)
      room.block(0, 8, -1.7, 3.8, 40, 0.1, SOLID)
      for (const s of [-1, 1]) room.block(1.92 * s, 8, 0, 0.06, 40, 3.5, SOLID)
      for (let l = -2; l <= 4; l++) {
        const landing = room.local(0, l * STOREY, 1.81)
        landing.sign(TILE.floor + l + 2, 0, 3.94, 0.05, 3, 0.75)
        for (const s of [-1, 1]) landing.box(m.brass, s * 1.86, 1.92, 0, 0.11, 3.84, 0.16, WALL)
        landing.box(m.safety, 1.71, 1.2, 0.05, 0.12, 0.33, 0.11)
      }
      mall.lifts.push(cab)
    }
    for (let l = -2; l < 4; l++) {
      const base = l * STOREY
      for (const lane of [-1, 1]) {
        const ex = side * 33 + lane * 1.4,
          speed = lane * 0.92
        const steps: number[] = []
        const stairs = r.local(ex, base, 0)
        for (let i = 0; i < 32; i++) {
          const id = stairs.box(m.charcoal, 0, (i * 6) / 32 - 0.105, (i * 12) / 32 - 6, 2.44, 0.215, 0.386)
          steps.push(id)
          mall.scene.mobile.push(id)
        }
        const incline = -Math.atan(0.5),
          len = Math.sqrt(180)
        const beam = (mat: number, dx: number, y: number, w: number, h: number) =>
          stairs.obj(mall.scene.bank.box, mat, dx, y, 0, w, h, len, 0, 0, 0, 1, incline)
        beam(m.silver, 0, 2.52, 2.67, 0.48)
        for (const sign of [-1, 1]) {
          beam(m.ink, sign * 1.27, 2.91, 0.15, 0.51)
          beam(m.amber, sign * 1.21, 3.07, 0.035, 0.048)
          stairs.obj(mall.scene.bank.glass, m.glass, sign * 1.29, 3.51, 0, 0.055, 1.02, len, 0, 0, 0, 1, incline)
          beam(m.rubber, sign * 1.29, 4.02, 0.115, 0.104)
        }
        mall.escalators.push({ x: ex, base, speed, steps })
      }
    }
  }
}

export function planter(r: Room, x: number, z: number, size = 1) {
  const g = r.g,
    m = r.m
  r.obj(g.pot, m.ceramic, x, 0.39 * size, z, size, 0.78 * size, size)
  r.block(x, 0.4 * size, z, size * 0.84, 0.8 * size, size * 0.84, SOLID)
  r.obj(g.rim, m.brass, x, 0.74 * size, z, size, 0.09 * size, size)
  r.obj(g.tube, m.walnut, x, 0.78 * size, z, size * 0.89, 0.023, size * 0.89)
  for (let j = 0; j < 15; j++) {
    const a = j * 2.4,
      b = Math.sin(13 * j + 2) * 0.23
    r.obj(
      r.mall.scene.bank.card,
      j % 3 ? m.leaf : m.darkLeaf,
      x + Math.sin(a) * (0.33 + b) * size,
      (1.27 - b) * size,
      z + Math.cos(a) * (0.33 + b) * size,
      0.68 * size,
      (1.4 - b * 2) * size,
      0.01,
      a,
      TILE.leaf,
      48,
      1,
      0.48 + b * 1.7,
    )
  }
}

function atrium(mall: Mall) {
  const r = mall.root,
    m = r.m,
    g = r.g
  mall.scene.skylight = { center: [0, 32, 0], floor: 0, halfSize: [44, 18], spacing: [4, 2], slope: [0.33, 0.14] }
  // A barrel-vaulted glazed roof with ribs, purlins and diagonal tie rods.
  const vault = (z: number) => 29.85 + 4.9 * (1 - (z / 18) ** 2)
  for (let z = -18; z < 18; z += 2) {
    const rise = vault(z + 2) - vault(z),
      y = (vault(z) + vault(z + 2)) / 2
    const slope = -Math.atan2(rise, 2)
    r.obj(mall.scene.bank.box, m.sun, 0, y, z + 1, 88, 0.23, Math.hypot(2, rise) + 0.02, 0, 0, 0, 1, slope)
    r.box(m.charcoal, 0, vault(z) - 0.17, z, 88, 0.25, 0.11)
    for (let i = -44; i <= 44; i += 4) {
      r.obj(
        mall.scene.bank.box,
        i % 8 === 0 ? m.wood : m.stone,
        i,
        y - 0.39,
        z + 1,
        i % 8 === 0 ? 0.36 : 0.15,
        0.64,
        Math.hypot(2, rise) + 0.12,
        0,
        0,
        0,
        1,
        slope,
      )
    }
  }
  for (const sign of [-1, 1]) {
    r.box(m.stone, 44 * sign, 32.1, 0, 0.45, 5.1, 36)
    r.box(m.amber, 0, 29.19, 18 * sign, 88, 0.13, 0.24)
    for (let x = -40; x <= 40; x += 8) {
      r.obj(mall.scene.bank.box, m.brass, x, 29.9, sign * 9.4, 0.09, 0.09, 19.3, 0, 0, 0, 1, sign * 0.22)
      r.box(m.walnut, x, 27.97, sign * 17.9, 0.58, 3.9, 0.58)
    }
  }
  // Nested reflecting pool. The hanging brass mobile is visible from all five galleries.
  r.obj(g.tube, m.ink, 0, 0.25, 0, 13, 0.5, 9)
  r.obj(g.rim, m.brass, 0, 0.58, 0, 13.06, 0.24, 9.06)
  r.obj(g.tube, m.pool, 0, 0.55, 0, 12.08, 0.078, 8.4)
  r.block(0, 0.29, 0, 12.4, 0.65, 8.38, SOLID)
  for (let i = 0; i < 7; i++) {
    const rad = 5.5 + Math.sin(i * 0.9) * 2.5
    r.obj(g.loop, i % 2 ? m.brass : m.amber, 0, 5 + i * 3.33, 0, rad * 2, 0.17, rad * 2, i * 0.7, 0, 0, 1, 0.34, -0.22)
  }
  for (let i = 0; i < 168; i++) {
    const a = i * 2.39996,
      radius = 1 + 5.3 * Math.sqrt(i / 168)
    const x = radius * Math.sin(a),
      z = radius * Math.cos(a),
      y = 4.5 + (19.35 * i) / 168 + Math.sin(a * 3) * 1.36
    const size = 0.27 + 0.29 * (0.5 + Math.cos(a * 1.4) * 0.5)
    const id = r.obj(g.globe, [m.brass, m.rose, m.amber, m.jade, m.white][i % 5], x, y, z, size, size * 1.27, size)
    mall.animations.push(id)
    mall.scene.mobile.push(id)
    if (i % 4 === 0) r.box(m.brass, x, (33 + y) / 2, z, 0.014, 33 - y, 0.014, 0, 0, 0, 42)
  }
  for (const side of [-1, 1]) {
    for (const x of [-24, -12, 12, 24]) {
      const banner = r.local(x, 0, side * 14.8, side < 0 ? 0 : Math.PI)
      banner.box(m.brass, 0, 23.8, 0, 3.34, 0.15, 0.15)
      for (const k of [-1, 1]) banner.box(m.brass, 1.27 * k, 26.75, 0, 0.036, 5.96, 0.04)
      banner.plate(m.poster, 0, 20.56, 0, 3.08, 6.16, TILE.banner + (((x + 24) / 12 + (side + 1) * 3) % 12))
      banner.plate(m.poster, 0, 20.56, -0.018, 3.08, 6.16, TILE.banner + 3, Math.PI)
    }
    for (const x of [-22, -12, 12, 22]) {
      planter(r, x, side * 8.5, 1.84)
      const bench = r.local(x, 0, side * 10.2)
      bench.box(m.walnut, 0, 0.37, 0, 4.8, 0.38, 0.86, SOLID)
      for (let j = -2; j <= 2; j++) bench.box(m.wood, 0, 0.6, 0.16 * j, 4.83, 0.1, 0.144)
      for (const k of [-1, 1]) bench.box(m.brass, 1.85 * k, 0.21, 0, 0.1, 0.42, 0.97)
    }
    for (const x of [-24, -12, 0, 12, 24]) r.light(x, 11, side * 6, 0xffddad, 22, 32)
  }
  for (let i = 0; i < 26; i++)
    r.obj(
      mall.scene.bank.card,
      m.grime,
      Math.sin(46 * i) * 28,
      0.017,
      Math.cos(11 * i) * 16,
      1.8,
      0.92,
      0.001,
      i,
      TILE.stain,
      36,
      1,
      -Math.PI / 2,
    )
}

export function buildArchitecture(mall: Mall) {
  for (let level = -2; level <= 4; level++) deck(mall, level)
  transport(mall)
  atrium(mall)
}
