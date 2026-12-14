import { createCanvas } from '@napi-rs/canvas'
import { TextureLibrary as Textures, texels as pixels } from '../template/src/gpu-shared.mjs'
export { MeshBank, SceneTransforms, vertexFormat } from '../template/src/gpu-shared.mjs'

export const texels = t => pixels(t,createCanvas)
export class TextureLibrary extends Textures {
  constructor(device,layout){super(device,layout,createCanvas)}
}
