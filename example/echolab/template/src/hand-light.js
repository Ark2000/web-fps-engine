import * as T from 'three/webgpu'
import { lights, uniform, dot, lightPosition, normalWorld, positionWorld, renderGroup } from 'three/tsl'
import { FlashlightRig, ViewLightMount } from 'web-fps-engine'

// The lens is a finite source. Limit irradiance at each receiving surface,
// not by dimming the entire beam when the crosshair brushes a nearby prop.
function torch(lab, quality) {
  const rig = new FlashlightRig({
    camera: lab.camera,
    color: 0xfff3df,
    intensity: 8.0,
    decay: 0,
    distance: 16,
    angle: 54,
    penumbra: 0.36,
    castShadow: true,
    // The projection must fit between the lens and the closest surface.
    shadowNear: 0.008,
    shadowNormalBias: 0.006,
    shadowBias: -0.000016,
    reflector: { minimumThrow: 0.275, halfDistance: 5.18 },
    maxLagAngle: 0.054,
  }).addTo(lab.scene)
  const { spot } = rig
  const shadow = spot.shadow
  shadow.autoUpdate = false
  if (quality === 'low') shadow.mapSize.set(256, 256)
  return rig
}

// A flame a few centimetres from its own housing needs a finite self-light.
// Share the room's real fixtures, but isolate this close fill to the model.
// Neither it nor the torch's reflected fill can light the room through a wall.
function lightModel(root, sources, renderer) {
  const lit = lights(sources)
  const materials = new Map()
  function isolate(m) {
    if (!m?.isMeshStandardMaterial && !m?.isMeshStandardNodeMaterial) return m
    if (!materials.has(m)) {
      // Preserve bump, tangent, vertex colour and alpha settings on every
      // material group without mutating the inventory or scenery originals.
      const copy = renderer.library.fromMaterial(m.clone())
      copy.lightsNode = lit
      materials.set(m, copy)
    }
    return materials.get(m)
  }
  root.traverse((o) => {
    if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(isolate) : isolate(o.material)
  })
}

export class HandLight {
  constructor(lab, quality) {
    this.bounce = new T.PointLight(0xffdfab, 0, 1, 0)
    this.wick = new T.PointLight(0xffb058, 0, 1, 0)
    this.fill = [lab.fill, ...lab.bulbs, lab.beacon, lab.duty, lab.red, lab.hall, this.bounce, this.wick]
    this.mount = new ViewLightMount({
      offset: { x: -0.085, y: -0.075, z: -0.035 },
      retractAt: 0.43,
      extendAt: 1.15,
      floorY: 0,
    })
    this.shadowOrigin = new T.Vector3()
    this.barrel = new T.Vector3()
    this.axis = new T.Vector3(0, 0, -1)
    this.aim = new T.Quaternion()
    this.q = new T.Quaternion()
    this.flash = torch(lab, quality)
    const flame = (this.flame = new T.PointLight(0xffac56, 0, 5.3, 0))
    // Integrate the flame as a finite emitter. Its close-range power
    // saturates smoothly, and grazing faces retain reflected warmth.
    const v = lightPosition(flame).sub(positionWorld)
    const d2 = dot(v, v)
    const grazing = dot(normalWorld, v.normalize()).clamp(0, 1).oneMinus()
    const wrap = grazing.mul(2.7).div(d2.mul(2.3).add(1)).add(1)
    // Frozen geometry can retain the first object-group intensity. Like
    // Three's analytic lights, refresh radiance once per render pass.
    const tint = new T.Color()
    const energy = uniform(tint)
      .setGroup(renderGroup)
      .onRenderUpdate(() => tint.copy(flame.color).multiplyScalar(flame.intensity))
    flame.colorNode = energy.mul(wrap).div(d2.mul(1.55).add(1).pow(0.43))
    lab.scene.add(flame)
    flame.castShadow = true
    const shadow = flame.shadow
    const size = quality === 'low' ? 128 : 256
    shadow.mapSize.set(size, size)
    shadow.camera.near = 0.009
    shadow.camera.updateProjectionMatrix()
    shadow.normalBias = 0.009
    shadow.bias = -0.00007
    shadow.autoUpdate = false
  }
  update(dt, t, game) {
    const {
      body,
      settings,
      rig,
      hidden,
      s: { kit },
    } = game
    const { flash, flame, bounce, wick } = this
    const { camera: cam, clearance: space } = body
    // Model a switch-off during the initial sidestep. The gameplay mode
    // is already off and no light remains when the eye crosses the door.
    const stowing = hidden && game.view?.route === 'locker:in'
    const fade = hidden ? (stowing ? 1 - T.MathUtils.smoothstep(game.view.inside, 0, 0.4) : 0) : 1
    const mode = fade === 0 ? 'none' : stowing ? body.active : kit.mode
    if (this.fill) {
      // The native material pass evaluates the two model-only fills directly.
      if (!game.o.engine.renderer.native) lightModel(body.root, this.fill, game.o.engine.renderer)
      this.fill = null
    }
    const weights = body.lamps.update(dt, mode)
    const torch = weights.x
    const fire = weights.y + weights.z
    const burning = fire > 0
    const draw = body.root.visible && body.held.root.visible
    const model = draw ? body.active : 'none'
    const lantern = model === 'lantern'
    flash.battery = kit.battery
    flash.lowBatteryAt = settings.reducedFlash ? 0 : 0.15
    flash.sway = (game.compare?.view ?? rig).tune.motionScale
    flash.lag = 25 / Math.max(0.001, flash.sway)
    flash.setOn(torch > 0 || mode === 'torch')
    // The room is lit from free space around the eye. A lowered, hidden
    // or wall-compressed prop cannot carry a source behind the scenery.
    const mount = this.mount.update(dt, cam, game.lab.world)
    flash.update(dt, t, rig.state.bobWeight, mount.origin, mount.distance)
    const tool = model === 'torch' ? body.tools.torch : null
    if (tool) {
      // Keep the visible barrel aligned with its target, independently
      // of the virtual light. Its lens remains a model-space anchor.
      tool.getWorldPosition(this.barrel)
      cam.worldToLocal(this.barrel).multiplyScalar(-1)
      this.barrel.z -= Math.max(0.125, space.beam)
      this.aim.copy(cam.quaternion)
      if (this.barrel.z < -0.00001)
        this.aim.multiply(this.q.setFromUnitVectors(this.axis, this.barrel.normalize()))
      tool.parent.getWorldQuaternion(this.q)
      tool.quaternion.copy(this.q.invert()).multiply(this.aim)
      tool.localToWorld(body.emitter.set(0, 0, -0.17))
    }
    flash.spot.intensity *= torch * fade
    flash.spot.visible = true
    flash.spot.shadow.needsUpdate = flash.spot.intensity > 0
    const power = settings.reducedFlash ? 1 : 0.96 + 0.039 * Math.sin(t * 17.6) + 0.025 * Math.cos(t * 11)
    const litModel = lantern || model === 'lighter'
    flame.position.copy(mount.origin)
    flame.distance = 2.65 + (burning ? (2.65 * weights.y) / fire : 0)
    flame.intensity = (7.55 * weights.y + 3.92 * weights.z) * power * fade
    // A cube shadow costs six scene passes. Wick flicker changes radiance,
    // not occlusion. Retain the map for sub-texel idle motion, but always
    // refresh for the door, drawer, a moving actor or a change of source.
    if (burning) {
      const { door, drawer } = game.s.progress
      if (
        this.lastMode !== mode ||
        this.shadowOrigin.distanceToSquared(flame.position) > 0.006 ** 2 ||
        this.door !== door ||
        this.drawer !== drawer ||
        game.threat.active ||
        game.top ||
        t - this.shadowTime > 0.19 ||
        t < this.shadowTime
      ) {
        this.shadowTime = t
        this.door = door
        this.drawer = drawer
        this.shadowOrigin.copy(flame.position)
        flame.shadow.needsUpdate = true
      }
    } else flame.shadow.needsUpdate = !!game.threat.vision && mode === 'none' && !hidden
    this.lastMode = mode
    wick.position.copy(litModel ? body.emitter : flame.position)
    wick.intensity = litModel ? (lantern ? 3.7 : 3.1) * power * fade : 0
    if (!burning) body.wick.visible = body.fire.visible = false
    wick.updateMatrixWorld()
    if (model === 'lighter') {
      // Warm return from the lit windscreen, grazing the case's rolled
      // edge. Only the equipment materials see this model-local light.
      body.tools.lighter.localToWorld(bounce.position.set(0.047, 0.059, 0.025))
      bounce.intensity = 2.48 * power * fade
    } else {
      bounce.position
        .set(0.17, 0.21, -0.16)
        .multiplyScalar(space.scale)
        .applyQuaternion(cam.quaternion)
        .add(cam.position)
      bounce.intensity = tool ? (2.6 + 1.7 * space.near) * fade : lantern ? 1.17 * power * fade : 0
    }
    bounce.color.setHex(tool ? 0xffefd2 : 0xffb66d)
    bounce.updateMatrixWorld()
  }
}
