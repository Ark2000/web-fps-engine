import * as T from 'three/webgpu'
import { createRng, ease } from 'web-fps-engine'

// Premultiplied falloff would change the blend on a dark wall. Keep RGB
// white and modulate the opacity, with no mipmaps to erase subpixel motes.
function softDisc() {
  const side = 32
  const pixels = new Uint8Array(side * side * 4).fill(255)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const r2 = ((x + 0.5) / 16 - 1) ** 2 + ((y + 0.5) / 16 - 1) ** 2
      pixels[4 * (x + y * side) + 3] = Math.round(255 * Math.max(0, 1 - r2) ** 2.5)
    }
  }
  const map = new T.DataTexture(pixels, side, side)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

const disc = softDisc()

export class Dust {
  constructor(capacity, size, color, alpha, { maxDiameter = 0.006, seed = 7103 } = {}) {
    this.pool = Array.from({ length: capacity }, () => ({ life: 0, p: new T.Vector3(), v: new T.Vector3() }))
    const material = new T.MeshBasicMaterial({
      color,
      map: disc,
      transparent: true,
      opacity: alpha,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
    this.mesh = new T.InstancedMesh(new T.PlaneGeometry(2, 2), material, capacity)
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.tmp = new T.Matrix4()
    this.scale = new T.Vector3()
    this.size = size
    this.maxDiameter = maxDiameter
    this.seed = seed
    this.reset()
  }

  reset() {
    this.rnd = createRng(this.seed).range
    this.next = this.mesh.count = this.untilPuff = 0
    for (const a of this.pool) a.life = 0
  }

  drift(dt, camera) {
    const { rnd } = this
    this.untilPuff -= dt
    while (this.untilPuff < -1e-8) {
      this.untilPuff += 0.112
      this.emit(
        camera.position.x + rnd(-2, 2),
        rnd(1.15, 2.96),
        camera.position.z + rnd(-3, 3),
        3,
        0.78,
        0.026,
        0.077,
        6.5,
      )
    }
    this.update(dt, 0.024, 0.4, camera)
  }

  emit(x, y, z, n, range, up, side, life) {
    const { rnd } = this
    for (let i = 0; i < n; i++) {
      const a = this.pool[this.next++ % this.pool.length]
      a.life = life * rnd(0.53, 1.3)
      a.size = this.size * rnd(0.4, 1.05)
      a.p.set(x + rnd(-range, range), y, z + rnd(-range, range))
      a.v.set(rnd(-side, side), rnd(-up * 0.36, up), rnd(-side, side))
    }
  }

  update(dt, gravity, drag, camera) {
    const m = camera.matrixWorldInverse.elements
    // For a billboard, fraction of screen height = radius * projectionY / depth.
    // Fading and clamping in view space also work for a wide or zoomed lens.
    const limit = this.maxDiameter / camera.projectionMatrix.elements[5]
    const retention = Math.exp(-drag * dt)
    let n = 0
    for (const a of this.pool) {
      if (a.life <= 0) continue
      a.life -= dt
      a.v.y -= gravity * dt
      a.v.multiplyScalar(retention)
      a.p.addScaledVector(a.v, dt)
      const { x, y, z } = a.p
      if (y < 0.038) a.life = 0
      const depth = -(m[2] * x + m[6] * y + m[10] * z + m[14])
      if (a.life <= 0 || depth <= 0.18) continue
      const radius =
        Math.min(a.size * 1.62, depth * limit) * ease((depth - 0.18) / 0.48) * Math.min(1, a.life * 2.4)
      this.tmp.compose(a.p, camera.quaternion, this.scale.set(radius, radius, 1))
      this.mesh.setMatrixAt(n++, this.tmp)
    }
    this.mesh.count = n
    if (n) this.mesh.instanceMatrix.needsUpdate = true
  }
}
