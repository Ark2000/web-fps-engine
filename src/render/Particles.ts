import * as THREE from 'three'

export interface ParticlePoolOptions {
  color: THREE.ColorRepresentation
  size: number
  count: number
  opacity?: number
  glow?: number
  map?: THREE.Texture | null
  floorY?: number
}

/**
 * Zero-allocation transient GPU particle pool (sparks, dust grit, glass shards).
 */
export class ParticlePool {
  readonly points: THREE.Points
  private readonly pos: Float32Array
  private readonly vel: Float32Array
  private readonly life: Float32Array
  private readonly posAttr: THREE.BufferAttribute
  private readonly count: number
  private readonly floorY: number
  private next = 0
  private alive = 0

  constructor(opts: ParticlePoolOptions) {
    this.count = opts.count
    this.floorY = opts.floorY ?? 0.02
    this.pos = new Float32Array(opts.count * 3).fill(-999)
    this.vel = new Float32Array(opts.count * 3)
    this.life = new Float32Array(opts.count)

    const geo = new THREE.BufferGeometry()
    this.posAttr = new THREE.BufferAttribute(this.pos, 3)
    this.posAttr.setUsage(THREE.DynamicDrawUsage)
    geo.setAttribute('position', this.posAttr)

    const mat = new THREE.PointsMaterial({
      color: opts.color,
      size: opts.size,
      opacity: opts.opacity ?? 1,
      map: opts.map ?? null,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    if (opts.glow && opts.glow !== 1) mat.color.multiplyScalar(opts.glow)

    this.points = new THREE.Points(geo, mat)
    this.points.frustumCulled = false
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
    this.posAttr.needsUpdate = true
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
      live++
      const j = i * 3
      life[i] -= dt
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
      if (life[i] <= 0) pos[j + 1] = -999
    }
    this.alive = live
    this.posAttr.needsUpdate = true
  }

  dispose(): void {
    this.points.geometry.dispose()
    ;(this.points.material as THREE.Material).dispose()
  }
}
