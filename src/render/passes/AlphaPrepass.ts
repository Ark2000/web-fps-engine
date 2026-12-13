import * as THREE from 'three'

/**
 * Depth prepass helper for alpha-tested cutout foliage layers.
 * Renders the cutout layer twice with the exact same material/program (no shader recompile):
 *   1. colorWrite=false, depthWrite=true  -> populates Z-buffer with exact alpha-tested silhouette
 *   2. colorWrite=true, depthWrite=false, depthFunc=EqualDepth -> shades only visible frontmost pixels
 */
export class AlphaPrepass {
  readonly layer: number
  private readonly materials: THREE.Material[] = []
  private readonly savedColorWrite: boolean[] = []
  private readonly savedDepthWrite: boolean[] = []
  private readonly savedDepthFunc: THREE.DepthModes[] = []

  constructor(layer = 4) {
    this.layer = layer
  }

  /** Register materials used by meshes on `this.layer` (call once after scene build). */
  register(material: THREE.Material): void {
    if (this.materials.includes(material)) return
    this.materials.push(material)
  }

  /** Auto-discover materials from scene objects placed on `this.layer`. */
  collectFromScene(scene: THREE.Scene): void {
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.layers.isEnabled(this.layer)) {
        const mat = (obj as THREE.Mesh).material
        if (Array.isArray(mat)) {
          for (let i = 0; i < mat.length; i++) this.register(mat[i])
        } else if (mat) {
          this.register(mat)
        }
      }
    })
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ): void {
    if (this.materials.length === 0) return
    const prevMask = camera.layers.mask
    const prevAutoClear = renderer.autoClear
    renderer.autoClear = false

    const mats = this.materials
    for (let i = 0; i < mats.length; i++) {
      this.savedColorWrite[i] = mats[i].colorWrite
      this.savedDepthWrite[i] = mats[i].depthWrite
      this.savedDepthFunc[i] = mats[i].depthFunc
      mats[i].colorWrite = false
      mats[i].depthWrite = true
      mats[i].depthFunc = THREE.LessEqualDepth
    }

    camera.layers.set(this.layer)
    renderer.render(scene, camera)

    for (let i = 0; i < mats.length; i++) {
      mats[i].colorWrite = true
      mats[i].depthWrite = false
      mats[i].depthFunc = THREE.EqualDepth
    }
    renderer.render(scene, camera)

    for (let i = 0; i < mats.length; i++) {
      mats[i].colorWrite = this.savedColorWrite[i]
      mats[i].depthWrite = this.savedDepthWrite[i]
      mats[i].depthFunc = this.savedDepthFunc[i]
    }
    camera.layers.mask = prevMask
    renderer.autoClear = prevAutoClear
  }
}
