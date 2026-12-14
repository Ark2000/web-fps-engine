import * as THREE from 'three/webgpu'
import { Fn, clamp, dot, float, floor, log2, max, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl'

const width = 32
const height = 18
const floorEV = -20
const rangeEV = 36

/**
 * One small draw from the completed linear scene. The plain texture nodes here are
 * intentional: referencing the pass node would render the world again. Two staggered
 * log-luminance samples share each RGBA8 pixel. Code zero denotes an excluded sample.
 */
export class ExposureMeter {
  private readonly target = new THREE.RenderTarget(width, height, {
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  })
  private readonly material = new THREE.NodeMaterial()
  private readonly quad = new THREE.QuadMesh(this.material)
  private readonly depthCut = uniform(0)
  private readonly values = new Float32Array(width * height * 2)
  private state?: THREE.RendererUtils.RendererState

  constructor(source: THREE.RenderTarget, private readonly foregroundDistance: number, centerWeight: number) {
    this.target.texture.name = 'WfeExposure.logLuminance'
    this.material.name = this.quad.name = 'WfeExposure [Meter]'
    this.material.depthTest = this.material.depthWrite = false
    const color = texture(source.texture)
    const depth = source.depthTexture && foregroundDistance > 0 ? texture(source.depthTexture) : null
    this.material.fragmentNode = Fn(() => {
      const sample = (grid: any) => {
        // Cubic spacing keeps the perimeter, with smaller steps near the optical axis.
        const d = grid.sub(0.5)
        const st = centerWeight > 0
          ? d.mul(d.mul(d).mul(4 * centerWeight).add(1 - centerWeight)).add(0.5)
          : grid
        const light = dot(color.sample(st).rgb, vec3(0.2126, 0.7152, 0.0722))
        const ev = log2(max(light, float(2 ** floorEV)))
        const normalized = clamp(ev.sub(floorEV).div(rangeEV), 0, 1)
        const code = floor(normalized.mul(65534).add(1.5))
        const high = floor(code.div(256))
        const bytes = vec2(high, code.sub(high.mul(256))).div(255)
        let valid = light.greaterThan(0)
        if (depth) {
          // Keep close walls in the upper frame. Near lamps and their housings
          // occupy the lower part of a first-person view.
          valid = valid.and(st.y.lessThan(0.5).or(depth.sample(st).r.greaterThanEqual(this.depthCut)))
        }
        return valid.select(bytes, vec2(0))
      }
      const offset = vec2(0.25 / width, 0.25 / height)
      return vec4(sample(uv().sub(offset)), sample(uv().add(offset)))
    })()
  }

  async read(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera): Promise<Float32Array> {
    const { near, far } = camera
    const distance = Math.max(near, this.foregroundDistance)
    this.depthCut.value = (far * (distance - near)) / (distance * (far - near))
    this.state = THREE.RendererUtils.resetRendererState(renderer, this.state!)
    try {
      renderer.setRenderTarget(this.target)
      this.quad.render(renderer)
    } finally {
      THREE.RendererUtils.restoreRendererState(renderer, this.state)
    }
    const data = await renderer.readRenderTargetPixelsAsync(this.target, 0, 0, width, height)
    if (!(data instanceof Uint8Array) || data.length !== this.values.length * 2) {
      throw new Error('Exposure meter requires packed RGBA8 readback')
    }
    for (let i = 0; i < this.values.length; i++) {
      const code = data[i * 2] * 256 + data[i * 2 + 1]
      this.values[i] = code === 0 ? 0 : 2 ** (floorEV + ((code - 1) * rangeEV) / 65534)
    }
    return this.values
  }

  dispose(): void {
    this.material.dispose()
    this.target.dispose()
  }
}
