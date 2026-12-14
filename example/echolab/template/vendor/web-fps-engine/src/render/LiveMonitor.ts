import * as THREE from 'three/webgpu'
import {
  Fn,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  float,
  sin,
  fract,
  dot,
  clamp,
  smoothstep,
} from 'three/tsl'

export interface LiveMonitorOptions {
  /** Render target width in pixels (default 320). */
  width?: number
  /** Render target height in pixels (default 180). */
  height?: number
  /** Camera vertical FOV in degrees (default 58). */
  fov?: number
  /** Camera near plane (default 0.1). */
  near?: number
  /** Camera far plane (default 60). */
  far?: number
  /** Target refresh rate in Hz (default 15 for CCTV, 30 for cinema). */
  fps?: number
  /** Objects to hide while rendering this feed (prevents feedback loops when the monitor sees itself). */
  excludeObjects?: THREE.Object3D[]
}

export interface PoseSample {
  time: number
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
}

/**
 * Secondary camera feed rendered into an offscreen RenderTarget for security monitors,
 * CCTV banks, and live cinema projection screens. Supports staggered update rates and
 * a zero-allocation delayed pose ring buffer for uncanny delayed/predictive playback.
 */
export class LiveMonitor {
  readonly target: THREE.RenderTarget
  readonly camera: THREE.PerspectiveCamera
  readonly excludeObjects: THREE.Object3D[]
  enabled = true
  fps: number

  private accum = 999
  private readonly savedVis: boolean[] = []

  constructor(opts: LiveMonitorOptions = {}) {
    const w = Math.max(32, Math.round(opts.width ?? 320))
    const h = Math.max(32, Math.round(opts.height ?? 180))
    this.fps = Math.max(1, opts.fps ?? 15)
    this.excludeObjects = opts.excludeObjects ? [...opts.excludeObjects] : []

    this.target = new THREE.RenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      type: THREE.UnsignedByteType,
    })
    this.target.texture.name = 'WfeLiveMonitor'
    this.target.texture.generateMipmaps = false

    this.camera = new THREE.PerspectiveCamera(opts.fov ?? 58, w / h, opts.near ?? 0.1, opts.far ?? 60)
  }

  get texture(): THREE.Texture {
    return this.target.texture
  }

  setPose(pos: [number, number, number], lookAt: [number, number, number]): this {
    this.camera.position.set(pos[0], pos[1], pos[2])
    this.camera.lookAt(lookAt[0], lookAt[1], lookAt[2])
    this.camera.updateMatrixWorld()
    return this
  }

  exclude(...objects: THREE.Object3D[]): this {
    for (const o of objects) {
      if (!this.excludeObjects.includes(o)) this.excludeObjects.push(o)
    }
    return this
  }

  /** Render if the monitor's refresh interval has elapsed. Returns true when updated. */
  update(renderer: THREE.WebGPURenderer, scene: THREE.Scene, dt: number, force = false): boolean {
    if (!this.enabled) return false
    this.accum += Math.max(0, dt)
    const interval = 1 / this.fps
    if (!force && this.accum < interval) return false
    this.accum = 0

    const ex = this.excludeObjects
    this.savedVis.length = ex.length
    for (let i = 0; i < ex.length; i++) {
      this.savedVis[i] = ex[i].visible
      ex[i].visible = false
    }

    const prev = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(scene, this.camera)
    renderer.setRenderTarget(prev)

    for (let i = 0; i < ex.length; i++) {
      ex[i].visible = this.savedVis[i]
    }
    return true
  }

  dispose(): void {
    this.target.dispose()
  }
}

/**
 * Fixed-size ring buffer recording player transforms for delayed CCTV / cinema replay.
 */
export class PoseHistory {
  private readonly buf: PoseSample[]
  private head = 0
  private count = 0

  constructor(capacity = 240) {
    const cap = Math.max(8, capacity)
    this.buf = Array.from({ length: cap }, () => ({ time: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }))
  }

  push(time: number, x: number, y: number, z: number, yaw: number, pitch: number): void {
    const s = this.buf[this.head]
    s.time = time
    s.x = x
    s.y = y
    s.z = z
    s.yaw = yaw
    s.pitch = pitch
    this.head = (this.head + 1) % this.buf.length
    if (this.count < this.buf.length) this.count++
  }

  /** Sample the recorded pose `delaySec` seconds ago (clamped to oldest sample). */
  sample(now: number, delaySec: number, out?: PoseSample): PoseSample | null {
    if (this.count === 0) return null
    const target = now - Math.max(0, delaySec)
    const cap = this.buf.length
    let best = this.buf[(this.head - 1 + cap) % cap]
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - 1 - i + cap) % cap
      const s = this.buf[idx]
      best = s
      if (s.time <= target) break
    }
    if (out) {
      out.time = best.time
      out.x = best.x
      out.y = best.y
      out.z = best.z
      out.yaw = best.yaw
      out.pitch = best.pitch
      return out
    }
    return { ...best }
  }

  clear(): void {
    this.head = 0
    this.count = 0
  }
}

export interface MonitorMaterialOptions {
  /** Horizontal scanline strength (0..1, default 0.16). */
  scanlines?: number
  /** Scanline density (default 140). */
  scanlineCount?: number
  /** Static snow noise strength (0..1, default 0.06). */
  staticAmount?: number
  /** Screen color tint (e.g. cold CCTV green-blue `[0.84, 0.96, 0.92]` or neutral `[1,1,1]`). */
  tint?: [number, number, number]
  /** Emissive brightness gain (default 1.25). */
  brightness?: number
  /** Shared time uniform node (optional). */
  time?: any
}

/**
 * Creates a WebGPU-native TSL `MeshBasicNodeMaterial` for CRT/LCD security monitors or cinema screens.
 */
export function createMonitorMaterial(
  monitor: LiveMonitor,
  opts: MonitorMaterialOptions = {},
): { material: THREE.MeshBasicNodeMaterial; time: any; staticAmount: any; brightness: any } {
  const uTime = opts.time ?? uniform(0)
  const uScan = uniform(opts.scanlines ?? 0.16)
  const uStatic = uniform(opts.staticAmount ?? 0.06)
  const uBright = uniform(opts.brightness ?? 1.25)
  const scanCount = opts.scanlineCount ?? 140
  const tint = opts.tint ?? [0.88, 0.97, 0.94]

  const mat = new THREE.MeshBasicNodeMaterial({ fog: false })
  mat.colorNode = Fn(() => {
    const st = uv()
    const base = texture(monitor.texture, st).rgb
    const scan = sin(st.y.mul(float(scanCount * Math.PI * 2))).mul(0.5).add(0.5)
    const scanMul = float(1.0).sub(uScan.mul(scan))
    const snow = fract(sin(dot(st.mul(vec2(240.0, 140.0)).add(uTime.mul(19.0)), vec2(12.9898, 78.233))).mul(43758.5453))
    const vig = clamp(
      smoothstep(0.0, 0.08, st.x)
        .mul(smoothstep(0.0, 0.08, float(1.0).sub(st.x)))
        .mul(smoothstep(0.0, 0.08, st.y))
        .mul(smoothstep(0.0, 0.08, float(1.0).sub(st.y))),
      0.35,
      1.0,
    )
    const col = base.mul(vec3(tint[0], tint[1], tint[2])).mul(scanMul).add(vec3(snow.sub(0.5).mul(uStatic))).mul(uBright).mul(vig)
    return vec4(clamp(col, 0.0, 3.0), float(1.0))
  })()

  return { material: mat, time: uTime, staticAmount: uStatic, brightness: uBright }
}
