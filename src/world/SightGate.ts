import { Frustum, Matrix4, Sphere, Vector3, type PerspectiveCamera } from 'three/webgpu'
import type { SpatialWorld } from './SpatialWorld'

/**
 * Conservative visibility gate for changing a set of props off camera.
 * Test BOTH the current and the proposed bounds. Commit on a sustained blind
 * interval, once per observed-to-hidden cycle. Add secondary cameras as needed.
 */
export class SightGate {
  private frusta: Frustum[] = []
  private eyes: Vector3[] = []
  private active = 0
  private pv = new Matrix4()
  private scratch = new Sphere()
  private delays = new Map<string, number>()

  begin(...views: PerspectiveCamera[]) {
    this.active = views.length
    views.forEach((cam, i) => {
      cam.updateWorldMatrix(true, false)
      this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
      const frustum = (this.frusta[i] ??= new Frustum())
      frustum.setFromProjectionMatrix(this.pv, cam.coordinateSystem)
      const eye = (this.eyes[i] ??= new Vector3())
      eye.setFromMatrixPosition(cam.matrixWorld)
    })
  }

  visible(x: number, y: number, z: number, radius = 0, world?: SpatialWorld) {
    this.scratch.center.set(x, y, z)
    this.scratch.radius = radius
    for (let i = 0; i < this.active; i++) {
      if (!this.frusta[i].intersectsSphere(this.scratch)) continue
      if (!world || world.lineOfSight(this.eyes[i], this.scratch.center)) return true
    }
    return false
  }

  /** Pass visibility of origin and destination separately so a seen destination never arms a move. */
  ready(key: string, dt: number, seen: boolean, destinationSeen: boolean, delay = 0.25) {
    if (seen) this.delays.set(key, 0)
    const previous = this.delays.get(key)
    if (previous === undefined || seen) return false
    const t = destinationSeen ? 0 : previous + Math.max(dt, 0)
    if (!destinationSeen && t >= delay) {
      this.delays.delete(key)
      return true
    }
    this.delays.set(key, t)
    return false
  }
  clear() {
    this.delays.clear()
  }
}
