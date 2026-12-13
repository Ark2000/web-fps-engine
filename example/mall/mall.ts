import { createRng } from '../../src/core/rng'
import { buildArchitecture } from './architecture'
import { TILE } from './materials'
import { Mall, Room, OCCLUDER, SOLID, WALL } from './layout'
import { LEVELS, SEED, STOREY, type Tier } from './reference'
import { buildShops, stockShops, mannequin } from './shops'

function market(mall: Mall) {
  const r = mall.root.local(0, -6, 0),
    { m, g } = mall,
    rng = createRng(SEED + 2)
  for (const side of [-1, 1]) {
    r.box(m.jade, 0, 2.7, side * 47, 120, 5.4, 0.32, OCCLUDER)
    for (const z of [-27, 27]) r.box(m.stone, side * 60, 2.7, z, 0.28, 5.4, 40, OCCLUDER)
    const entrance = r.local(0, 0, side * 35, side > 0 ? 0 : Math.PI)
    entrance.sign(TILE.market, 0, 3.91, 0, 9.1, 2.01)
    entrance.local(0, 0, -0.27, Math.PI).sign(TILE.market, 0, 3.91, 0, 9.1, 2.01)
    for (const x of [-4, 4]) entrance.box(m.ink, x, 5, 0, 0.042, 1.25, 0.042)
  }
  for (let x = -27.5; x <= 27.5; x += 5)
    for (let z = -33; z <= 33; z += 6) {
      r.box(m.silver, x, 4.94, z, 0.64, 0.15, 4.6)
      r.box(m.white, x, 4.83, z, 0.57, 0.09, 4.52)
      if ((mall.fixtures + Math.floor((x + 28) / 5)) % 3 === 0) r.light(x, 4.7, z, 0xe7f7ff, 9, 13, 0.45)
      mall.fixtures++
    }
  for (let aisle = 0; aisle < 11; aisle++) {
    const x = (aisle - 5) * 5
    const sign = r.local(x, 0, 23.56)
    sign.sign(TILE.aisle + aisle, 0, 3.21, 0, 2.65, 0.87)
    for (const side of [-1, 1]) sign.box(m.ink, 0.99 * side, 4.47, 0, 0.027, 1.7, 0.031)
    for (let bay = 0; bay < 22; bay++) {
      const z = bay < 11 ? 2 + bay * 2 : -6 - (bay - 11) * 2
      const shelf = r.local(x, 0, z, Math.PI / 2)
      shelf.box(m.ink, 0, 1.25, 0, 2, 2.5, 0.093, OCCLUDER)
      shelf.block(0, 1.29, 0, 2, 2.58, 1.31, SOLID)
      for (const s of [-1, 1]) {
        shelf.box(m.silver, s * 0.97, 1.24, 0, 0.06, 2.48, 1.31, 0, 0, 0, 45)
        if (bay % 11 === 10 || bay % 11 === 0) shelf.box(m.jade, s * 1.003, 1.22, 0, 0.021, 2.44, 1.32)
      }
      for (let row = 0; row <= 7; row++) {
        const y = 0.175 + row * 0.334
        shelf.box(row === 7 ? m.jade : m.stone, 0, y, 0, 2, 0.05, 1.31)
        if (row === 7) continue
        for (const s of [-1, 1]) {
          shelf.box(row % 2 ? m.red : m.paint, 0, y, s * 0.66, 1.99, 0.045, 0.013, 0, 0, 0, 30)
          const family = (aisle * 7 + row * 11 + bay * 29 + (s + 1) * 19) % 160
          const brand = (aisle * 99 + bay * 9 + row * 3 + 3 * s + 768) % 768
          for (let col = 0; col < 10; col++) {
            const label = (brand + Math.floor(col / 4)) % 768
            const variant = (family + Math.floor(col / 4)) % 160
            const height = 0.19 + (variant % 6) * 0.016 + rng.range(0, 0.01)
            const id = shelf.obj(
              g.goods[variant],
              m.label,
              (col - 4.5) * 0.18,
              y + 0.026 + height / 2,
              s * 0.501,
              0.158,
              height,
              0.163,
              s < 0 ? Math.PI : 0,
              TILE.product + label,
              38,
              0.74 + 0.035 * row,
            )
            mall.productIds.push(id)
          }
        }
      }
      mall.shelves++
    }
  }

  // Freestanding promotion. The actual items on the stand are handed to the solver in B07.
  r.box(m.jade, 0, 0.37, 26, 10.45, 0.74, 1.17, SOLID)
  r.box(m.stone, 0, 0.78, 26, 10.57, 0.08, 1.24)
  r.sign(TILE.cash, 0, 0.39, 26.6, 3, 0.64)
  for (let row = 0; row < 5; row++)
    for (let depth = 0; depth < 4; depth++)
      for (let col = 0; col < 50; col++) {
        const id = r.obj(
          g.goods[2 + 6 * (col % 3)],
          m.label,
          (col - 24.5) * 0.2,
          0.948 + row * 0.257,
          26.451 - depth * 0.225,
          0.18,
          0.251,
          0.18,
          0,
          TILE.product + 460 + (col % 4),
          45,
        )
        mall.productIds.push(id)
        // Release entire stacks from the middle out, keeping the unselected rows physically supported.
        const stack = (col < 25 ? (24 - col) * 2 : (col - 25) * 2 + 1) * 4 + depth
        mall.specials[stack * 5 + row] = id
      }
  for (let line = 0; line < 6; line++) {
    const lane = r.local((line - 2.5) * 5.45, 0, 38.5)
    lane.box(m.jade, 0, 0.59, 0, 1.53, 1.18, 4, WALL)
    lane.box(m.ink, 0, 1.19, 0, 1.45, 0.055, 3.94)
    lane.box(m.charcoal, 0, 1.67, 1.26, 0.9, 0.66, 0.22)
    lane.plate(m.screen, 0, 1.67, 1.38, 0.84, 0.54, TILE.cash)
    for (let k = 0; k < 10; k++) {
      const cart = r.local(18 + line * 1.3, 0, 30 + k * 1.26, Math.PI / 2)
      cart.obj(g.seat, m.silver, 0, 0.49, 0, 1.02, 0.084, 0.74)
      cart.block(0, 0.56, 0, 1.2, 1.12, 0.8, SOLID)
      for (const s of [-1, 1]) {
        for (const t of [-1, 1]) {
          cart.obj(g.tube, m.rubber, s * 0.39, 0.154, t * 0.28, 0.28, 0.086, 0.28, 0, 0, 0, 1, Math.PI / 2)
          cart.box(m.silver, s * 0.47, 0.68, t * 0.33, 0.04, 0.86, 0.04)
        }
        for (let j = 0; j < 4; j++) cart.box(m.silver, 0, 0.59 + j * 0.148, s * 0.33, 1.01, 0.04, 0.034, 0, 0, 0, 36)
      }
      cart.box(m.red, 0.51, 1.1, 0, 0.08, 0.069, 0.74)
      mall.carts++
    }
  }
}

function garage(mall: Mall) {
  const r = mall.root.local(0, -12, 0),
    { m, g } = mall
  for (let x = -88; x <= 88; x += 16)
    for (let z = -60; z <= 60; z += 20) {
      if (Math.abs(x) < 46 && Math.abs(z) < 10) continue
      r.box(m.concrete, x, 2.75, z, 1.14, 5.5, 1.14, OCCLUDER)
      r.box(m.paint, x, 1.07, z, 1.19, 0.79, 1.19)
      r.box(m.ink, x, 1.06, z, 1.21, 0.19, 1.21)
      r.box(m.white, x, 4.97, z - 3.45, 4, 0.09, 0.32)
      if ((x + z) % 8 === 0) r.light(x, 4.87, z - 3.45, 0xc5ebf4, 14, 15)
    }
  for (let lane = -3; lane <= 3; lane++) {
    const z = lane * 18
    r.box(m.concrete, 0, 4.98, z, 195, 0.86, 0.85, 16)
    r.box(m.red, 0, 4.29, z + 0.23, 195, 0.16, 0.16)
    for (let slot = -21; slot <= 21; slot++) {
      const x = slot * 3.9
      if (Math.abs(z) < 12 && Math.abs(x) < 50) continue
      r.box(m.paint, x + 1.95, 0.006, z + 5.9, 0.094, 0.012, 6)
      if ((slot * 17 + lane * 5) % 4 === 0) continue
      const car = r.local(x, 0, z + 5.9, slot % 2 ? Math.PI : 0)
      const color = m.palette[(slot + lane * 4 + 40) % 48]
      car.obj(g.seat, color, 0, 0.72, 0, 2.05, 0.96, 4.64)
      car.obj(g.seat, m.ink, 0, 1.36, -0.27, 1.89, 0.8, 2.96)
      car.obj(g.seat, color, 0, 1.76, -0.27, 1.73, 0.11, 2.6)
      car.block(0, 0.86, 0, 2.07, 1.72, 4.66, WALL)
      for (const s of [-1, 1]) {
        for (const k of [-1, 1])
          car.obj(g.tube, m.rubber, s * 0.97, 0.41, k * 1.42, 0.78, 0.24, 0.78, 0, 0, 46, 1, 0, Math.PI / 2)
        car.box(m.red, s * 0.62, 0.89, -2.32, 0.51, 0.2, 0.05)
        car.box(m.silver, s * 0.67, 0.86, 2.32, 0.48, 0.18, 0.05)
      }
    }
  }
  for (const s of [-1, 1]) r.local(s * 55, 0, 0, (-s * Math.PI) / 2).sign(TILE.parking, 0, 3.6, 0, 6.48, 1.62)
}

function services(mall: Mall) {
  const { m } = mall
  for (let floor = -1; floor < 5; floor++)
    for (const side of [-1, 1]) {
      const hall = mall.root.local(0, floor * STOREY, side * (floor === -1 ? 51 : 52.6), side < 0 ? 0 : Math.PI)
      hall.box(m.concrete, 0, 2.51, -2.68, 158, 5.02, 0.27, OCCLUDER)
      hall.box(m.concrete, 0, 3.8, 0, 158, 0.13, 5.26, 16)
      for (const offset of [-1, 1]) hall.box(offset > 0 ? m.red : m.ink, 0, 3.44, offset, 158, 0.14, 0.14)
      for (let i = -6; i <= 6; i++) {
        const bay = hall.local(i * 12, 0, 0)
        bay.box(m.white, 0, 3.39, 0, 2.2, 0.1, 0.31)
        bay.light(0, 3.22, 0, 0xdcffef, 7.8, 5.5)
        bay.box(m.wood, 0, 0.92, -1.73, 2.56, 1.84, 1.48, WALL)
        for (let k = 0; k < 6; k++)
          bay.box(m.stone, ((k % 3) - 1) * 0.79, 2.11 + Math.floor(k / 3) * 0.54, -1.74, 0.75, 0.53, 1.05, 0, 0, 0, 30)
        if (i % 3 === 0) bay.sign(TILE.service, 0, 1.28, -0.96, 1.76, 0.5)
      }
    }
  for (const [id, x, y, z, tile] of [
    ['relay', 15, 0, 16, TILE.relay],
    ['key', 8, -6, 26, TILE.cash],
    ['exit', 10, 0, 25.6, TILE.exit],
  ] as const) {
    const room = mall.root.local(x, y, z, id === 'key' ? 0 : Math.PI)
    room.box(m.charcoal, 0, 1.28, 0, 1.56, 2.56, 0.56, WALL)
    room.sign(tile, 0, 1.84, 0.345, 1.38, 0.48)
    room.box(m.ink, 0, 1.21, 0.34, 0.98, 0.61, 0.12)
    const lamp = room.box(m.safety, 0, 1.28, 0.43, 0.68, 0.18, 0.08)
    room.light(0, 1.68, 0.84, 0xff4529, 4, 2.5, 0, 2)
    mall.scene.mobile.push(lamp)
    mall.markers.push({ id, position: room.point(0, 1.32, 0.47), lamp })
    if (id === 'key') {
      room.box(m.silver, 0, 0.973, 0.49, 0.86, 0.032, 0.45)
      mall.credential.push(
        room.box(m.ceramic, 0, 1.12, 0.53, 0.44, 0.263, 0.026),
        room.box(m.jade, 0, 1.194, 0.546, 0.44, 0.054, 0.006),
        room.box(m.brass, -0.128, 1.083, 0.547, 0.079, 0.067, 0.007),
      )
      for (let i = 0; i < 11; i++)
        mall.credential.push(
          room.box(m.charcoal, -0.024 + i * 0.019, 1.075, 0.548, i % 3 ? 0.007 : 0.013, 0.069, 0.005),
        )
      mall.scene.mobile.push(...mall.credential)
    }
  }
  const start = mall.scene.count
  mannequin(mall.root.local(8, -6.085, 52, Math.PI), m.curtain, 1, true)
  for (let id = start; id < mall.scene.count; id++) {
    mall.watcher.push(id)
    mall.scene.mobile.push(id)
  }
}

function displayLights(mall: Mall, lights: number, permanent: number) {
  const s = mall.scene
  // Individually placed display spotlights. The first layer lights rear displays, later ones fill each bay.
  for (let i = s.lights.length - permanent; s.lights.length < lights; i++) {
    const shop = mall.shops[i % mall.shops.length]
    const layer = Math.floor(i / mall.shops.length)
    const r = new Room(mall, shop.entry, shop.yaw)
    const x = layer === 0 ? 0 : (layer % 2 ? -1 : 1) * (1.75 + (layer % 3) * 1.62)
    const z = -shop.depth * (0.14 + ((layer * 7 + 5) % 13) * 0.057)
    r.obj(mall.g.tube, mall.m.white, x, 4.88, z, 0.27, 0.17, 0.27, 0, 0, 70)
    r.light(x, 4.72, z, layer % 3 ? 0xffdfbe : 0xddeaff, layer === 0 ? 9.6 : 6.3, layer === 0 ? 12 : 5, 0.65)
  }
}

function utilities(mall: Mall) {
  const { audio, bodies } = LEVELS[mall.tier],
    s = mall.scene
  for (let i = 0; i < audio; i++) {
    if (i < 6) mall.emitters.push([mall.lifts[i].x, 1.9, mall.lifts[i].z])
    else if (i < 12) mall.emitters.push([i % 2 ? -33 : 33, (i - 8) * 6 + 2, 0])
    else if (i < 16)
      mall.emitters.push(
        [
          [0, -5, 26],
          [0, 20, -39],
          [78, 26, 0],
          [-78, 26, 0],
        ][i - 12] as [number, number, number],
      )
    else {
      const shop = mall.shops[(i * 43) % 120]
      mall.emitters.push(new Room(mall, shop.entry, shop.yaw).point(0, 3, -4))
    }
  }
  for (let i = 0; i < bodies; i++) s.mobile.push(mall.specials[i])
}

export function compileMall(tier: Tier) {
  const mall = new Mall(tier)
  buildArchitecture(mall)
  buildShops(mall)
  market(mall)
  garage(mall)
  services(mall)
  utilities(mall)
  const permanent = mall.scene.lights.length
  // Each tier extends the previous immutable prefix. Ids, transforms and material references never shift.
  stockShops(mall, 0, 1)
  if (tier !== 'standard') {
    displayLights(mall, LEVELS.high.lights, permanent)
    stockShops(mall, 1, 2)
  }
  if (tier === 'extreme') {
    displayLights(mall, LEVELS.extreme.lights, permanent)
    stockShops(mall, 2, 5)
  }
  return mall
}
