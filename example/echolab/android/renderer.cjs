const { MeshBank, texels } = require('../template/src/gpu-shared.mjs')
const white = {
  image: { width: 1, height: 1, data: new Uint8Array([255, 255, 255, 255]) },
  isDataTexture: true,
  version: 0,
}
module.exports = (api, canvas, T, g, p) => {
  global.GPUBufferUsage = { VERTEX: 1, INDEX: 2, STORAGE: 4, COPY_DST: 8 }
  const maps = new Map()
  const textures = {
    get(input) {
      const t = input || white
      let r = maps.get(t)
      if (!r) {
        r = { id: maps.size, version: -1 }
        maps.set(t, r)
      }
      if (r.version !== t.version) {
        const { width, height } = t.image
        api.upload(r.id, width, height, texels(t, canvas.createCanvas))
        r.version = t.version
      }
      return r
    },
  }
  const device = {
    createBuffer: ({ size, usage }) => ({ size, usage }),
    queue: {
      writeBuffer(b, offset, data) {
        if (b.usage & 3) api.geometry(b.usage & 3, offset, data)
      },
    },
  }
  const bank = new MeshBank(device, T, textures),
    world = bank.catalog(g.o.scene, g)
  const eye = new T.Vector3(),
    vp = new T.Matrix4(),
    frustum = new T.Frustum()
  const pos = new T.Vector3(),
    dir = new T.Vector3(),
    light = new T.PerspectiveCamera(105, 1, 0.05, 32)
  const m = new Float32Array(96),
    items = new Uint32Array(3072 * 8),
    visible = []
  let stageList,
    hud = -1,
    lastStage = false,
    exposure = 1
  const empty = Buffer.alloc(0)
  return (ev) => {
    const stage = g.top === 'inspect' || g.top === 'bag',
      s = g.ui.stage
    const scene = stage ? s.scene : g.o.scene,
      c = stage ? s.cam : g.o.camera
    if (stage && (!stageList || !lastStage || s.dirty)) {
      stageList = bank.catalog(scene)
      s.dirty = false
    }
    lastStage = stage
    const list = stage ? stageList : world
    bank.upload(scene, list)
    c.updateMatrixWorld()
    vp.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
    frustum.setFromProjectionMatrix(vp, c.coordinateSystem)
    vp.toArray(m)
    const e = c.matrixWorld.elements,
      fx = g.o.fx,
      q = g.profile
    eye.setFromMatrixPosition(c.matrixWorld).toArray(m, 16)
    m[19] = stage ? 1 : 0
    m.set(e.slice(0, 3), 20)
    m[23] = g.lab.ceilingLight.intensity / g.lab.ceilingLight.userData.base
    m.set(e.slice(4, 7), 24)
    m[27] = g.settings.brightness
    const spot = g.lab.flash.spot
    spot.getWorldPosition(pos).toArray(m, 28)
    m[31] = spot.intensity
    spot.target.getWorldPosition(dir)
    dir.sub(pos).normalize().toArray(m, 32)
    m[35] = fx.night.value
    g.lab.flame.position.toArray(m, 36)
    m[39] = g.lab.flame.intensity
    m[40] = fx.memory.value
    m[41] = fx.stress.value
    m[42] = fx.pulse.value
    m[43] = +g.s.progress.power
    const w = Math.round(ev[0] * q.scale),
      h = Math.round(ev[1] * q.scale)
    g.o.pipeline.renderWidth = w
    g.o.pipeline.renderHeight = h
    m.set([w, h, q.vignette, g.lab.fill.intensity], 44)
    m.set(
      [
        +q.bump,
        +q.mirror,
        +q.shadows,
        +q.beam,
        +q.ao,
        +q.bloom,
        q.grain,
        fx.lens.value,
        +q.aberration,
        g.now,
        q.mirrorScale,
        +q.finePost,
      ],
      48,
    )
    if (!spot.intensity) {
      pos.set(-2.14, 2.88, -2.83)
      dir.set(0.35, -1, 0.4)
    }
    light.position.copy(pos)
    light.lookAt(dir.add(pos))
    light.updateMatrixWorld()
    vp.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse).toArray(m, 64)
    exposure +=
      ((q.autoExposure ? Math.min(1.85, 1.18 / Math.max(0.5, m[23] + m[31] * 0.06)) : 1) - exposure) * 0.035
    m[60] = q.autoExposure ? exposure : 1
    m[61] = +q.direct
    m[62] = p.hud.width
    m[63] = p.hud.height
    const stick = g.input.touch?.stick,
      base = g.ui.stick
    m[82] = 0
    if (!g.top && base && stick?.active)
      m.set([base.x, base.y, g.input.rates.radius, 0, stick.x, -stick.y], 80)
    visible.length = 0
    for (const i of list) {
      if (!i.count) continue
      i.onScreen = !i.node.frustumCulled || i.self || frustum.intersectsSphere(i.bounds)
      if (!i.onScreen && !q.shadows && !q.mirror) continue
      i.distance = eye.distanceToSquared(i.bounds.center)
      visible.push(i)
    }
    visible.sort(
      (a, b) => a.layer - b.layer || (a.layer >= 2 ? b.distance - a.distance : a.distance - b.distance),
    )
    let j = 0
    for (const i of visible) {
      items[j++] = i.geo.count
      items[j++] = i.count
      items[j++] = i.geo.first
      items[j++] = i.geo.base
      items[j++] = i.id
      items[j++] = i.texture.id
      items[j++] = i.layer + (i.twoSided ? 4 : 0)
      items[j++] = +i.onScreen | (i.casts ? 2 : 0) | (i.skip || i.model ? 0 : 4)
    }
    const pixels = hud !== p.hudRevision ? p.hud.data() : empty
    hud = p.hudRevision
    api.draw(m, list.rows, items.subarray(0, j), pixels)
  }
}
