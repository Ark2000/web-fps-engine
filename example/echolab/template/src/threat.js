import { REEL } from './profile.js'
import { boothWalk } from './tracks.js'
import { NavGraph, StalkerAI, Director } from 'web-fps-engine/ai'
import { MASK_SIGHT, MASK_SOLID, clamp } from 'web-fps-engine'
import { V, group, sphere, box, material, cyl, M, ring, tube, batch, pi } from './art.js'
import { rod } from './fixtures.js'

// Sample free navigation space from the actual collision world. Paths stop at
// the south arch. The safe-room boundary stays valid when props move.
function floorPlan(world, doorID) {
  const graph = new NavGraph(),
    indices = new Map(),
    step = 0.431
  const closed = world.colliders[doorID].enabled
  world.setEnabled(doorID, false)
  const key = (i, j) => i + 80 * j
  for (let j = -41; j <= 10; j++)
    for (let i = -14; i <= 14; i++) {
      const x = i * step,
        z = j * step
      if ((z < -10.4 && Math.abs(x) > 1.21) || (z < -5.16 && Math.abs(x) > 2.92)) continue
      if (world.blocked(x, 0.035, z, 0.304, 1.74, MASK_SOLID)) continue
      const id = graph.addNode(x, 0, z)
      indices.set(key(i, j), id)
      for (const [dx, dz] of [
        [-1, 0],
        [0, -1],
        [-1, -1],
        [1, -1],
      ]) {
        const nb = indices.get(key(i + dx, j + dz))
        if (nb === undefined) continue
        if (
          dx &&
          dz &&
          world.blocked(x + step * dx * 0.5, 0.035, z + step * dz * 0.5, 0.31, 1.73, MASK_SOLID)
        )
          continue
        graph.connect(id, nb, true)
      }
    }
  world.setEnabled(doorID, closed)
  return graph
}
function figure(scene) {
  const root = group(scene),
    trunk = group(root, 0, 0.961, 0)
  const coat = material(0x33372d, 0.821, 0.09, 'tin'),
    gaiter = material(0x191c1c, 0.753)
  const head = group(trunk, 0, 0.68, 0.055)
  head.userData.live = true
  sphere(head, coat, 0, 0.06, 0, 0.135, 0.189, 0.15)
  sphere(head, gaiter, 0, 0.048, 0.102, 0.115, 0.133, 0.081)
  for (let i of [-1, 1]) {
    cyl(head, M.iron, 0.062 * i, 0.066, 0.173, 0.047, 0.039, 'z')
    cyl(head, M.black, 0.062 * i, 0.066, 0.196, 0.037, 0.017, 'z')
    sphere(head, M.brass, 0.062 * i, 0.069, 0.201, 0.013, 0.011, 0.008)
    sphere(head, M.ivory, 0.062 * i + 0.011, 0.083, 0.202, 0.009, 0.004, 0.005)
    ring(head, M.iron, 0.062 * i, 0.066, 0.203, 0.041, 0.005)
    cyl(head, coat, 0.127 * i, 0.059, 0, 0.081, 0.07, 'x')
  }
  cyl(head, gaiter, 0, -0.031, 0.178, 0.064, 0.11, 'z')
  cyl(head, M.grate, 0, -0.031, 0.234, 0.056, 0.007, 'z')
  ring(head, M.iron, 0, -0.031, 0.239, 0.059, 0.007)
  cyl(trunk, coat, 0, 0.231, 0, 0.219, 0.756, 'y', 0.279, 12).scale.z = 0.693
  sphere(trunk, coat, 0, 0.486, 0, 0.265, 0.157, 0.162)
  // An old, damp inspection coat. The radio lead and off-centre lapels make
  // the figure readable even when only a fluorescent rim catches it.
  cyl(trunk, coat, 0, 0.034, 0.003, 0.253, 0.392, 'y', 0.293, 18).scale.z = 0.728
  cyl(trunk, gaiter, 0, 0.543, 0.028, 0.168, 0.158, 'y', 0.195, 16).scale.z = 0.84
  for (let i of [-1, 1]) {
    const lapel = box(trunk, coat, i * 0.089, 0.46, 0.139, 0.118, 0.244, 0.054, 0.019)
    lapel.rotation.z = -i * 0.41
    box(trunk, coat, 0.128 * i, 0.062, 0.153, 0.136, 0.168, 0.044, 0.014).rotation.z = -i * 0.09
    box(trunk, gaiter, 0.128 * i, 0.119, 0.178, 0.14, 0.038, 0.011, 0.005).rotation.z = -i * 0.09
    tube(
      trunk,
      gaiter,
      [
        [i * 0.189, 0.511, 0.051],
        [i * 0.194, 0.397, 0.102],
        [i * 0.204, 0.207, 0.111],
        [i * 0.184, 0.116, 0.127],
      ],
      0.014,
    )
  }
  const belt = cyl(trunk, gaiter, 0, 0.152, 0, 0.266, 0.068, 'y', 0.269, 20)
  belt.scale.z = 0.743
  box(trunk, M.iron, 0.009, 0.152, 0.205, 0.083, 0.051, 0.016, 0.004)
  box(trunk, M.black, 0, 0.241, 0.181, 0.014, 0.65, 0.01)
  for (let i = 0; i < 5; i++) cyl(trunk, M.iron, 0.014, 0.036 + i * 0.092, 0.19, 0.009, 0.009, 'z')
  box(trunk, M.ivory, -0.118, 0.373, 0.178, 0.077, 0.042, 0.008).rotation.z = -0.13
  box(trunk, M.red, -0.134, 0.381, 0.184, 0.045, 0.009, 0.004).rotation.z = -0.13
  tube(
    trunk,
    gaiter,
    [
      [0.144, 0.488, 0.163],
      [0.213, 0.409, 0.151],
      [0.26, 0.426, 0.095],
      [0.29, 0.523, -0.028],
      [0.193, 0.562, -0.123],
      [0.118, 0.382, -0.186],
    ],
    0.013,
    24,
  )
  box(trunk, gaiter, 0, 0.33, -0.187, 0.274, 0.42, 0.124, 0.032)
  batch(head)
  const limbs = []
  for (let i of [-1, 1]) {
    const leg = group(trunk, i * 0.119, 0.002, 0)
    leg.userData.live = true
    rod(leg, gaiter, [0, 0, 0], [0, -0.493, 0], 0.084, 0.116)
    const shin = group(leg, 0, -0.47, 0)
    shin.userData.live = true
    rod(shin, gaiter, [0, 0, 0], [0, -0.413, -0.044], 0.064, 0.082)
    sphere(shin, M.black, 0, -0.406, 0.004, 0.082, 0.076, 0.161)
    sphere(shin, gaiter, 0, -0.015, 0.026, 0.089, 0.091, 0.083)
    cyl(shin, M.black, 0, -0.307, -0.028, 0.086, 0.205, 'y', 0.075)
    box(shin, M.rubber, 0, -0.452, 0.018, 0.157, 0.036, 0.279, 0.014)
    ring(shin, M.iron, 0, -0.226, -0.021, 0.083, 0.005, 'y')
    const arm = group(trunk, 0.222 * i, 0.524, 0)
    arm.userData.live = true
    sphere(arm, coat, 0.003 * i, -0.027, 0, 0.103, 0.121, 0.102)
    rod(arm, coat, [0, 0, 0], [i * 0.062, -0.38, 0.03], 0.069, 0.095)
    const elbow = group(arm, i * 0.062, -0.364, 0.03)
    elbow.userData.live = true
    sphere(elbow, coat, 0, 0, 0, 0.073, 0.082, 0.075)
    rod(elbow, coat, [0, 0, 0], [i * 0.028, -0.302, 0.044], 0.061, 0.074)
    rod(elbow, gaiter, [i * 0.022, -0.262, 0.039], [i * 0.034, -0.345, 0.05], 0.049, 0.063)
    sphere(elbow, gaiter, i * 0.031, -0.379, 0.057, 0.046, 0.078, 0.059)
    for (let j = 0; j < 4; j++) {
      const dz = 0.018 + j * 0.024
      rod(
        elbow,
        gaiter,
        [i * 0.028, -0.391, dz],
        [i * 0.022, -0.488 + 0.013 * Math.abs(j - 1), dz + 0.021],
        0.01,
        0.013,
      )
    }
    rod(elbow, gaiter, [0, -0.354, 0.078], [-i * 0.012, -0.408, 0.143], 0.014, 0.021)
    for (const part of [leg, shin, arm, elbow]) batch(part)
    limbs.push({ leg, shin, arm, elbow, i })
  }
  batch(trunk)
  root.visible = false
  return {
    root,
    walk(t, a) {
      trunk.rotation.x = 0.104 + a * 0.085
      trunk.position.y = 0.956 + 0.025 * Math.sin(t * 2) * a
      head.rotation.z = 0.1 + 0.085 * Math.sin(t * 0.6)
      head.rotation.y = 0.16 * Math.sin(t * 0.47)
      trunk.rotation.z = 0.034 * Math.cos(t + 0.42) * a
      trunk.rotation.y = 0.058 * Math.cos(t + 0.21) * a
      for (const { leg, shin, arm, elbow, i } of limbs) {
        leg.rotation.x = i * Math.cos(t) * a * 0.56
        shin.rotation.x = Math.max(0, -i * Math.sin(t)) * 0.661 * a
        arm.rotation.x = -leg.rotation.x * 0.81 - 0.21
        arm.rotation.z = i * 0.106
        elbow.rotation.x = -0.22 - a * (0.45 + 0.221 * i * Math.cos(t))
        elbow.rotation.z = -0.122 * i
      }
    },
  }
}
export class Threat {
  constructor(lab) {
    this.lab = lab
    this.graph = floorPlan(lab.world, lab.doorBody)
    this.director = new Director()
    this.model = figure(lab.scene)
    this.head = V()
    this.reset()
  }
  reset() {
    this.ai = new StalkerAI(this.graph, {
      patrolSpeed: 0.85,
      chaseSpeed: 2.474,
      searchSpeed: 1.314,
      loseSightSec: 2.92,
      searchSec: 6.13,
    })
    this.active = false
    this.vision = null
    this.grace = 0
    this.alert = 0
    this.tickAt = 0
    this.gait = 0
    this.sinceStep = 0
    this.lastSeen = 0
    this.lost = 0
    this.hideTime = 0
    this.danger = 0
    this.model.root.visible = false
    this.director.startTruce(1)
  }
  // The actor in a recording never starts a chase or disturbs an existing
  // encounter. The simulation is frozen during the camera track.
  replay(time) {
    if (this.active || this.vision) return
    const x = boothWalk.x(time)
    const root = this.model.root
    root.visible = x > -6.85 && x < -2.93
    if (!root.visible) return
    root.position.set(x, 0, boothWalk.z)
    root.rotation.y = 1.44 - 0.392 * Math.exp(-((x + 4.647) ** 2) / 0.103)
    this.model.walk(((time - boothWalk.first) * pi) / boothWalk.period, 0.75)
  }
  spawn(x, z, grace = 3.31, mode = 'chase') {
    this.reset()
    this.active = true
    this.grace = grace
    Object.assign(this.ai.pos, { x, z })
    this.ai.transition(mode)
    this.director.addHeat(0.48)
  }
  // A brief silhouette in free, visible space. It does not create an AI
  // target, block the path, harm the player or survive a light switch.
  glimpse(g) {
    if (this.active || g.hidden || g.s.kit.mode !== 'none') return
    const p = g.fp.state
    const camera = g.o.camera
    const side = Math.min(0.49, Math.atan(camera.aspect * Math.tan((camera.fov * pi) / 360)) * 0.68)
    for (const offset of [-side, side, -side * 0.53, side * 0.53, 0])
      for (const distance of [4.63, 3.34, 2.51]) {
        const x = p.x - Math.sin(p.yaw + offset) * distance
        const z = p.z - Math.cos(p.yaw + offset) * distance
        if (this.lab.world.blocked(x, 0.015, z, 0.354, 1.86, MASK_SOLID)) continue
        if (!this.lab.world.lineOfSight(g.o.camera.position, V(x, 1.49, z), MASK_SIGHT, 0.112)) continue
        this.vision = { x, z, t: 0 }
        this.model.root.position.set(x, 0, z)
        this.model.root.rotation.y = Math.atan2(p.x - x, p.z - z)
        return
      }
  }
  hear(target, range) {
    if (!this.active || this.grace > 0) return
    const a = this.ai
    if (Math.hypot(a.pos.x - target.x, a.pos.z - target.z) > range) return
    if (a.state !== 'chase') a.transition('investigate')
    this.alert = 3.25
    a.setTarget(target.x, 0, Math.min(target.z, 4.249))
  }
  update(dt, g) {
    const p = g.fp.state,
      e = this.ai,
      q = e.pos
    this.grace = Math.max(0, this.grace - dt)
    if (!this.active) {
      this.danger = 0
      const v = this.vision
      if (v) {
        v.t += dt
        const dx = v.x - p.x,
          dz = v.z - p.z,
          d = Math.hypot(dx, dz)
        const watched = (dx * g.dir.x + dz * g.dir.z) / Math.max(d, 0.001) > 0.97
        if (g.s.kit.mode !== 'none' || g.hidden || d < 1.9 || v.t > (watched ? 0.79 : 1.74)) {
          this.vision = null
        } else {
          this.model.root.rotation.y += dt * 0.167
          this.model.walk(v.t * pi * 0.26, 0.05)
        }
      }
      this.model.root.visible = !!this.vision
      return
    }
    if (p.z > REEL.escapeThreshold) {
      this.reset()
      if (g.s.progress.reel) g.check('chase')
      g.caption('这里的门能隔绝脚步声。', 2.7)
      return
    }
    this.head.set(q.x, 1.62, q.z)
    const d = Math.hypot(q.x - p.x, q.z - p.z)
    const seen =
      !g.hidden && d < 10.8 && this.lab.world.lineOfSight(this.head, g.o.camera.position, MASK_SIGHT, 0.13)
    const close = d < 2.65
    this.alert = Math.max(0, this.alert - dt)
    this.lastSeen = seen ? 0 : this.lastSeen + dt
    this.tickAt -= dt
    e.stateTime += dt
    const h = g.hidden
    this.hideTime = h ? this.hideTime + dt : 0
    if (!this.grace) {
      if (
        seen &&
        (d < 4.9 || e.state === 'chase' || p.sprint || g.s.kit.mode !== 'none' || this.alert > 0.1)
      ) {
        if (e.state !== 'chase') g.sound.play('distant_groan', 0.46, this.head)
        e.transition('chase')
      } else if (!seen && e.state === 'chase' && this.lastSeen > e.tune.loseSightSec) e.transition('search')
      if (h && this.hideTime > 2.7 && d < 2.8 && !g.hold && g.s.vitals.stress > 0.68 && this.hideTime < 6) {
        this.hear(p, 3.5)
        if (d < 1.215 && this.hideTime > 4) {
          g.caught()
          return
        }
      }
      if (h && this.hideTime > 4.8 && g.breathSuccess) e.transition('retreat')
      const beforeX = q.x,
        beforeZ = q.z
      if (this.tickAt <= 0) {
        this.tickAt = 0.618
        if (e.state === 'retreat') {
          if (q.z < -3.75) {
            this.reset()
            return
          }
          e.setTarget(0.324, 0, -4.38)
        } else if (e.state === 'chase' && (seen || e.memory.valid === false)) {
          e.setTarget(p.x, 0, Math.min(4.183, p.z))
        } else if (e.state === 'search' && e.stateTime > e.tune.searchSec) {
          e.transition('patrol')
        } else if (e.state === 'patrol' || (e.state === 'search' && !e.memory.valid)) {
          const aim = [
            [0.2, 2.3],
            [4.533, -2.402],
            [-3.571, -2.39],
            [0.133, -4.07],
          ][Math.floor(g.s.elapsed / 5.3) % 4]
          e.setTarget(aim[0], 0, aim[1])
        } else if (e.state === 'investigate' && !this.alert && e.stateTime > 3.66) e.transition('search')
      }
      const speed =
        e.state === 'chase'
          ? e.tune.chaseSpeed
          : e.state === 'patrol'
            ? e.tune.patrolSpeed
            : e.tune.searchSpeed
      if (seen && e.state === 'chase' && d < 2.63) {
        const dx = (p.x - q.x) / Math.max(0.01, d),
          dz = (p.z - q.z) / Math.max(0.01, d)
        q.x += dx * speed * dt
        q.z += dz * speed * dt
        e.yaw = Math.atan2(dx, dz)
      } else if (e.stepAlongPath(dt, speed)) {
        if (e.state === 'search') e.memory.valid = false
      }
      this.lab.world.resolveCircle(q, 0.235, 0.01, 1.683)
      const walked = Math.hypot(q.x - beforeX, q.z - beforeZ)
      this.sinceStep += walked
      this.gait += walked * 4.58
      if (this.sinceStep > 0.665) {
        this.sinceStep %= 0.665
        const handle = g.sound.play('scrape', 0.56, this.head, 0.74 + 0.26 * Math.random())
        if (handle && g.sound.engine) g.sound.engine.occlude(handle, seen ? 0.015 : 0.63)
        g.sound.play('footstep_metal', 0.574, this.head, 0.695)
        if (g.settings.soundHints && d < 4.19 && !g.sub) g.soundCue('[ 拖行声靠近 ]', 1.1)
      }
      // Keep the pursuit, walk cycle and footsteps live through egress.
      // Capture resumes on the same tick as control of the player's feet.
      if (seen && d < 0.748 && !h && !g.feetLocked) {
        g.caught()
        return
      }
    }
    this.director.update(dt, clamp(1 - d / 9))
    this.danger = clamp((1 - d / 11) * 0.87 + this.director.tension * 0.27 + (close ? 0.18 : 0))
    this.model.root.visible = true
    this.model.root.position.copy(q)
    this.model.root.rotation.y = e.yaw
    this.model.walk(this.gait, this.grace ? 0.12 : e.state === 'chase' ? 1 : 0.55)
  }
}
