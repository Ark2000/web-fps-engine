import * as THREE from 'three';
/** Single oversized triangle covering [-1, 1] clip space with UVs [0, 1] inside viewport. */
export declare function getFullscreenGeometry(): THREE.BufferGeometry;
export declare function getFullscreenCamera(): THREE.OrthographicCamera;
export interface FullscreenPass {
    mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    material: THREE.ShaderMaterial;
    render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null): void;
    dispose(): void;
}
export declare function createFullscreenPass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, blending?: THREE.Blending): FullscreenPass;
