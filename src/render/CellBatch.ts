import { BufferGeometry, Color, Group, InstancedMesh, Material, Matrix4 } from 'three/webgpu'

interface Bin {
  geometry: BufferGeometry
  material: Material
  matrices: number[]
  tints: number[]
}

/**
 * Compile repeated, fixed scenery into independent frustum-cullable cells.
 * Input transforms are copied immediately and are local to the returned group.
 * Geometry and material stay owned by the caller. No scene mutations until finish().
 */
export class CellBatch {
  private bins = new Map<string, Bin>()
  private readonly tint = new Color()
  constructor(
    readonly span = 16,
    readonly verticalSpan = span,
  ) {
    if (!(span > 0 && verticalSpan > 0)) throw new RangeError('Cell size must be positive')
  }
  add(geometry: BufferGeometry, material: Material, matrix: Matrix4, color: number | Color = 0xffffff) {
    const e = matrix.elements
    const key = [
      geometry.id,
      material.id,
      Math.round(e[12] / this.span),
      Math.round(e[13] / this.verticalSpan),
      Math.round(e[14] / this.span),
    ].join('/')
    let bin = this.bins.get(key)
    if (!bin) {
      bin = { geometry, material, matrices: [], tints: [] }
      this.bins.set(key, bin)
    }
    for (let i = 0; i < 16; i++) bin.matrices.push(e[i])
    this.tint.set(color)
    bin.tints.push(this.tint.r, this.tint.g, this.tint.b)
  }
  finish(): Group {
    const root = new Group()
    let total = 0
    for (const [name, bin] of this.bins) {
      const count = bin.tints.length / 3
      const mesh = new InstancedMesh(bin.geometry, bin.material, count)
      mesh.name = name
      mesh.setColorAt(0, this.tint)
      mesh.instanceColor!.array.set(bin.tints)
      mesh.instanceMatrix.array.set(bin.matrices)
      mesh.computeBoundingSphere()
      mesh.matrixAutoUpdate = false
      root.add(mesh)
      total += count
    }
    root.userData.instances = total
    this.bins.clear()
    return root
  }
}
