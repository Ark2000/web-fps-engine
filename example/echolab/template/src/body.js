import { LatheGeometry, Vector2 } from 'three/webgpu'
import { ViewModel, Spring, clamp, ease, gripReach } from 'web-fps-engine'
import { doorContact, doorFace, DRAWER } from './door.js'
import { M, V, group, mesh, haze } from './art.js'
import { makeItem } from './objects.js'
import { CarryClearance, frameTool, LampMix, STOW } from './carry.js'

// The wick and luminous core stay seated while the tip sways in the draft.
function flame(parent, width, height, offset) {
  const shape = [
    [0, 0],
    [0.61, 0.055],
    [0.96, 0.2],
    [1, 0.34],
    [0.87, 0.51],
    [0.56, 0.71],
    [0.26, 0.89],
    [0, 1],
  ]
  const g = new LatheGeometry(
    shape.map(([x, y]) => new Vector2(x * width, y * height)),
    16,
  )
  const tip = mesh(parent, g, M.hot)
  const core = mesh(parent, g, M.bulb, 0, 0, offset)
  core.scale.set(0.67, 0.6, 0.65)
  return tip
}

// The camera owns a single equipment layer. Only the three actual lamps
// are mounted here. Interaction anchors are world-space vectors.
export class Body {
  constructor(camera) {
    this.camera = camera
    this.clearance = new CarryClearance()
    this.lamps = new LampMix()
    this.root = group(camera)
    this.held = new ViewModel({
      offset: V(),
      sway: 0.83,
      maxSway: 0.132,
      bob: 0.82,
      equipFrequency: 20,
    })
    this.root.add(this.held.root)
    this.rig = group()
    this.tools = {}
    for (const id of ['torch', 'lighter', 'lantern']) {
      const m = (this.tools[id] = makeItem(id, true))
      m.visible = false
      this.rig.add(m)
    }
    const fire = (this.fire = group(this.tools.lighter, 0.005, 0.045, 0))
    this.flare = flame(fire, 0.0068, 0.045, 0.003)
    haze(fire, 0, 0.02, 0, 0.092, 0.112, '#ffb04a', 0.34)
    const wick = (this.wick = group(this.tools.lantern, 0, -0.045, 0))
    this.glow = flame(wick, 0.013, 0.057, 0.007)
    haze(wick, 0, 0.028, 0.031, 0.269, 0.347, '#ff983b', 0.245)
    this.emitter = V()
    this.held.setModel(this.rig)
    this.worldTarget = V()
    this.goal = V()
    this.reachOrigin = V(0.358, -0.4, 0.089)
    this.swing = new Spring(0, 9, 0.78)
    this.lift = new Spring(0, 18, 0.87)
    this.timer = this.duration = 0
    this.type = ''
    this.active = this.mounted = 'none'
    this.root.traverse((o) => {
      o.castShadow = false
      o.receiveShadow = false
    })
  }
  reach(id, point, duration = 0.76) {
    this.worldTarget.copy(point)
    const handoff = this.timer < this.duration && (id === 'passage' || id === 'door' || id === 'drawer')
    this.timer = handoff ? duration * 0.47 : 0
    this.type = id
    this.duration = duration
    this.followed = false
    this.held.useImpulse(0.34)
  }
  hit(amt = 0.37) {
    this.lift.kick(-amt * 0.018)
  }
  reset() {
    this.clearance.reset()
    this.lamps.reset()
    this.root.scale.setScalar(1)
    this.duration = this.timer = 0
    this.active = this.mounted = 'none'
    this.held.reset()
    for (const m of Object.values(this.tools)) m.visible = false
    this.swing.reset()
    this.lift.reset()
  }
  contact(dt, { drag, lab, s }) {
    if (drag) {
      this.followed = true
      this.timer = Math.min(this.duration * 0.534, this.timer + dt * 1.78)
      this.worldTarget.copy(drag.contact)
    } else this.timer += dt
    if (this.timer >= this.duration) return 0
    const key = this.type === 'unlock'
    const turn = this.type === 'door' || this.type === 'passage'
    if (key && !drag) lab.live.key.getWorldPosition(this.worldTarget)
    if (turn && !this.followed) {
      const face = doorFace(this.camera.position.z)
      const grip = this.type === 'passage' ? 1 : ease(clamp((s.progress.door - 0.16) / 0.32, 0, 1))
      doorContact(this.worldTarget, s.progress.door, face, grip)
    }
    if (this.type === 'locker') lab.live.lockerPull.getWorldPosition(this.worldTarget)
    if (this.type === 'drawer')
      this.worldTarget.set(lab.live.drawer.position.x + DRAWER.grip, 0.764, DRAWER.z)
    // Bias the carry down slightly over a close pull. The contact itself
    // stays on the hardware, independent of the camera's projection.
    this.camera.worldToLocal(this.goal.copy(this.worldTarget))
    const reach = gripReach(this.goal, this.reachOrigin, 0.895)
    const phase = this.timer / this.duration
    return Math.min(1, reach) * ease(phase / 0.345) * (1 - ease((phase - 0.665) / 0.335))
  }
  // Read the latest selection each tick. No queued callbacks can revive a
  // discarded tool after a quick reselect, locker transition or reset.
  select(mode) {
    const held = this.held
    if (held.state === 'holstered') {
      if (mode === 'none') {
        if (this.tools[this.mounted]) this.tools[this.mounted].visible = false
        this.active = this.mounted = 'none'
        return
      }
      if (this.tools[this.mounted]) this.tools[this.mounted].visible = false
      this.active = this.mounted = mode
      this.tools[mode].visible = true
      held.lower.reset(STOW)
    } else if (mode !== this.mounted) {
      if (held.state !== 'holstering') {
        held.lower.damping = 0.7
        held.holster()
      }
      return
    } else if (held.state !== 'holstering') return
    held.lower.damping = 1
    held.equip()
  }
  tick(dt, t, game, motion) {
    const { s, settings, rig, lab } = game
    const lowered = game.view?.lowered ?? (game.hidden || game.sequence?.isPlaying || game.top ? 1 : 0)
    this.root.visible = lowered < 0.995
    // On entry the gameplay switch clears immediately. Let the outgoing
    // lamp finish its downward travel before the locker door shuts.
    const mode = game.hidden && game.view?.route === 'locker:in' ? this.active : s.kit.mode
    const draw = !!this.tools[mode] && this.root.visible
    const space = this.clearance
    if (this.tools[mode] || (this.root.visible && this.held.root.visible)) space.update(dt, lab)
    else space.reset()
    const desired = draw ? mode : 'none'
    this.select(desired)
    const ms = (this.held.motionScale = (game.compare?.view ?? rig).tune.motionScale)
    const input = {
      ...motion,
      bobWeight: rig.state.bobWeight,
      bobPhase: rig.state.bobPhase,
      speed: rig.state.speed,
    }
    this.held.update(dt, input)
    if (this.held.state === 'holstered' && this.mounted !== 'none') {
      this.select(desired)
      if (this.held.root.visible) this.held.update(0, input)
    }
    const dip = this.contact(dt, game)
    const lift = this.lift.update(dt)
    this.fire.visible = this.active === 'lighter'
    this.wick.visible = this.active === 'lantern'
    if (!this.held.root.visible) {
      this.root.scale.setScalar(space.scale)
      return
    }
    this.swing.target =
      this.held.swayYaw.value * 0.48 + Math.sin(rig.state.bobPhase) * rig.state.bobWeight * 0.028 * ms
    const sway = this.swing.update(dt)
    const pv = this.held.pivot
    const y = (lift - dip * 0.012) * ms - lowered * 0.64
    const low = this.held.lower.value
    frameTool(pv, this.mounted, this.camera, space.near, sway, low, space)
    pv.position.y += y
    space.fit(lab, pv.position, this.mounted)
    this.root.scale.setScalar(space.scale)
    const flicker = settings.reducedFlash ? 0 : 0.12 * Math.sin(23 * t) + 0.062 * Math.sin(t * 41)
    this.flare.scale.y = 1 + flicker
    this.flare.rotation.z = 0.35 * flicker - sway * 0.8
    this.glow.scale.y = 1 + 0.41 * flicker
    this.glow.rotation.z = 0.16 * flicker - sway * 0.4
    if (this.fire.visible) this.fire.localToWorld(this.emitter.set(0, 0.021, 0))
    if (this.wick.visible) this.wick.localToWorld(this.emitter.set(0, 0.024, 0))
  }
}
