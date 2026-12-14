// Mobile forward pass. Geometry, transforms, texture bindings and visibility
// bundles are shared with the desktop renderer. The final colour goes directly
// to the swapchain so the tile buffer never needs a full-screen HDR resolve.
import { Matrix4, Frustum, Sphere, Vector3, WebGPUCoordinateSystem } from 'three/webgpu'
import { MeshBank, Packets, TextureLibrary, bg, buffer, vertexFormat } from './gpu-shared.mjs'
import code from './mobile.wgsl'

const api = { Sphere }
const opaqueOrder = (a, b) => a.layer - b.layer || b.distance - a.distance
const blend = {
  color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
}
const additive = { ...blend, color: { ...blend.color, dstFactor: 'one' } }

export class MobilePass {
  constructor(game) {
    const { engine, scene } = game.o
    this.game = game
    const d = (this.device = engine.renderer.backend.device)
    this.context = engine.canvas.getContext('webgpu')
    this.format = navigator.gpu.getPreferredCanvasFormat()
    this.context.configure({
      device: d,
      format: this.format,
      alphaMode: 'opaque',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    })
    const module = d.createShaderModule({ code, label: 'EchoLab mobile' })
    const frame = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
      ],
    })
    const material = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    })
    const layout = d.createPipelineLayout({ bindGroupLayouts: [frame, material] })
    this.programs = Array.from({ length: 8 }, (_, index) => {
      const layer = index % 4
      return d.createRenderPipeline({
        label: 'mobile layer ' + index,
        layout,
        vertex: { module, entryPoint: 'vs', buffers: [vertexFormat] },
        primitive: { cullMode: index >= 4 ? 'none' : 'back' },
        fragment: {
          module,
          entryPoint: ['solid', 'cutout', 'glass', 'glass'][layer],
          targets: [{ format: this.format, blend: layer === 3 ? additive : layer === 2 ? blend : undefined }],
        },
        depthStencil: { format: 'depth24plus', depthCompare: 'less-equal', depthWriteEnabled: layer < 2 },
      })
    })
    this.textures = new TextureLibrary(d, material, (w, h) => new OffscreenCanvas(w, h))
    this.bank = new MeshBank(d, api, this.textures)
    this.entries = this.bank.catalog(scene, game)
    this.data = new Float32Array(48)
    this.view = buffer(d, 'mobile camera', this.data.byteLength, GPUBufferUsage.UNIFORM)
    this.bind = bg(d, frame, [{ buffer: this.bank.table }, { buffer: this.view }])
    this.vp = new Matrix4()
    this.frustum = new Frustum()
    this.eye = new Vector3()
    this.direction = new Vector3()
    this.origin = new Vector3()
    this.pending = []
    this.layout = { colorFormats: [this.format], depthStencilFormat: 'depth24plus' }
    this.packets = new Packets(d, this.bank, this)
  }

  begin(enc) {
    enc.setBindGroup(0, this.bind)
    this.program = this.map = null
  }

  draw(enc, e) {
    const program = this.programs[e.layer + (e.twoSided ? 4 : 0)]
    if (program !== this.program) {
      this.program = program
      enc.setPipeline(program)
    }
    if (e.texture !== this.map) {
      this.map = e.texture
      enc.setBindGroup(1, this.map.bind)
    }
    enc.drawIndexed(e.geo.count, e.count, e.geo.first, e.geo.base, e.id)
  }

  render() {
    const { game: g, device: d, data: m, entries, packets, pending } = this
    const { camera: c, scene, engine, fx } = g.o
    const { width, height } = engine.canvas
    if (this.depth?.width !== width || this.depth?.height !== height) {
      this.depth?.destroy()
      this.depth = d.createTexture({
        size: [width, height],
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      })
      this.depthView = this.depth.createView()
    }
    this.bank.upload(scene, entries)
    this.vp.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.vp, c.coordinateSystem)
    this.vp.toArray(m)
    const e = c.matrixWorld.elements
    this.eye.setFromMatrixPosition(c.matrixWorld).toArray(m, 16)
    m[19] = c.coordinateSystem === WebGPUCoordinateSystem ? 0 : 1
    m[20] = e[0]
    m[21] = e[1]
    m[22] = e[2]
    m[23] = g.lab.ceilingLight.intensity / g.lab.ceilingLight.userData.base
    m[24] = e[4]
    m[25] = e[5]
    m[26] = e[6]
    m[27] = g.settings.brightness
    const spot = g.lab.flash.spot
    spot.getWorldPosition(this.origin).toArray(m, 28)
    m[31] = spot.intensity
    spot.target.getWorldPosition(this.direction)
    this.direction.sub(this.origin).normalize().toArray(m, 32)
    m[35] = fx.night.value
    g.lab.flame.position.toArray(m, 36)
    m[39] = g.lab.flame.intensity
    m[40] = fx.memory.value
    m[41] = fx.stress.value
    m[42] = fx.pulse.value
    m[43] = g.s.progress.power ? 1 : 0
    m[44] = 1 / width
    m[45] = 1 / height
    m[46] = g.profile.vignette
    m[47] = g.lab.fill.intensity
    d.queue.writeBuffer(this.view, 0, m)
    const command = d.createCommandEncoder()
    const pass = command.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: [0.06, 0.1, 0.1, 1],
        },
      ],
      depthStencilAttachment: {
        view: this.depthView,
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    })
    packets.start(entries)
    pending.length = 0
    let draws = 0,
      triangles = 0
    for (const item of entries) {
      if (
        !item.count ||
        (item.node.frustumCulled && !item.self && !this.frustum.intersectsSphere(item.bounds))
      )
        continue
      draws++
      triangles += (item.geo.count * item.count) / 3
      if (item.layer < 2 && !item.self) packets.include(item)
      else {
        item.distance = this.eye.distanceToSquared(item.bounds.center)
        pending.push(item)
      }
    }
    packets.execute(pass)
    this.bank.bind(pass)
    this.begin(pass)
    pending.sort(opaqueOrder)
    for (const item of pending) this.draw(pass, item)
    pass.end()
    d.queue.submit([command.finish()])
    const info = engine.renderer.info.render
    info.drawCalls = draws
    info.triangles = triangles
  }

  dispose() {
    this.depth?.destroy()
    this.view.destroy()
    this.textures.dispose()
    this.bank.dispose()
  }
}
