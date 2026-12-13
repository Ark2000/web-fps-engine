import { createRng } from '../../src/core/rng'
import { Surface as S, SceneWriter } from '../../src/runtime/scene'
import { LEVELS, SEED, type Tier } from './reference'

export const SHOPS = [
  'VESPER',
  'APRICOT',
  'MONO',
  'BLUE HOUR',
  'MUSE',
  'ORCHID',
  'MILK TEA',
  'NORTH',
  'BELL',
  'PAPER & INK',
  'DAYBREAK',
  'PALETTE',
  'PRISM',
  'MORROW',
  'LAGOON',
  'MINT',
  'FLOUR',
  'PINE',
  'KITE',
  'ATELIER',
  'EVEN',
  'BAY',
  'MIRAGE',
  'TIDE',
  'NO. 08',
  'LAUREL',
  'HONEY',
  'ECHO',
  'YONDER',
  'LUCENT',
  'HALO',
  'NOVA',
]
export const TILE = {
  market: 33,
  parking: 34,
  arcade: 35,
  film: 36,
  service: 37,
  exit: 38,
  mall: 39,
  directory: 40,
  floor: 41,
  lift: 48,
  relay: 49,
  cash: 50,
  warning: 51,
  dining: 52,
  aisle: 53,
  banner: 65,
  leaf: 79,
  stain: 80,
  product: 128,
}

export function finishLibrary(w: SceneWriter, tier: Tier) {
  const mat = (color: number, roughness: number, metal = 0, surface = S.Plain, emission = 0, alpha = 1) =>
    w.material({ color, roughness, metal, surface, emission, alpha })
  const p = {
    marble: mat(0xe2d4bf, 0.23, 0.11, S.Tile),
    ink: mat(0x22323a, 0.31, 0.18, S.Stone),
    stone: mat(0xe6d7bf, 0.49, 0, S.Stone),
    plaster: mat(0xf5e7cd, 0.65),
    charcoal: mat(0x192329, 0.36, 0.58),
    wood: mat(0xa9663e, 0.47, 0.02, S.Wood),
    walnut: mat(0x643726, 0.35, 0, S.Wood),
    brass: mat(0xe3b466, 0.24, 0.83, S.Metal),
    silver: mat(0xd4d6d3, 0.19, 0.88, S.Metal),
    rubber: mat(0x141c23, 0.79),
    jade: mat(0x186461, 0.34, 0.22),
    red: mat(0xa8322c, 0.3, 0.09),
    concrete: mat(0x9a9e98, 0.84, 0, S.Concrete),
    asphalt: mat(0x464b4b, 0.75, 0, S.Concrete),
    carpet: mat(0x651d35, 0.91, 0, S.Textile),
    curtain: mat(0x421d2e, 0.82, 0, S.Textile),
    glass: mat(0x91d1ce, 0.09, 0.15, S.Glass, 0, 0.105),
    smoked: mat(0x284c58, 0.08, 0.15, S.Glass, 0, 0.3),
    mirror: mat(0xcfd9e0, 0.04, 0.98, S.Mirror),
    pool: mat(0x268b89, 0.11, 0.54, S.Water),
    white: mat(0xfff2d2, 0.3, 0, S.Light, 4.6),
    amber: mat(0xffb35a, 0.32, 0, S.Light, 3.5),
    cyan: mat(0x65f7ff, 0.19, 0, S.Light, 3.2),
    rose: mat(0xff4763, 0.22, 0, S.Light, 3.4),
    sun: mat(0xbfe8ff, 0.66, 0, S.Light, 2.5),
    safety: mat(0xff4423, 0.53, 0, S.Emergency, 2.8),
    sign: mat(0xffffff, 0.29, 0, S.Sign, 0.83),
    poster: mat(0xffffff, 0.54, 0, S.Sign, 0.24),
    screen: mat(0xffffff, 0.2, 0, S.Screen, 1.35),
    paint: mat(0xffb144, 0.54),
    leaf: mat(0x679249, 0.72, 0, S.Leaf),
    darkLeaf: mat(0x316858, 0.8, 0, S.Leaf),
    ceramic: mat(0xfff5de, 0.29, 0.04),
    label: mat(0xffffff, 0.42),
    grime: mat(0x4a3427, 0.85, 0, S.Mark),
    porcelain: mat(0xffd9ba, 0.38),
    fabric: mat(0x2c4355, 0.83, 0, S.Textile),
  }
  const finishes = [p.ink, p.jade, p.wood, p.walnut, p.charcoal, p.curtain, p.stone, p.red]
  const rng = createRng(SEED)
  const palette: number[] = []
  for (let i = 0; i < LEVELS[tier].materials - 32; i++) {
    const brightness = rng.range(0.48, 1)
    const shade = () => Math.floor(rng.range(56, 255) * brightness)
    const c = (shade() << 16) + (shade() << 8) + shade()
    palette.push(mat(c, rng.range(0.22, 0.9), i % 7 === 0 ? 0.62 : 0, i % 3 === 0 ? S.Textile : S.Plain))
  }
  return { ...p, finishes, palette }
}
export type Finishes = ReturnType<typeof finishLibrary>

export function meshLibrary(w: SceneWriter, tier: Tier) {
  const lathe = (profile: number[], curve = 1) =>
    w.bank.profile(
      profile.map((radius, i) => ({
        y: [-0.5, -0.5, -0.445, -0.28, 0, 0.28, 0.445, 0.5, 0.5][i],
        radius,
        curve,
      })),
    )
  const tube = lathe([0, 0.49, 0.5, 0.5, 0.5, 0.5, 0.5, 0.49, 0])
  const pot = lathe([0, 0.31, 0.34, 0.39, 0.43, 0.48, 0.5, 0.5, 0])
  const globe = w.bank.profile(
    Array.from({ length: 9 }, (_, i) => ({
      y: -Math.cos((Math.PI * i) / 8) * 0.5,
      radius: Math.sin((Math.PI * i) / 8) * 0.5,
    })),
  )
  const seat = lathe([0, 0.38, 0.48, 0.5, 0.5, 0.5, 0.48, 0.38, 0], 0.25)
  const torso = lathe([0, 0.46, 0.47, 0.35, 0.44, 0.5, 0.27, 0.17, 0], 0.84)
  const skirt = lathe([0, 0.49, 0.5, 0.42, 0.35, 0.27, 0.24, 0.22, 0], 0.84)
  const loop = w.bank.ring(0.014),
    rim = w.bank.ring(0.052)
  const goods: number[] = [],
    wares: number[] = []
  const rng = createRng(SEED + 7)
  // Shared catalog prefix. The larger profiles extend it with new ceramics, clothing and cosmetics.
  for (let i = 0; i < LEVELS[tier].meshes; i++) {
    const kind = i % 6,
      r = rng.range(0.22, 0.47),
      shoulder = rng.range(0.28, 0.5)
    const neck = rng.range(0.12, 0.24)
    const curve = kind === 0 || kind === 3 ? rng.range(0.1, 0.32) : kind === 5 ? rng.range(0.46, 0.77) : 1
    const radius = [
      [0, 0.46, 0.5, 0.5, 0.5, 0.5, 0.5, shoulder, 0],
      [0, 0.41, 0.49, 0.5, 0.49, neck, neck, neck + 0.03, 0],
      [0, r, 0.5, 0.48, 0.47, 0.48, 0.5, 0.47, 0],
      [0, r, 0.47, 0.49, 0.5, 0.44, 0.22, 0.18, 0],
      [0, r, 0.42, 0.49, 0.5, shoulder, neck, neck * 1.3, 0],
      [0, 0.46, 0.5, r, 0.34, 0.46, shoulder, 0.16, 0],
    ][kind]
    const id = w.bank.profile(
      radius.map((radius, j) => ({
        y: [-0.5, -0.5, -0.46, -0.21, 0.07, 0.32, 0.43, 0.5, 0.5][j],
        radius,
        curve,
      })),
    )
    if (i < 160) goods.push(id)
    wares.push(id)
  }
  return { tube, pot, globe, seat, torso, skirt, loop, rim, goods, wares }
}
export type Forms = ReturnType<typeof meshLibrary>
