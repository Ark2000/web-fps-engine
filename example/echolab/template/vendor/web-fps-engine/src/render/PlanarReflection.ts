import * as THREE from 'three/webgpu'
import {
  Fn,
  texture,
  uniform,
  screenUV,
  vec2,
  vec3,
  float,
  clamp,
  max,
  pow,
  dot,
  normalize,
  normalWorld,
  positionWorld,
  cameraPosition,
} from 'three/tsl'

export interface PlanarReflectionOptions {
  /** World Y coordinate of the horizontal reflective plane (default 0). */
  planeY?: number
  /** Render target resolution scale relative to main canvas (default 0.35). */
  resolutionScale?: number
  /** Update cadence in frames (1 = every frame, 2 = half-rate; default 1). */
  updateEvery?: number
  /** Optional layer mask bit to hide during reflection render (avoids WebGPU read/write texture hazard). */
  excludeObjects?: THREE.Object3D[]
  /** Optional background color override while rendering reflection. */
  clearColor?: THREE.ColorRepresentation
}

/**
 * WebGPU-safe horizontal planar floor reflection renderer (e.g. polished mall marble).
 * Automatically hides floor receiver meshes during the reflection pass so the reflection
 * texture is never bound as both color attachment and sampled texture simultaneously.
 */
export class PlanarReflection {
  readonly target: THREE.RenderTarget
  readonly camera: THREE.PerspectiveCamera
  readonly planeY: any
  readonly resolutionScale: number
  readonly updateEvery: number
  readonly excludeObjects: THREE.Object3D[]
  enabled = true

  private _planeY: number
  private _frame = 0
  private _width = 256
  private _height = 144
  private readonly _savedVis: boolean[] = []

  constructor(opts: PlanarReflectionOptions = {}) {
    this._planeY = opts.planeY ?? 0
    this.planeY = uniform(this._planeY)
    this.resolutionScale = Math.max(0.15, Math.min(0.75, opts.resolutionScale ?? 0.35))
    this.updateEvery = Math.max(1, Math.round(opts.updateEvery ?? 1))
    this.excludeObjects = opts.excludeObjects ? [...opts.excludeObjects] : []

    this.target = new THREE.RenderTarget(this._width, this._height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      type: THREE.UnsignedByteType,
    })
    this.target.texture.name = 'WfePlanarReflection'
    this.target.texture.generateMipmaps = false
    this.camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.08, 120)
  }

  get texture(): THREE.Texture {
    return this.target.texture
  }

  setPlaneY(y: number): void {
    this._planeY = y
    this.planeY.value = y
  }

  exclude(...objects: THREE.Object3D[]): this {
    for (const o of objects) {
      if (!this.excludeObjects.includes(o)) this.excludeObjects.push(o)
    }
    return this
  }

  resize(mainWidth: number, mainHeight: number): void {
    const w = Math.max(64, Math.round(mainWidth * this.resolutionScale))
    const h = Math.max(36, Math.round(mainHeight * this.resolutionScale))
    if (w !== this._width || h !== this._height) {
      this._width = w
      this._height = h
      this.target.setSize(w, h)
    }
  }

  /**
   * Render the mirrored scene into `this.target` before the main scene pass.
   * Safe for WebGPU because excluded floor meshes are hidden during the render pass.
   */
  render(renderer: THREE.WebGPURenderer, scene: THREE.Scene, mainCamera: THREE.PerspectiveCamera): boolean {
    if (!this.enabled) return false
    if (mainCamera.position.y <= this._planeY + 0.02) return false
    if (this._frame++ % this.updateEvery !== 0) return false

    const cam = this.camera
    cam.fov = mainCamera.fov
    cam.aspect = mainCamera.aspect
    cam.near = mainCamera.near
    cam.far = mainCamera.far
    cam.updateProjectionMatrix()

    // Mirror camera position & orientation across Y = planeY
    cam.position.copy(mainCamera.position)
    cam.position.y = 2 * this._planeY - mainCamera.position.y

    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(mainCamera.quaternion)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(mainCamera.quaternion)
    fwd.y = -fwd.y
    up.y = -up.y
    cam.up.copy(up)
    cam.lookAt(cam.position.x + fwd.x, cam.position.y + fwd.y, cam.position.z + fwd.z)
    cam.updateMatrixWorld()

    // Hide reflection receiver meshes to guarantee zero WebGPU read/write texture hazards
    const ex = this.excludeObjects
    this._savedVis.length = ex.length
    for (let i = 0; i < ex.length; i++) {
      this._savedVis[i] = ex[i].visible
      ex[i].visible = false
    }

    const prevTarget = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(scene, cam)
    renderer.setRenderTarget(prevTarget)

    for (let i = 0; i < ex.length; i++) {
      ex[i].visible = this._savedVis[i]
    }
    return true
  }

  dispose(): void {
    this.target.dispose()
  }
}

export interface ReflectionNodeOptions {
  /** Base reflection intensity (default 0.42). */
  strength?: number
  /** Schlick Fresnel exponent (default 3.2). */
  fresnelPower?: number
  /** Subtle UV distortion amount from surface normal/position (default 0.004). */
  distortion?: number
  /** Tint multiplier (default warm neutral ivory). */
  tint?: [number, number, number]
}

/**
 * TSL emissive/reflection helper for polished horizontal floors (`MeshStandardNodeMaterial`).
 * Samples the reflected screen-space render target with Fresnel grazing-angle falloff.
 */
export function planarReflectionNode(reflection: PlanarReflection, opts: ReflectionNodeOptions = {}): any {
  const uStrength = uniform(opts.strength ?? 0.42)
  const uPower = uniform(opts.fresnelPower ?? 3.2)
  const uDistort = uniform(opts.distortion ?? 0.004)
  const tint = opts.tint ?? [0.95, 0.96, 1.0]

  return Fn(() => {
    const viewDir = normalize(cameraPosition.sub(positionWorld))
    const ndv = clamp(dot(normalize(normalWorld), viewDir), 0.0, 1.0)
    const fresnel = pow(float(1.0).sub(ndv), uPower).mul(0.85).add(0.15)
    // Flip Y for mirrored planar camera projection in WebGPU/WebGL screen UV space
    const wobble = vec2(
      positionWorld.x.mul(1.7).sin().mul(uDistort),
      positionWorld.z.mul(1.9).cos().mul(uDistort),
    )
    const ruv = clamp(vec2(screenUV.x, float(1.0).sub(screenUV.y)).add(wobble), vec2(0.002), vec2(0.998))
    const refl = texture(reflection.texture, ruv).rgb
    const fadeDist = clamp(float(1.0).sub(cameraPosition.sub(positionWorld).length().div(42.0)), 0.0, 1.0)
    return refl.mul(vec3(tint[0], tint[1], tint[2])).mul(fresnel).mul(uStrength).mul(max(fadeDist, float(0.15)))
  })()
}
