/// <reference types="@webgpu/types" preserve="true" />
import { LightGrid } from './lighting'
import { linear } from './scene'
import type { FloorAtlas } from './occlusion'

export interface GpuCaps {
  vendor: string
  architecture: string
  device: string
  description: string
  features: string[]
  timestamps: boolean
  fallback: boolean | null
  storageLimit: number
}
export async function openDevice(gpu: GPU, timestamp = true) {
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) throw new Error('No high-performance or integrated GPU adapter was available')
  const timestamps = timestamp && adapter.features.has('timestamp-query')
  const features: GPUFeatureName[] = timestamps ? ['timestamp-query'] : []
  const info = adapter.info
  const caps: GpuCaps = {
    vendor: info?.vendor,
    architecture: info?.architecture,
    device: info?.device,
    description: info?.description,
    features: Array.from(adapter.features).sort(),
    timestamps,
    fallback: info?.isFallbackAdapter ?? null,
    storageLimit: adapter.limits.maxStorageBufferBindingSize,
  }
  const device = await adapter.requestDevice({ requiredFeatures: features })
  return { device, caps }
}

type Data = Float32Array | Uint32Array | Uint16Array | Uint8Array
export class Resources {
  readonly buffers: GPUBuffer[] = []
  readonly textures: GPUTexture[] = []
  bufferBytes = 0
  textureBytes = 0
  constructor(readonly device: GPUDevice) {}
  buffer(label: string, usage: GPUBufferUsageFlags, input: Data | number) {
    const size = Math.max(4, Math.ceil((typeof input === 'number' ? input : input.byteLength) / 4) * 4)
    const b = this.device.createBuffer({ label, size, usage, mappedAtCreation: typeof input !== 'number' })
    if (typeof input !== 'number') {
      new Uint8Array(b.getMappedRange()).set(new Uint8Array(input.buffer, input.byteOffset, input.byteLength))
      b.unmap()
    }
    this.bufferBytes += size
    this.buffers.push(b)
    return b
  }
  texture(
    label: string,
    format: GPUTextureFormat,
    width: number,
    height: number,
    mips = 1,
    depth = 1,
    use = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  ) {
    const texture = this.device.createTexture({
      label,
      format,
      size: [width, height, depth],
      dimension: depth > 1 ? '3d' : '2d',
      usage: use,
      mipLevelCount: mips,
    })
    const bpp = format === 'rgba16float' ? 8 : 4
    for (let level = 0; level < mips; level++)
      this.textureBytes += Math.max(1, width >> level) * Math.max(1, height >> level) * depth * bpp
    this.textures.push(texture)
    return texture
  }
  atlas(
    label: string,
    width: number,
    height: number,
    rgba: Uint8Array<ArrayBuffer>,
    encoder: GPUCommandEncoder,
    mipmap: GPURenderPipeline,
    sampler: GPUSampler,
  ) {
    const t = this.texture(
      label,
      'rgba8unorm-srgb',
      width,
      height,
      5,
      1,
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    )
    if (rgba.length !== width * height * 4) throw new RangeError(`Wrong pixel count for ${label}`)
    this.device.queue.writeTexture({ texture: t }, rgba, { bytesPerRow: width * 4 }, [width, height])
    let prev = t.createView({ baseMipLevel: 0, mipLevelCount: 1 })
    for (let mip = 1; mip < t.mipLevelCount; mip++) {
      const dst = t.createView({ baseMipLevel: mip, mipLevelCount: 1 })
      const group = this.device.createBindGroup({
        layout: mipmap.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: prev },
          { binding: 1, resource: sampler },
        ],
      })
      const pass = encoder.beginRenderPass({ colorAttachments: [clear(dst)] })
      pass.setPipeline(mipmap)
      pass.setBindGroup(0, group)
      pass.draw(3)
      pass.end()
      prev = dst
    }
    return t.createView()
  }

  /** Bake diffuse irradiance samples once from the actual point/spot array, not the active light budget. */
  bake(grid: LightGrid) {
    const [x0, y0, z0, , sx, sy, sz, , w, h, d] = grid.bounds
    const rgb = grid.lamps.map((l) => linear(l.color))
    const values = new Uint8Array(w * h * d * 4)
    grid.lookup.forEach((list, i) => {
      let r = 0,
        g = 0,
        b = 0
      const x = x0 + ((i % w) + 0.5) * sx,
        y = y0 + ((Math.floor(i / w) % h) + 0.5) * sy,
        z = z0 + (Math.floor(i / (w * h)) + 0.5) * sz
      for (const j of list) {
        const l = grid.lamps[j]
        const d2 = (l.position[0] - x) ** 2 + (l.position[1] - y) ** 2 + (l.position[2] - z) ** 2
        const bounce = (0.27 * l.intensity * Math.max(0, 1 - d2 / (l.radius * l.radius))) / (5 + d2)
        r += rgb[j][0] * bounce
        g += rgb[j][1] * bounce
        b += rgb[j][2] * bounce
      }
      values.set([Math.min(255, 255 * r), Math.min(255, 255 * g), Math.min(255, 255 * b), 255], 4 * i)
    })
    const texture = this.texture(
      'Irradiance',
      'rgba8unorm',
      w,
      h,
      1,
      d,
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    )
    this.device.queue.writeTexture({ texture }, values, { bytesPerRow: w * 4, rowsPerImage: h }, [w, h, d])
    return texture.createView()
  }
  grounding({ width, height, layers, pixels }: FloorAtlas) {
    const t = this.device.createTexture({
      label: 'Floor AO',
      size: [width, height, layers],
      format: 'r8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    this.device.queue.writeTexture({ texture: t }, pixels, { bytesPerRow: width, rowsPerImage: height }, [
      width,
      height,
      layers,
    ])
    this.textures.push(t)
    this.textureBytes += pixels.length
    return t.createView({ dimension: '2d-array' })
  }

  dispose() {
    for (const b of this.buffers) b.destroy()
    for (const t of this.textures) t.destroy()
    this.buffers.length = this.textures.length = 0
  }
}
export function clear(view: GPUTextureView, value: GPUColor = [0, 0, 0, 0]): GPURenderPassColorAttachment {
  return { view, clearValue: value, loadOp: 'clear', storeOp: 'store' }
}
export function clearZ(view: GPUTextureView): GPURenderPassDepthStencilAttachment {
  return { view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }
}

export async function moduleFor(device: GPUDevice, label: string, code: string) {
  const module = device.createShaderModule({ label, code })
  const info = await module.getCompilationInfo()
  const errors = info.messages.filter((m) => m.type === 'error')
  if (errors.length)
    throw new Error(label + '\n' + errors.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'))
  return module
}

export const mipShader = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var bilinear: sampler;
struct Output {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn vs(@builtin(vertex_index) i:u32)->Output {
  let uv=vec2f(f32((i<<1u) & 2u),f32(i & 2u));
  return Output(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),uv);
}
@fragment fn fs(i:Output)->@location(0) vec4f {
  return textureSample(src,bilinear,i.uv);
}`
