import * as THREE from 'three'
import { WFE_QUAD_VERT } from './chunks/glsl'

let sharedTri: THREE.BufferGeometry | null = null
let sharedCam: THREE.OrthographicCamera | null = null

/** Single oversized triangle covering [-1, 1] clip space with UVs [0, 1] inside viewport. */
export function getFullscreenGeometry(): THREE.BufferGeometry {
  if (!sharedTri) {
    sharedTri = new THREE.BufferGeometry()
    sharedTri.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    )
    sharedTri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2))
  }
  return sharedTri
}

export function getFullscreenCamera(): THREE.OrthographicCamera {
  if (!sharedCam) {
    sharedCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  }
  return sharedCam
}

export interface FullscreenPass {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  material: THREE.ShaderMaterial
  render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null): void
  dispose(): void
}

export function createFullscreenPass(
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>,
  blending: THREE.Blending = THREE.NoBlending,
): FullscreenPass {
  const material = new THREE.ShaderMaterial({
    vertexShader: WFE_QUAD_VERT,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    blending,
  })
  const mesh = new THREE.Mesh(getFullscreenGeometry(), material)
  mesh.frustumCulled = false
  const cam = getFullscreenCamera()
  return {
    mesh,
    material,
    render(renderer, target) {
      renderer.setRenderTarget(target)
      renderer.render(mesh, cam)
    },
    dispose() {
      material.dispose()
    },
  }
}
