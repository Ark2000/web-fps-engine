import common from './shaders/common.wgsl'
import geometry from './shaders/geometry.wgsl'
import pyramid from './shaders/pyramid.wgsl'
import visibility from './shaders/visibility.wgsl'
import post from './shaders/post.wgsl'
import hud from './shaders/hud.wgsl'
import { clear, clearZ, mipShader, moduleFor, Resources } from './device'
import { Counters, COUNTERS, solidDepthMask, type GpuSample } from './counters'
import { Shape, topologies } from './geometry'
import { LightGrid } from './lighting'
import { bakeGrounding } from './occlusion'
import { SceneWriter, STRIDE, type Point } from './scene'
import { Residency } from './stream'

export interface RendererOptions {
  width: number
  height: number
  output: GPUTextureFormat
  shadowSize: number
  lodPixels: number
  reflectionSteps: number
  pageLimit: number
  lightsPerCluster: number
  occlusion?: boolean
  grid: { min: Point; max: Point; step: Point }
}
export interface Artwork {
  signs: Uint8Array<ArrayBuffer>
  products: Uint8Array<ArrayBuffer>
}
export interface Camera {
  eye: Point
  look: Point
  fov: number
  seconds: number
  /** Indirect, fixture, emergency and flashlight scales. */
  power: [number, number, number, number]
  fog: [number, number, number, number]
  forecast?: Point
}
export interface Submission {
  ready: Promise<GpuSample>
  draws: number
  switches: number
  passes: number
  computePasses: number
  prepMs: number
  stream: ReturnType<Residency['update']>
}
interface Pass {
  pipeline: GPURenderPipeline
  group: GPUBindGroup
}
const MIPS = 5,
  DEPTH_W = 512,
  DEPTH_H = 256
const depthFormat: GPUTextureFormat = 'depth32float'
const hdrFormat: GPUTextureFormat = 'rgba16float'
const baseDepth: GPUDepthStencilState = { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' }
const colorAdd: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }

function instructions() {
  const initial = new Uint32Array(COUNTERS)
  for (let pass = 0; pass < 3; pass++) {
    let begin = 0
    for (let i = 0; i < Shape.Count; i++) {
      const slot = pass * Shape.Count + i
      initial.set([topologies[i], 0, begin, slot * 512, 0], slot * 5)
      begin += topologies[i]
    }
  }
  return initial
}
function binding(buffer: GPUBuffer) {
  return { buffer }
}

/** The host owns the device and destination (native swapchain, browser, or offscreen throughput target).
 * The render graph, shading contract and object identities are shared. */
export class SceneRenderer {
  readonly resources: Resources
  readonly residency: Residency
  readonly grid: LightGrid
  private readonly counts: Counters
  private readonly uniform = new Float32Array(72)
  private readonly initial = instructions()
  private readonly view: GPUBuffer
  private readonly instances: GPUBuffer
  private readonly pages: GPUBuffer
  private readonly indices: GPUBuffer
  private readonly indirect: GPUBuffer
  private readonly glyphs: GPUBuffer
  private readonly depth: GPUTextureView
  private readonly opaque: GPUTextureView
  private readonly optical: GPUTextureView
  private readonly bright: GPUTextureView
  private readonly shadowMap: GPUTextureView
  private readonly coarseDepth: GPUTextureView
  private readonly levels: GPUTextureView[] = []
  private readonly hierarchy: GPUTextureView
  private pyramidPasses: Pass[] = []
  private occlusion!: Pass
  private readonly depthMask: number
  private earlyDepth!: Pass
  private color!: Pass
  private masked!: Pass
  private transparency!: Pass
  private cast!: Pass
  private extract!: Pass
  private grade!: Pass
  private overlay!: Pass
  private culler!: GPUComputePipeline
  private cullGroup!: GPUBindGroup
  private lastShadow = -1
  private shadowAt = -Infinity

  private constructor(
    readonly device: GPUDevice,
    readonly scene: SceneWriter,
    readonly options: RendererOptions,
  ) {
    const { width, height, shadowSize, grid } = options
    const r = (this.resources = new Resources(device))
    this.grid = new LightGrid(scene.lights, grid.min, grid.max, grid.step, options.lightsPerCluster)
    this.residency = new Residency(scene, options.pageLimit)
    this.depthMask = solidDepthMask(scene)
    if (this.residency.capacity > 0x1000000) throw new RangeError('Resident instance IDs require 24 bits')
    const roof = scene.skylight
    if (roof) this.uniform.set([...roof.center, roof.floor, ...roof.halfSize, ...roof.spacing, ...roof.slope], 48)
    this.counts = new Counters(r, device.features.has('timestamp-query'))
    const u = GPUBufferUsage
    this.view = r.buffer('View', u.UNIFORM | u.COPY_DST, this.uniform.byteLength)
    this.instances = r.buffer('Resident objects', u.STORAGE | u.COPY_DST, this.residency.capacity * STRIDE * 4)
    device.queue.writeBuffer(this.instances, 0, this.residency.initial)
    this.pages = r.buffer('Page schedule', u.STORAGE | u.COPY_DST, this.residency.groups.byteLength)
    this.indices = r.buffer('Shared indices', u.INDEX, Uint16Array.from(scene.bank.indices))
    this.indirect = r.buffer('Indirect commands', u.INDIRECT | u.STORAGE | u.COPY_DST | u.COPY_SRC, this.initial)
    this.glyphs = r.buffer('HUD', u.STORAGE | u.COPY_DST, 2048 * 12 * 4)
    this.depth = r.texture('Depth', depthFormat, width, height).createView()
    this.opaque = r.texture('Linear HDR', hdrFormat, width, height).createView()
    this.optical = r.texture('Glass optical depth', hdrFormat, width, height).createView()
    this.bright = r.texture('Bloom', hdrFormat, Math.max(1, width >> 2), Math.max(1, height >> 2)).createView()
    this.shadowMap = r.texture('Local + torch atlas', depthFormat, shadowSize * 2, shadowSize).createView()
    this.coarseDepth = r.texture('Occluders', depthFormat, DEPTH_W, DEPTH_H).createView()
    const hzb = r.texture('Hierarchical Z', 'r32float', DEPTH_W / 2, DEPTH_H / 2, MIPS)
    this.hierarchy = hzb.createView()
    for (let mip = 0; mip < MIPS; mip++) this.levels.push(hzb.createView({ baseMipLevel: mip, mipLevelCount: 1 }))
  }

  static async create(device: GPUDevice, scene: SceneWriter, options: RendererOptions, art: Artwork) {
    device.pushErrorScope('validation')
    let renderer: SceneRenderer | undefined
    try {
      renderer = new SceneRenderer(device, scene, options)
      await renderer.setup(art)
    } catch (error) {
      renderer?.dispose()
      throw error
    } finally {
      const error = await device.popErrorScope()
      if (error) {
        renderer?.dispose()
        throw new Error(error.message)
      }
    }
    return renderer
  }

  private async setup(art: Artwork) {
    const { resources: r, device: d, scene: s, options: o } = this,
      u = GPUBufferUsage
    const [geo, depth, cull, fx, ui, mip] = await Promise.all([
      moduleFor(d, 'Surface', common + geometry),
      moduleFor(d, 'Depth reduction', pyramid),
      moduleFor(d, 'Culling', common + visibility),
      moduleFor(d, 'Post', common + post),
      moduleFor(d, 'HUD', hud),
      moduleFor(d, 'Mipmaps', mipShader),
    ])
    const linear = d.createSampler({ minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear' })
    const anisotropic = d.createSampler({
      minFilter: 'linear',
      magFilter: 'linear',
      mipmapFilter: 'linear',
      maxAnisotropy: 4,
    })
    const sampler = d.createSampler({ compare: 'less-equal', minFilter: 'linear', magFilter: 'linear' })
    const mipmap = d.createRenderPipeline({
      layout: 'auto',
      vertex: { module: mip, entryPoint: 'vs' },
      fragment: { module: mip, entryPoint: 'fs', targets: [{ format: 'rgba8unorm-srgb' }] },
    })
    const encoder = d.createCommandEncoder({ label: 'Offline atlas upload' })
    const signs = r.atlas('Signage', 4096, 2048, art.signs, encoder, mipmap, linear)
    const goods = r.atlas('Merchandise', 2048, 3072, art.products, encoder, mipmap, linear)
    d.queue.submit([encoder.finish()])
    const probes = r.bake(this.grid)
    const grounding = r.grounding(bakeGrounding(s.grounding, o.grid.min, o.grid.max, o.grid.step[1]))
    const meshes = r.buffer('Mesh directory', u.STORAGE, s.meshTable())
    const vertex = r.buffer('Packed mesh bank', u.STORAGE, Float32Array.from(s.bank.vertices))
    const finish = r.buffer('PBR materials', u.STORAGE, s.materialTable())
    const grid = r.buffer('Cluster lookup', u.STORAGE, this.grid.entries)
    const lamps = r.buffer('Lights', u.STORAGE, this.grid.values)
    const occluders = r.buffer(
      'Occluder IDs',
      u.STORAGE,
      Uint32Array.from(s.occluders, (id) => {
        const slot = this.residency.positions[id]
        if (!(slot >= 0) || s.data[id * STRIDE + 7] !== s.bank.box)
          throw new Error('Structural occluders must be resident opaque boxes')
        return slot
      }),
    )
    const selection = r.buffer('Draw lists', u.STORAGE, this.residency.capacity * Shape.Count * 3 * 4)
    const uniform = binding(this.view),
      objects = binding(this.instances)
    const bindings: GPUBindingResource[] = [
      uniform,
      objects,
      binding(meshes),
      binding(vertex),
      binding(selection),
      binding(finish),
      binding(lamps),
      binding(grid),
      goods,
      signs,
      anisotropic,
      this.shadowMap,
      sampler,
      probes,
      linear,
      grounding,
    ]
    const group = (
      pipeline: GPURenderPipeline | GPUComputePipeline,
      resources: GPUBindingResource[],
      indices?: number[],
    ) =>
      d.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: (indices ?? resources.map((_, i) => i)).map((i) => ({ binding: i, resource: resources[i] })),
      })
    const pass = (
      desc: Omit<GPURenderPipelineDescriptor, 'layout'>,
      resources: GPUBindingResource[],
      indices?: number[],
    ) => {
      const pipeline = d.createRenderPipeline({ ...desc, layout: 'auto' })
      return { pipeline, group: group(pipeline, resources, indices) }
    }
    this.occlusion = pass(
      {
        label: 'Structure depth',
        vertex: { module: geo, entryPoint: 'occluder' },
        primitive: { cullMode: 'back' },
        depthStencil: baseDepth,
      },
      [uniform, objects, binding(meshes), binding(vertex), binding(occluders)],
      [0, 1, 3, 4],
    )
    this.cast = pass(
      {
        label: 'Shadow atlas',
        vertex: { module: geo, entryPoint: 'shadow' },
        primitive: { cullMode: 'back' },
        depthStencil: { ...baseDepth, depthBias: 2, depthBiasSlopeScale: 1.1 },
      },
      bindings,
      [0, 1, 2, 3, 4],
    )
    for (let i = 0; i < MIPS; i++) {
      const pipe =
        i >= 2
          ? this.pyramidPasses[1].pipeline
          : d.createRenderPipeline({
              label: 'Max Z',
              layout: 'auto',
              vertex: { module: depth, entryPoint: 'fullscreen' },
              fragment: { module: depth, entryPoint: i ? 'reduce' : 'initial', targets: [{ format: 'r32float' }] },
            })
      this.pyramidPasses.push({
        pipeline: pipe,
        group: group(pipe, [this.coarseDepth, this.levels[i - 1]], [i ? 1 : 0]),
      })
    }
    this.culler = d.createComputePipeline({
      label: 'Classify & compact',
      layout: 'auto',
      compute: { module: cull, entryPoint: 'compact' },
    })
    this.cullGroup = group(this.culler, [
      uniform,
      objects,
      binding(meshes),
      binding(this.pages),
      binding(this.indirect),
      binding(selection),
      this.hierarchy,
    ])
    // A small positive bias leaves the final strict less-than test in charge of coplanar ties.
    // The same vertex program performs every LOD blend in both passes.
    this.earlyDepth = pass(
      {
        label: 'Opaque depth',
        vertex: { module: geo, entryPoint: 'surface' },
        depthStencil: { ...baseDepth, depthBias: 2 },
        primitive: { cullMode: 'back' },
      },
      bindings,
      [0, 1, 2, 3, 4],
    )
    const surface = (mask: boolean) =>
      pass(
        {
          label: mask ? 'Masked PBR' : 'Opaque PBR',
          vertex: { module: geo, entryPoint: 'surface' },
          depthStencil: baseDepth,
          primitive: { cullMode: 'back' },
          fragment: {
            module: geo,
            entryPoint: 'shade',
            constants: { ALPHA_TEST: Number(mask) },
            targets: [{ format: hdrFormat }],
          },
        },
        bindings,
      )
    this.color = surface(false)
    this.masked = surface(true)
    this.transparency = pass(
      {
        label: 'Glass',
        vertex: { module: geo, entryPoint: 'surface' },
        primitive: { cullMode: 'back' },
        depthStencil: { ...baseDepth, depthWriteEnabled: false },
        fragment: {
          module: geo,
          entryPoint: 'glass',
          targets: [{ format: hdrFormat, blend: { color: colorAdd, alpha: colorAdd } }],
        },
      },
      bindings,
      [0, 1, 2, 3, 4, 5, 13, 14],
    )
    const postInputs = [uniform, this.opaque, this.optical, this.depth, linear, this.bright]
    this.extract = pass(
      {
        label: 'Bloom',
        vertex: { module: fx, entryPoint: 'fullscreen' },
        fragment: { module: fx, entryPoint: 'extract', targets: [{ format: hdrFormat }] },
      },
      postInputs,
      [0, 1, 4],
    )
    this.grade = pass(
      {
        label: 'Optical finish',
        vertex: { module: fx, entryPoint: 'fullscreen' },
        fragment: {
          module: fx,
          entryPoint: 'grade',
          targets: [{ format: o.output }],
          constants: { REFLECTION_STEPS: o.reflectionSteps },
        },
      },
      postInputs,
    )
    this.overlay = pass(
      {
        label: 'Instrumentation',
        vertex: { module: ui, entryPoint: 'glyph' },
        fragment: {
          module: ui,
          entryPoint: 'print',
          targets: [
            {
              format: o.output,
              blend: {
                alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
                color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
              },
            },
          ],
        },
      },
      [binding(this.glyphs), signs, linear],
    )
  }

  private camera(input: Camera) {
    const { eye, look, power, seconds, fov } = input,
      o = this.options,
      a = this.uniform
    const dx = look[0] - eye[0],
      dy = look[1] - eye[1],
      dz = look[2] - eye[2]
    const len = Math.hypot(dx, dy, dz),
      h = Math.hypot(dx, dz)
    if (!(len > 0 && h > 1e-6)) throw new RangeError('Camera needs a non-vertical view direction')
    const tan = Math.tan((fov * Math.PI) / 360)
    a.set([
      ...eye,
      seconds,
      dx / len,
      dy / len,
      dz / len,
      0.06,
      -dz / h,
      0,
      dx / h,
      (tan * o.width) / o.height,
      (-dx * dy) / (h * len),
      h / len,
      (-dz * dy) / (h * len),
      tan,
      o.width,
      o.height,
      o.lodPixels,
      this.residency.capacity,
      ...power,
    ])
    const local = this.grid.strongest(eye)
    a[7] = local < 0 ? 0 : this.scene.lights[local].radius
    const torch = power[3] > 0
    const refresh =
      local >= 0 && (torch || local !== this.lastShadow || seconds < this.shadowAt || seconds - this.shadowAt >= 0.125)
    if (refresh) {
      this.lastShadow = local
      this.shadowAt = seconds
    }
    if (local < 0) this.lastShadow = -1
    a.set([...(local < 0 ? [0, 0, 0] : this.scene.lights[local].position), local < 0 ? 16777215 : local], 24)
    a.set(this.grid.bounds, 28)
    a.set([DEPTH_W / 2, DEPTH_H / 2, o.occlusion === false ? 0 : MIPS, +refresh, ...input.fog], 40)
    // At most one local projection volume intersects a room. Select the nearest active one.
    let best = Infinity
    a[63] = 0
    for (const beam of this.scene.projectors) {
      const [x, y, z] = beam.lens,
        [ex, ey, ez] = beam.screen
      const length = Math.hypot(ex - x, ez - z)
      const d = Math.hypot(eye[0] - (x + ex) * 0.5, eye[2] - (z + ez) * 0.5)
      if (length < 1e-5 || d > length + 3 || d >= best || Math.abs(eye[1] - ey) > 4.5) continue
      a.set([x, y, z, length, (ex - x) / length, (ey - y) / length, (ez - z) / length, 0, ...beam.halfSize], 60)
      best = d
    }
    return { torch, refresh }
  }

  render(input: Camera, output: GPUTextureView, overlay?: Float32Array<ArrayBuffer>): Submission {
    const { device: d, options: o, counts, initial } = this
    const stream = this.residency.update(
      input.eye,
      (offset, data, count) => d.queue.writeBuffer(this.instances, offset, data, 0, count),
      input.forecast,
    )
    const start = performance.now()
    const { torch, refresh } = this.camera(input)
    d.queue.writeBuffer(this.view, 0, this.uniform)
    d.queue.writeBuffer(this.pages, 0, this.residency.groups, 0, stream.blocks * 2)
    d.queue.writeBuffer(this.indirect, 0, initial)
    if (overlay?.length) d.queue.writeBuffer(this.glyphs, 0, overlay)
    const encoder = d.createCommandEncoder()
    counts.begin()
    let draws = 0,
      switches = 0,
      passes = 0,
      direct = 0,
      triangles = 0
    const set = (p: GPURenderPassEncoder, s: Pass) => {
      p.setPipeline(s.pipeline)
      p.setBindGroup(0, s.group)
      switches++
    }
    const begin = (
      label: string,
      s: Pass,
      color: GPURenderPassColorAttachment[],
      depth?: GPURenderPassDepthStencilAttachment,
    ) => {
      const p = encoder.beginRenderPass({
        label,
        colorAttachments: color,
        depthStencilAttachment: depth,
        timestampWrites: counts.time(label),
      })
      passes++
      set(p, s)
      return p
    }
    const screen = (label: string, s: Pass, out: GPUTextureView) => {
      const p = begin(label, s, [clear(out)])
      p.draw(3)
      draws++
      direct++
      triangles++
      return p
    }
    const list = (p: GPURenderPassEncoder, base: number, glass = false) => {
      p.setIndexBuffer(this.indices, 'uint16')
      let current = this.color
      for (let i = 0; i < Shape.Count; i++) {
        if ((i === Shape.Glass) !== glass || (base > 0 && i === Shape.Card)) continue
        if (base === 0 && !glass) {
          const material = this.depthMask & (1 << i) ? this.color : this.masked
          if (material !== current) {
            set(p, material)
            current = material
          }
        }
        p.drawIndexedIndirect(this.indirect, (base + i) * 20)
        draws++
      }
    }
    if (o.occlusion !== false) {
      const p = begin('structure', this.occlusion, [], clearZ(this.coarseDepth))
      p.setIndexBuffer(this.indices, 'uint16')
      p.drawIndexed(36, this.scene.occluders.length)
      p.end()
      draws++
      direct++
      triangles += this.scene.occluders.length * 12
      for (let level = 0; level < MIPS; level++) screen('hiz', this.pyramidPasses[level], this.levels[level]).end()
    }
    const cp = encoder.beginComputePass({ timestampWrites: counts.time('visibility') })
    cp.setPipeline(this.culler)
    cp.setBindGroup(0, this.cullGroup)
    cp.dispatchWorkgroups(stream.blocks)
    cp.end()
    switches++
    if (torch || refresh) {
      const size = o.shadowSize
      const shadow = begin('shadows', this.cast, [], clearZ(this.shadowMap))
      if (torch) {
        shadow.setViewport(0, 0, size, size, 0, 1)
        list(shadow, Shape.Count)
      }
      if (refresh) {
        shadow.setViewport(size, 0, size, size, 0, 1)
        list(shadow, 2 * Shape.Count)
      }
      shadow.end()
    }
    if (this.depthMask) {
      const depth = begin('earlyDepth', this.earlyDepth, [], clearZ(this.depth))
      depth.setIndexBuffer(this.indices, 'uint16')
      for (let i = 0; i < Shape.Count; i++) {
        if (!(this.depthMask & (1 << i))) continue
        depth.drawIndexedIndirect(this.indirect, i * 20)
        draws++
      }
      depth.end()
    }
    const main = begin(
      'opaque',
      this.color,
      [clear(this.opaque, [0.08, 0.1, 0.12, 0])],
      this.depthMask ? { view: this.depth, depthLoadOp: 'load', depthStoreOp: 'store' } : clearZ(this.depth),
    )
    list(main, 0)
    main.end()
    const glass = begin('glass', this.transparency, [clear(this.optical)], { view: this.depth, depthReadOnly: true })
    list(glass, 0, true)
    glass.end()
    screen('bloom', this.extract, this.bright).end()
    const grade = screen('post', this.grade, output)
    if (overlay?.length) {
      set(grade, this.overlay)
      const n = overlay.length / 12
      grade.draw(6, n)
      draws++
      direct++
      triangles += n * 2
    }
    grade.end()
    const ready = counts.submit(encoder, this.indirect, triangles, direct, this.depthMask)
    return { ready, draws, switches, passes, computePasses: 1, prepMs: performance.now() - start, stream }
  }

  dispose() {
    this.residency.dispose()
    this.counts.dispose()
    this.resources.dispose()
  }
}
