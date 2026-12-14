import { STATIONS } from './guide.js'

// Route diagrams preserve the four connected spaces while shortening the
// looping hall. Reserve entire cells for station numbers, even at large type.
// Positions are in diagram units, not independently calculated hit boxes.
const low = {
  width: 10,
  height: 2,
  rooms: [
    [0, 0.48, 1, 1.04],
    [1, 0, 6, 2],
    [7, 0.05, 2, 1.9],
    [9, 0.54, 1, 0.92],
  ],
  objects: [
    [1.2, 0.11, 2.72, 0.31],
    [4.11, 0.06, 0.76, 0.5],
    [4.28, 1.56, 0.56, 0.36],
    [5.07, 0.17, 1.78, 0.52],
    [3.13, 1.36, 0.77, 0.55],
    [7.15, 0.08, 0.34, 0.71],
    [0.08, 0.6, 0.22, 0.77],
  ],
  paths: [
    [0.43, 1, 9.57, 1],
    [4, 0.28, 4, 1.72],
    [6, 0.34, 6, 1.66],
  ],
  rows: [
    ['lore', 'inspect', 'case', 'drawer', 'sound', 'film', 'photo', 'loop'],
    ['prefs', 'walk', 'hide', 'radio', 'panel', 'door', 'light', 'stress'],
  ],
}
const wide = {
  width: 8,
  height: 3,
  rooms: [
    [0, 0.78, 1, 1.44],
    [1, 0, 4, 3],
    [5, 0.43, 2, 2.14],
    [7, 1.02, 1, 0.96],
  ],
  objects: [
    [0.11, 0.96, 0.3, 1.08],
    [1.18, 0.93, 1.55, 0.72],
    [2.31, 0.09, 0.62, 0.55],
    [3.29, 0.11, 1.54, 0.61],
    [2.1, 2.44, 0.77, 0.48],
    [3.21, 2.45, 0.65, 0.46],
    [4.4, 2.16, 0.43, 0.65],
    [5.17, 0.52, 0.63, 0.57],
    [5.42, 2.23, 1.22, 0.25],
  ],
  paths: [
    [0.38, 1.5, 7.64, 1.5],
    [3, 0.33, 3, 2.75],
    [4, 0.34, 4, 2.51],
  ],
  rows: [
    ['lore', 'drawer', 'sound', 'film', 'photo', 'loop'],
    ['inspect', 'case', 'walk', 'door'],
    ['prefs', 'hide', 'radio', 'panel', 'light', 'stress'],
  ],
}
const tall = {
  width: 6,
  height: 4,
  rooms: [
    [1.68, 3, 2.64, 1],
    [0, 1, 6, 2],
    [0.89, 0, 4.22, 1],
    [5.11, 0.16, 0.89, 0.68],
  ],
  objects: [
    [0.12, 1.14, 0.52, 1.1],
    [1.16, 1.14, 1.66, 0.55],
    [1.11, 2.15, 1.62, 0.71],
    [4.28, 1.08, 0.61, 0.51],
    [5.37, 1.13, 0.53, 0.83],
    [5.48, 2.1, 0.42, 0.7],
    [1.06, 0.1, 0.72, 0.41],
    [1.82, 3.61, 2.36, 0.29],
  ],
  paths: [
    [3, 3.62, 3, 0.5],
    [3, 0.5, 5.71, 0.5],
    [0.41, 2, 5.57, 2],
  ],
  rows: [
    [null, 'photo', 'light', 'loop', 'stress', 'chase'],
    ['drawer', 'sound', 'film', 'door', 'panel', 'radio'],
    ['lore', 'inspect', 'case', 'walk', 'prefs', 'hide'],
  ],
}

// Keep the player in the corresponding room as the diagram changes shape.
function locate(p, plan) {
  const { x, z, yaw } = p
  const room = z > 5.3 ? 0 : z > -5.3 ? 1 : z > -10.56 ? 2 : 3
  const [left, top, w, h] = plan.rooms[room]
  const thresholds = [8.9, 5.3, -5.3, -10.56, -18.4]
  const along = Math.max(0, Math.min(1, (thresholds[room] - z) / (thresholds[room] - thresholds[room + 1])))
  const across = Math.max(0, Math.min(1, 0.5 + x / [6.3, 13, 6.5, 2.8][room]))
  if (plan === tall && room < 3) return { x: left + across * w, y: top + (1 - along) * h, angle: -yaw }
  return { x: left + along * w, y: top + across * h, angle: Math.PI / 2 - yaw }
}

/** @returns {import('web-fps-engine/ui').UIMapData} */
export function floorPlan(g, selected, { width, height }) {
  const plan = width > height * 1.1 ? (height < 470 ? low : wide) : tall
  const points = new Map()
  plan.rows.forEach((row, i) =>
    row.forEach((id, j) => {
      if (!id) return
      const x = j + (plan === tall ? 0.5 : 1.5)
      const annex = plan === wide && x > 5
      const y = annex ? (i === 0 ? 0.91 : 2.09) : i + 0.5
      points.set(id, { x, y })
    }),
  )
  if (plan !== tall) points.set('chase', { x: plan.width - 0.5, y: plan.height / 2 })
  points.set('save', plan === tall ? { x: 3, y: 3.5 } : { x: 0.5, y: plan.height / 2 })
  return {
    width: plan.width,
    height: plan.height,
    rooms: plan.rooms,
    objects: plan.objects,
    paths: plan.paths,
    markers: STATIONS.map((s) => ({
      id: 'act:guide:' + s.id,
      label: s.num + ' ' + s.title,
      index: s.num,
      active: s.id === selected,
      ...points.get(s.id),
    })),
    player: g.started ? locate(g.fp.state, plan) : undefined,
  }
}
