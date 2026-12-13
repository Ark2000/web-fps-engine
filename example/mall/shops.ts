import { createRng } from '../../src/core/rng'
import { Mall, Room, OCCLUDER, WALL, SOLID, type Shop } from './layout'
import { planter } from './architecture'
import { TILE } from './materials'
import { SEED, STOREY } from './reference'

export function mannequin(r: Room, coat: number, style: number, movable = false) {
  const m = r.m,
    g = r.g
  if (!movable) r.obj(g.tube, m.silver, 0, 0.05, 0, 0.67, 0.1, 0.67)
  r.obj(g.globe, m.porcelain, 0, 1.85, 0, 0.218, 0.29, 0.25)
  r.obj(g.tube, m.porcelain, 0, 1.68, 0, 0.11, 0.18, 0.11)
  r.obj(g.torso, coat, 0, 1.38, 0, 0.46, 0.61, 0.26)
  if (style % 2) r.obj(g.skirt, coat, 0, 0.92, 0, 0.59, 0.49, 0.42)
  for (const side of [-1, 1]) {
    r.obj(
      g.tube,
      style % 2 ? m.porcelain : m.fabric,
      side * 0.11,
      0.61,
      side * 0.06,
      0.14,
      0.96,
      0.144,
      0,
      0,
      48,
      1,
      -side * 0.13,
    )
    r.obj(g.seat, m.rubber, side * 0.11, 0.154, side * 0.1 + 0.05, 0.15, 0.14, 0.29, 0, 0, 48)
    r.obj(g.tube, coat, side * 0.25, 1.42, 0, 0.138, 0.34, 0.14, 0, 0, 48, 1, 0, side * 0.23)
    r.obj(g.tube, m.porcelain, side * 0.3, 1.07, 0.052, 0.086, 0.44, 0.088, 0, 0, 48, 1, -0.24, side * 0.064)
  }
  if (!movable) r.block(0, 1, 0, 0.63, 2, 0.48, SOLID)
}

function dressShop(r: Room, index: number, width: number) {
  const m = r.m
  for (const s of [-1, 1]) {
    const display = r.local(s * width * 0.29, 0, -1.55)
    display.obj(r.g.seat, m.stone, 0, 0.16, 0, 4, 0.32, 2.2)
    display.block(0, 0.19, 0, 3.95, 0.38, 2.2, SOLID)
    for (const k of [-1, 1]) {
      const color = m.palette[(index * 7 + 5 * s + 3 * k + 16) % 48]
      mannequin(display.local(0.78 * k, 0.32, 0.12 * k, s * 0.34), color, index + k + (s + 1) / 2)
    }
    display.box(m.smoked, 0, 2, -1.24, 3, 3.96, 0.056, SOLID)
    display.box(m.brass, 0, 3.98, -1.24, 3.12, 0.072, 0.09)
    display.box(m.mirror, s * 1.87, 1.9, -2, 1.45, 3.7, 0.16, SOLID, -s * 0.35)
    display.box(m.white, s * 1.87, 3.82, -1.99, 1.54, 0.065, 0.26, 0, -s * 0.35)
    const rail = r.local(s * 2.9, 0, -8.4)
    rail.box(m.brass, 0, 2.07, 0, 0.066, 0.066, 5)
    rail.block(0, 0.99, 0, 0.91, 2, 5, SOLID)
    for (const k of [-1, 1]) rail.box(m.silver, 0, 1.04, 2.45 * k, 0.08, 2.05, 0.08)
    for (let k = 0; k < 22; k++) {
      rail.obj(r.g.torso, m.palette[(index + k) % 48], 0, 1.36, k * 0.216 - 2.24, 0.83, 1.1, 0.19, 0.28, 0, 58)
      rail.obj(r.g.rim, m.brass, 0, 1.97, k * 0.216 - 2.24, 0.23, 0.04, 0.23, 0, 0, 22, 1, Math.PI / 2)
    }
  }
}

function gems(r: Room, index: number) {
  const m = r.m
  for (const s of [-1, 1])
    for (const z of [-2.1, -6.2, -10.3]) {
      const display = r.local(s * 3.4, 0, z)
      display.box(m.ink, 0, 0.53, 0, 3.9, 1.05, 1.48, SOLID)
      display.box(m.brass, 0, 1.08, 0, 4, 0.06, 1.56)
      display.box(m.glass, 0, 1.46, 0, 3.94, 0.74, 1.54, SOLID)
      display.box(m.white, 0, 1.8, -0.69, 3.92, 0.043, 0.06)
      for (let k = -3; k <= 3; k++) {
        display.obj(r.g.globe, m.curtain, k * 0.51, 1.25, 0, 0.4, 0.32, 0.42, 0, 0, 42)
        display.obj(
          r.g.rim,
          (index + k) % 2 ? m.brass : m.silver,
          k * 0.51,
          1.4,
          0.12,
          0.28,
          0.05,
          0.28,
          0,
          0,
          42,
          1,
          0.63,
        )
      }
    }
}

function restaurant(r: Room, index: number) {
  const m = r.m
  r.box(m.wood, 0, 0.58, -14, 10, 1.16, 1.6, WALL)
  r.box(m.white, 0, 0.93, -13.16, 9.98, 0.04, 0.04)
  for (let k = -1; k <= 1; k++) r.sign(TILE.dining, k * 3.2, 3.58, -14, 3, 0.96)
  for (const s of [-1, 1])
    for (let k = 0; k < 3; k++) {
      const seat = r.local(s * 3.38, 0, -2.3 - k * 3.67)
      seat.obj(r.g.tube, m.stone, 0, 0.9, 0, 1.74, 0.12, 1.74)
      seat.obj(r.g.tube, m.charcoal, 0, 0.44, 0, 0.24, 0.86, 0.24)
      seat.block(0, 0.52, 0, 1.5, 1, 1.5, SOLID)
      for (let j = 0; j < 4; j++) {
        const pos = seat.local(0, 0, 0, (j * Math.PI) / 2)
        pos.obj(r.g.seat, m.palette[index % 48], 0, 0.49, 1.17, 0.66, 0.16, 0.63)
        pos.obj(r.g.seat, m.wood, 0, 0.86, 1.44, 0.67, 0.85, 0.12, 0, 0, 52, 1, 0.14)
        pos.box(m.ink, 0, 0.22, 1.17, 0.36, 0.44, 0.36)
        pos.block(0, 0.59, 1.17, 0.65, 1.18, 0.65, SOLID)
        pos.obj(r.g.pot, m.ceramic, 0, 1.035, 0.56, 0.27, 0.15, 0.27, 0, 0, 27)
        pos.obj(r.g.tube, m.jade, 0.25, 1.072, 0.5, 0.12, 0.21, 0.12, 0, 0, 27)
      }
      seat.obj(r.g.globe, m.amber, 0, 3.07, 0, 0.59, 0.43, 0.59)
      seat.box(m.charcoal, 0, 4.23, 0, 0.025, 2.32, 0.025)
    }
}

function arcade(r: Room) {
  const m = r.m
  r.box(m.ink, 0, 0.017, -11, 13.64, 0.034, 21.94)
  for (const side of [-1, 1]) {
    for (let row = 0; row < 12; row++) {
      const cabinet = r.local(5.72 * side, 0, -1.8 - row * 1.54, (-Math.PI * side) / 2)
      const neon = [m.rose, m.cyan, m.amber][row % 3]
      cabinet.box(m.charcoal, 0, 1.48, 0, 1.33, 2.96, 1.32, WALL)
      cabinet.box(neon, 0, 2.87, 0.67, 1.29, 0.12, 0.1)
      cabinet.box(neon, -0.62, 1.46, 0.68, 0.048, 2.88, 0.07)
      cabinet.plate(m.screen, 0, 1.93, 0.674, 1.18, 1.11, 1 + row)
      cabinet.box(m.jade, 0, 1.22, 0.87, 1.31, 0.18, 0.56, SOLID)
      cabinet.obj(r.g.globe, m.red, -0.33, 1.41, 0.9, 0.128, 0.13, 0.13)
      cabinet.light(0, 2.4, 1.21, [0xff284e, 0x23daff, 0xf564ff][row % 3], 6.7, 8, 0, 1)
    }
    for (let i = 0; i < 9; i++) r.box(i % 2 ? m.rose : m.cyan, side * 2.95, 4.65, -2.3 * i - 1, 5.89, 0.08, 0.15)
  }
  r.sign(TILE.arcade, 0, 2.63, -21.72, 10.5, 3.4, m.screen)
}

function cinema(r: Room) {
  const m = r.m
  r.mall.scene.projectors.push({
    lens: r.point(0, 4.32, -2.7),
    screen: r.point(0, 2.75, -17.8),
    halfSize: [5.25, 2.17],
  })
  r.box(m.carpet, 0, 0.02, -9, 15.6, 0.04, 17.98)
  r.sign(TILE.film, 0, 2.75, -17.8, 10.5, 4.34, m.screen)
  for (const s of [-1, 1]) {
    r.box(m.curtain, 6.54 * s, 2.69, -17.8, 2.44, 5.35, 0.24)
    for (let row = 0; row < 6; row++)
      for (let k = 0; k < 6; k++) {
        const seat = r.local(s * (1.57 + 0.93 * k), 0, -3.72 - row * 1.82)
        seat.obj(r.g.seat, m.red, 0, 0.46, 0, 0.84, 0.43, 0.86)
        seat.obj(r.g.seat, m.curtain, 0, 0.97, 0.39, 0.84, 1.32, 0.28, 0, 0, 0, 1, 0.12)
        seat.block(0, 0.75, 0, 0.88, 1.5, 0.9, SOLID)
      }
    r.light(2 * s, 4.6, -16, 0x9abaff, 9, 11)
  }
  r.box(m.charcoal, 0, 4.34, -2, 1.16, 0.75, 1.28)
  r.obj(r.g.tube, m.white, 0, 4.32, -2.7, 0.36, 0.15, 0.36, 0, 0, 0, 1, Math.PI / 2)
}

function populate(mall: Mall, shop: Shop, index: number) {
  const r = new Room(mall, shop.entry, shop.yaw),
    m = r.m
  const { width: w, depth: d, kind } = shop
  const frame = m.finishes[(index * 7 + shop.level * 3) % m.finishes.length]
  const isDark = kind === 'cinema' || kind === 'arcade'
  r.box(isDark ? m.charcoal : m.stone, 0, 2.72, -d, w, 5.44, 0.26, OCCLUDER)
  r.box(isDark ? m.charcoal : m.plaster, 0, 5.09, -d / 2, w, 0.19, d, 16)
  r.box(frame, 0, 4.41, -0.04, w - 0.08, 1.83, 0.48, OCCLUDER)
  r.box(m.brass, 0, 3.49, 0.19, w - 0.02, 0.086, 0.156)
  r.box(m.white, 0, 3.41, 0.17, w - 0.52, 0.053, 0.12)
  const name =
    kind === 'arcade'
      ? TILE.arcade
      : kind === 'cinema'
        ? TILE.film
        : kind === 'food'
          ? [7, 17, 27, 11, 14, 3][index % 6]
          : 1 + ((index * 13 + shop.level) % 32)
  r.sign(name, 0, 4.36, 0.29, 6.07, 1.43)
  const open = kind === 'arcade' ? 5.4 : 2.16
  for (const sign of [-1, 1]) {
    r.box(isDark ? m.ink : m.plaster, sign * (w / 2 - 0.09), 2.67, -d / 2, 0.18, 5.34, d, OCCLUDER)
    r.box(frame, sign * (w / 2 - 0.23), 1.75, 0, 0.44, 3.5, 0.58, OCCLUDER)
    r.box(m.brass, sign * (w / 2 - 0.24), 1.71, 0.318, 0.17, 3.37, 0.058)
    const window = w / 2 - open - 0.48
    if (window > 0) {
      r.box(m.glass, sign * (open + window / 2), 1.7, 0, window, 3.4, 0.064, SOLID)
      for (const y of [0.16, 3.25]) r.box(m.charcoal, sign * (open + window / 2), y, 0, window, 0.085, 0.1)
      for (const offset of [0, window / 2]) r.box(m.brass, sign * (open + offset), 1.7, 0, 0.067, 3.4, 0.108, SOLID)
    }
    if (!isDark) {
      for (const k of [0, 1, 2]) r.box(m.white, sign * 3.41, 4.916, -2.25 - k * 6.5, 0.18, 0.092, 4.22)
      r.plate(m.poster, sign * 3.45, 2.69, -d + 0.16, 2.28, 4.56, TILE.banner + ((index + sign + 12) % 12))
    }
  }
  if (!isDark) r.light(0, 4.54, -3.32, kind === 'jewelry' ? 0xddeeff : 0xffe0b6, 11, 15, 0.3)
  if (kind === 'arcade') arcade(r)
  if (kind === 'cinema') cinema(r)
  if (kind === 'fashion') dressShop(r, index, w)
  if (kind === 'jewelry') gems(r, index)
  if (kind === 'food') restaurant(r, index)
  if (kind === 'retail') {
    for (const s of [-1, 1]) {
      const k = r.local(s * w * 0.27, 0, -1.43)
      k.box(frame, 0, 0.48, 0, 2.73, 0.96, 1.4, SOLID)
      k.box(m.brass, 0, 1.01, 0, 2.78, 0.068, 1.42)
      for (let j = -2; j <= 2; j++) {
        const h = 0.42 + ((index * 43 + j + 3) % 6) * 0.13
        k.obj(
          r.g.wares[(index * 5 + 2 + j) % 300],
          m.palette[(index + j + 2) % 48],
          j * 0.47,
          1.05 + h / 2,
          0,
          0.41,
          h,
          0.41,
          0,
          0,
          75,
        )
      }
    }
    r.box(m.wood, 0, 0.61, -12, 5.4, 1.22, 1.4, SOLID)
    r.box(m.stone, 0, 1.22, -12, 5.72, 0.12, 1.53)
    r.sign(name, 0, 3.57, -d + 0.33, 4.28, 1.07)
    if (index % 3 === 1) planter(r, 2.29, -5.92)
  }
  if (!isDark) {
    for (const s of [-1, 1]) {
      const rack = r.local(s * (w / 2 - 0.86), 0, -d / 2, (-s * Math.PI) / 2)
      const size = d - 5.2
      rack.box(frame, 0, 1.37, -0.46, size, 2.74, 0.12, WALL)
      rack.block(0, 1.32, 0, size, 2.64, 0.99, SOLID)
      for (let row = 0; row <= 5; row++)
        rack.box(row === 5 ? m.brass : m.wood, 0, 0.21 + row * 0.49, 0, size, 0.069, 1.03, 0, 0, 0, 80)
    }
  }
}

export function buildShops(mall: Mall) {
  for (let level = 0; level < 5; level++)
    for (const side of [-1, 1]) {
      const add = (x: number, z: number, yaw: number, width: number, depth: number, kind: Shop['kind']) => {
        const index = mall.shops.length
        const shop = {
          id: 'store-' + String(index + 1).padStart(3, '0'),
          level,
          entry: [x, level * STOREY, z] as [number, number, number],
          yaw,
          width,
          depth,
          kind,
        }
        mall.shops.push(shop)
        populate(mall, shop, index)
      }
      for (let column = -4; column <= 4; column++) {
        const kind =
          level === 3 && side === -1 && column === 0
            ? 'arcade'
            : level === 1
              ? 'fashion'
              : level === 0 && column % 3 === 0
                ? 'jewelry'
                : level === 2
                  ? 'food'
                  : 'retail'
        add(column * 14, side * 27.5, side < 0 ? 0 : Math.PI, 14, 22, kind)
      }
      for (let row = -1; row <= 1; row++) {
        add(side * 63.5, row * 16, (-side * Math.PI) / 2, 16, 18.6, level === 4 && row === 0 ? 'cinema' : 'retail')
      }
    }
}

/** Real rows of boxed stock. Higher profiles fill out the depth of the same display fixtures. */
export function stockShops(mall: Mall, first: number, end: number) {
  const { m, g } = mall
  for (let layer = first; layer < end; layer++) {
    const rng = createRng(SEED + 140 + layer)
    const catalog = layer === 0 ? 300 : layer === 1 ? 800 : 2000
    const colors = layer === 0 ? 48 : layer === 1 ? 168 : 468
    for (let i = 0; i < mall.shops.length; i++) {
      const shop = mall.shops[i]
      if (shop.kind === 'arcade' || shop.kind === 'cinema') continue
      const r = new Room(mall, shop.entry, shop.yaw)
      const width = shop.depth - 5.4
      const count = layer === 0 ? 8 : Math.floor(width / (layer === 1 ? 0.226 : 0.158))
      for (const s of [-1, 1]) {
        const rack = r.local(s * (shop.width / 2 - 0.86), 0, -shop.depth / 2, (-s * Math.PI) / 2)
        for (let row = 0; row < 5; row++)
          for (let col = 0; col < count; col++) {
            const id = row * count + col + layer * 151 + i * 137
            const h = rng.range(0.18, 0.398),
              x = ((col + 0.5) / count - 0.5) * width
            const mat = id % 5 === 0 ? m.label : m.palette[id % colors]
            const tile = mat === m.label ? TILE.product + (id % (layer >= 2 ? 1536 : 768)) : 0
            rack.obj(
              g.wares[id % catalog],
              mat,
              x,
              0.245 + row * 0.49 + h / 2,
              0.417 - layer * 0.154,
              layer ? 0.136 : 0.26,
              h,
              0.137,
              0,
              tile,
              layer ? 25 : 46,
              0.74 + row * 0.05,
            )
          }
      }
    }
  }
}
