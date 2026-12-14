import * as THREE from 'three/webgpu'
import { uv, length, smoothstep, float, vec4, uniform, color as tslColor } from 'three/tsl'

export interface ParticlePoolOptions {
  color: THREE.ColorRepresentation
  size: number
  count: number
  opacity?: number
  glow?: number
  map?: THREE.Texture | null
  floorY?: number
}

const _m4 = new THREE.Matrix4()
const _pos = new THREE.Vector3()
const _quat = new THREE.Quaternion()
const _scale = new THREE.Vector3()

/**
 * Zero-allocation WebGPU-native transient particle pool (sparks, dust grit, glass shards).
 * Uses billboarded `InstancedMesh` sprites (`SpriteNodeMaterial`) instead of `THREE.Points`,
 * because WebGPU `point-list` is locked to 1px hardware points; this renders crisp variable-size
 * soft-disc particles identically on WebGPU and WebGL2 in 1 instanced draw call.
 */
export class ParticlePool {
  readonly mesh: THREE.InstancedMesh
  /** Alias kept for ergonomics when adding to a scene (`scene.add(pool.points)`). */
  readonly points: THREE.InstancedMesh
  private readonly pos: Float32Array
  private readonly vel: Float32Array
  private readonly life: Float32Array
  private readonly count: number
  private readonly size: number
  private readonly floorY: number
  private next = 0
  private alive = 0

  constructor(opts: ParticlePoolOptions) {
    this.count = opts.count
    this.size = opts.size
    this.floorY = opts.floorY ?? 0.02
    this.pos = new Float32Array(opts.count * 3).fill(-999)
    this.vel = new Float32Array(opts.count * 3)
    this.life = new Float32Array(opts.count)

    const geo = new THREE.PlaneGeometry(1, 1)
    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })

    const col = new THREE.Color(opts.color)
    if (opts.glow && opts.glow !== 1) col.multiplyScalar(opts.glow)
    const uColor = uniform(col)
    const uOpacity = uniform(opts.opacity ?? 1)

    if (opts.map) {
      mat.map = opts.map
      mat.colorNode = tslColor(col)
      mat.opacityNode = uOpacity
    } else {
      const dist = length(uv().sub(0.5))
      const disc = float(1.0).sub(smoothstep(0.08, 0.5, dist))
      mat.colorNode = vec4(uColor, disc.mul(uOpacity))
    }

    this.mesh = new THREE.InstancedMesh(geo, mat, opts.count)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.points = this.mesh
  }

  emit(
    x: number,
    y: number,
    z: number,
    n: number,
    spread: number,
    up: number,
    out: number,
    span: number,
  ): void {
    const pos = this.pos
    const vel = this.vel
    const life = this.life
    const cap = this.count
    for (let k = 0; k < n; k++) {
      const i = this.next++ % cap
      const j = i * 3
      pos[j] = x + (Math.random() - 0.5) * spread
      pos[j + 1] = y
      pos[j + 2] = z + (Math.random() - 0.5) * spread
      vel[j] = (Math.random() - 0.5) * out
      vel[j + 1] = (Math.random() - 0.3) * up
      vel[j + 2] = (Math.random() - 0.5) * out
      life[i] = span * (0.5 + Math.random() * 0.8)
    }
    this.alive = cap
    this.syncInstances()
  }

  update(dt: number, gravity: number, drag: number): void {
    if (this.alive === 0) return
    let live = 0
    const keep = Math.exp(-drag * dt)
    const pos = this.pos
    const vel = this.vel
    const life = this.life
    const floor = this.floorY
    const cap = this.count

    for (let i = 0; i < cap; i++) {
      if (life[i] <= 0) continue
      const j = i * 3
      life[i] -= dt
      if (life[i] <= 0) {
        pos[j + 1] = -999
        continue
      }
      live++
      vel[j + 1] -= gravity * dt
      vel[j] *= keep
      vel[j + 1] *= keep
      vel[j + 2] *= keep
      pos[j] += vel[j] * dt
      pos[j + 1] += vel[j + 1] * dt
      pos[j + 2] += vel[j + 2] * dt
      if (pos[j + 1] < floor) {
        pos[j + 1] = floor
        vel[j + 1] *= -0.3
        vel[j] *= 0.5
        vel[j + 2] *= 0.5
      }
    }
    this.alive = live
    this.syncInstances()
  }

  private syncInstances(): void {
    const pos = this.pos
    const life = this.life
    const cap = this.count
    const s = this.size
    let out = 0
    _quat.identity()
    _scale.set(s, s, s)
    for (let i = 0; i < cap; i++) {
      if (life[i] <= 0) continue
      const j = i * 3
      _pos.set(pos[j], pos[j + 1], pos[j + 2])
      _m4.compose(_pos, _quat, _scale)
      this.mesh.setMatrixAt(out++, _m4)
    }
    this.mesh.count = out
    this.mesh.visible = out > 0
    if (out > 0) this.mesh.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
