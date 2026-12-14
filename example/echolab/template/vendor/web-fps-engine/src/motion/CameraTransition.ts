import { Quaternion, Vector3, type PerspectiveCamera } from 'three/webgpu'

/** Local transform and vertical field of view (degrees). Both a pose and a
 * PerspectiveCamera can be passed as a source or a live destination. */
export type CameraPoseLike = Pick<PerspectiveCamera, 'position' | 'quaternion' | 'fov'>

export class CameraPose implements CameraPoseLike {
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()
  fov = 60

  constructor(source?: CameraPoseLike) {
    if (source) this.copy(source)
  }

  copy(source: CameraPoseLike): this {
    this.position.copy(source.position)
    this.quaternion.copy(source.quaternion)
    this.fov = source.fov
    return this
  }

  blend(from: CameraPoseLike, to: CameraPoseLike, weight: number): this {
    this.position.lerpVectors(from.position, to.position, weight)
    this.quaternion.slerpQuaternions(from.quaternion, to.quaternion, weight)
    this.fov = from.fov + (to.fov - from.fov) * weight
    return this
  }

  /** Commit before doing screen-space picking, audio or viewmodel updates. */
  apply(camera: PerspectiveCamera): void {
    camera.position.copy(this.position)
    camera.quaternion.copy(this.quaternion)
    // A rig may already have written fov into this very camera without
    // refreshing its projection. This also covers the last hand-off frame.
    camera.fov = this.fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}

export interface CameraTransitionOptions {
  /** Duration in seconds. Zero finishes on the next update. */
  duration?: number
  /** Defaults to the camera's displayed pose. Copied when start is called. */
  from?: CameraPoseLike
  /** Customise intermediate samples, e.g. to duck under a lintel. The pose
   * already contains the eased blend. Only mutate the first argument. */
  path?: (pose: CameraPose, weight: number, from: CameraPoseLike, to: CameraPoseLike, progress: number) => void
}

/** A finite, interruptible hand-off to a moving camera, driven entirely by
 * simulation time. Start before the new owner writes its first pose. */
export class CameraTransition {
  private readonly source = new CameraPose()
  private readonly pose = new CameraPose()
  private readonly lastTurn = new Quaternion()
  private readonly halfway = new Quaternion()
  private path?: CameraTransitionOptions['path']
  private elapsed = 0
  private duration = 0
  private running = false
  private paused = false
  private fraction = 1

  constructor(readonly camera: PerspectiveCamera) {}

  get active(): boolean { return this.running }
  get progress(): number { return this.fraction }
  get weight(): number {
    const t = this.fraction
    return t * t * (3 - 2 * t)
  }

  /** Replaces any previous motion, including a paused one. */
  start({ duration = 0.4, from = this.camera, path }: CameraTransitionOptions = {}): void {
    if (!Number.isFinite(duration) || duration < 0) throw new RangeError('wfe: invalid camera transition duration')
    this.source.copy(from)
    this.pose.copy(from)
    this.lastTurn.copy(from.quaternion)
    this.elapsed = this.fraction = 0
    this.duration = duration
    this.path = path
    this.paused = false
    this.running = true
  }

  pause(): void { this.paused = true }
  resume(): void { this.paused = false }

  /** Release ownership without touching the current camera transform. */
  cancel(): void {
    this.running = this.paused = false
    this.path = undefined
  }

  /** Re-read the destination each frame. It may be the output camera itself
   * when a rig writes its unblended pose before each call. No frame allocations.
   * Returns true while another update is needed. */
  update(dt: number, to: CameraPoseLike): boolean {
    if (!this.running) return false
    if (!this.paused) {
      if (Number.isFinite(dt) && dt > 0) this.elapsed += dt
      this.fraction = this.elapsed + 1e-10 >= this.duration ? 1 : this.elapsed / this.duration
      if (this.fraction === 1) {
        this.pose.copy(to)
        this.cancel()
      } else if (this.fraction > 0) {
        this.pose.blend(this.source, to, this.weight)
        // Pick the shortest arc once. A live target can sway across 180°
        // during a turn. Follow its continuous quaternion representation,
        // splitting longer arcs so slerp won't flip to the opposite side.
        const a = this.source.quaternion, b = to.quaternion
        const q = this.lastTurn
        if (q.dot(b) < 0) q.set(-b.x, -b.y, -b.z, -b.w)
        else q.copy(b)
        if (a.dot(q) < 0) {
          const mid = this.halfway.set(a.x + q.x, a.y + q.y, a.z + q.z, a.w + q.w)
          if (mid.lengthSq() > 1e-12) {
            mid.normalize()
            const t = this.weight * 2
            if (t < 1) this.pose.quaternion.slerpQuaternions(a, mid, t)
            else this.pose.quaternion.slerpQuaternions(mid, q, t - 1)
          }
        }
        this.path?.(this.pose, this.weight, this.source, to, this.fraction)
      }
    }
    this.pose.apply(this.camera)
    return this.running
  }
}
