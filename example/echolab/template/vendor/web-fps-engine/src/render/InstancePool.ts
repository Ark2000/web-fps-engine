import * as THREE from 'three/webgpu'
import { scratch } from '../core/scratch'

export type InstanceHandle = number

export interface InstancePoolOptions {
  capacity?: number
  dynamic?: boolean
  castShadow?: boolean
  receiveShadow?: boolean
  radius?: number
}

/**
 * High-performance InstancedMesh pool with arbitrary capacity (no 32-bit bitmask!),
 * O(1) swap-remove, union frustum culling, and dirty-span GPU buffer uploads.
 */
export class InstancePool {
  readonly mesh: THREE.InstancedMesh
  private readonly geometry: THREE.BufferGeometry
  private readonly material: THREE.Material
  private readonly baseCenter = new THREE.Vector3()
  private readonly baseRadius: number
  private readonly dynamic: boolean

  private capacity: number
  private count = 0
  private nextHandle = 0

  private matrices: Float32Array // 16 floats per slot
  private spheres: Float32Array // 4 floats (cx, cy, cz, r) per slot
  private visible: Uint8Array // 1 byte per slot
  private slotToHandle: Uint32Array
  private handleToSlot: Int32Array
  private freeHandles: number[] = []

  private dirtyAll = true
  private dirtyMin = 0
  private dirtyMax = -1
  private lastCullHash = -1
  private lastVisibleCount = -1

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    opts: InstancePoolOptions = {},
  ) {
    this.geometry = geometry
    this.material = material
    this.dynamic = opts.dynamic ?? false
    this.capacity = Math.max(8, opts.capacity ?? 64)

    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    if (geometry.boundingSphere) {
      this.baseCenter.copy(geometry.boundingSphere.center)
      this.baseRadius = opts.radius ?? geometry.boundingSphere.radius
    } else {
      this.baseRadius = opts.radius ?? 1
    }

    this.matrices = new Float32Array(this.capacity * 16)
    this.spheres = new Float32Array(this.capacity * 4)
    this.visible = new Uint8Array(this.capacity)
    this.slotToHandle = new Uint32Array(this.capacity)
    this.handleToSlot = new Int32Array(this.capacity).fill(-1)

    this.mesh = new THREE.InstancedMesh(geometry, material, this.capacity)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.castShadow = opts.castShadow ?? true
    this.mesh.receiveShadow = opts.receiveShadow ?? true
    if (this.dynamic) {
      this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    }
  }

  get size(): number {
    return this.count
  }

  private grow(): void {
    const nextCap = this.capacity * 2
    const m = new Float32Array(nextCap * 16)
    m.set(this.matrices)
    this.matrices = m

    const s = new Float32Array(nextCap * 4)
    s.set(this.spheres)
    this.spheres = s

    const v = new Uint8Array(nextCap)
    v.set(this.visible)
    this.visible = v

    const s2h = new Uint32Array(nextCap)
    s2h.set(this.slotToHandle)
    this.slotToHandle = s2h

    const h2s = new Int32Array(nextCap).fill(-1)
    h2s.set(this.handleToSlot)
    this.handleToSlot = h2s

    const gpuArr = new Float32Array(nextCap * 16)
    gpuArr.set(this.mesh.instanceMatrix.array as Float32Array)
    const nextAttr = new THREE.InstancedBufferAttribute(gpuArr, 16)
    if (this.dynamic) nextAttr.setUsage(THREE.DynamicDrawUsage)
    this.mesh.instanceMatrix = nextAttr

    this.capacity = nextCap
    this.dirtyAll = true
    this.lastCullHash = -1
  }

  private writeSphere(slot: number, m: THREE.Matrix4): void {
    const e = m.elements
    const sx = Math.hypot(e[0], e[1], e[2])
    const sy = Math.hypot(e[4], e[5], e[6])
    const sz = Math.hypot(e[8], e[9], e[10])
    const maxScale = sx > sy ? (sx > sz ? sx : sz) : sy > sz ? sy : sz
    const bx = this.baseCenter.x
    const by = this.baseCenter.y
    const bz = this.baseCenter.z
    const off = slot * 4
    this.spheres[off] = e[0] * bx + e[4] * by + e[8] * bz + e[12]
    this.spheres[off + 1] = e[1] * bx + e[5] * by + e[9] * bz + e[13]
    this.spheres[off + 2] = e[2] * bx + e[6] * by + e[10] * bz + e[14]
    this.spheres[off + 3] = this.baseRadius * maxScale
  }

  add(matrix: THREE.Matrix4, visible = true): InstanceHandle {
    if (this.count >= this.capacity) this.grow()
    const handle = this.freeHandles.length > 0 ? this.freeHandles.pop()! : this.nextHandle++
    if (handle >= this.handleToSlot.length) this.grow()

    const slot = this.count++
    this.handleToSlot[handle] = slot
    this.slotToHandle[slot] = handle
    this.visible[slot] = visible ? 1 : 0
    this.matrices.set(matrix.elements, slot * 16)
    this.writeSphere(slot, matrix)
    this.markDirty(slot)
    return handle
  }

  set(handle: InstanceHandle, matrix: THREE.Matrix4): void {
    const slot = this.handleToSlot[handle]
    if (slot < 0) return
    this.matrices.set(matrix.elements, slot * 16)
    this.writeSphere(slot, matrix)
    this.markDirty(slot)
  }

  setTRS(handle: InstanceHandle, pos: THREE.Vector3, quat: THREE.Quaternion, scale: THREE.Vector3): void {
    scratch.m4a.compose(pos, quat, scale)
    this.set(handle, scratch.m4a)
  }

  setVisible(handle: InstanceHandle, on: boolean): void {
    const slot = this.handleToSlot[handle]
    if (slot < 0) return
    const next = on ? 1 : 0
    if (this.visible[slot] === next) return
    this.visible[slot] = next
    this.dirtyAll = true
    this.lastCullHash = -1
  }

  remove(handle: InstanceHandle): void {
    const slot = this.handleToSlot[handle]
    if (slot < 0) return
    const last = --this.count
    if (slot !== last) {
      const movedHandle = this.slotToHandle[last]
      this.matrices.copyWithin(slot * 16, last * 16, last * 16 + 16)
      this.spheres.copyWithin(slot * 4, last * 4, last * 4 + 4)
      this.visible[slot] = this.visible[last]
      this.slotToHandle[slot] = movedHandle
      this.handleToSlot[movedHandle] = slot
    }
    this.handleToSlot[handle] = -1
    this.freeHandles.push(handle)
    this.dirtyAll = true
    this.lastCullHash = -1
  }

  private markDirty(slot: number): void {
    if (this.dirtyMax < 0) {
      this.dirtyMin = slot
      this.dirtyMax = slot
    } else {
      if (slot < this.dirtyMin) this.dirtyMin = slot
      if (slot > this.dirtyMax) this.dirtyMax = slot
    }
  }

  /**
   * Compact all visible instances passing ANY of the provided frustums into GPU instanceMatrix.
   * Pass `forceAll = true` when rendering a static shadow map that needs off-camera casters.
   */
  cull(frustums: readonly THREE.Frustum[], forceAll = false): number {
    const n = this.count
    if (n === 0) {
      this.mesh.count = 0
      this.mesh.visible = false
      return 0
    }

    const dst = this.mesh.instanceMatrix.array as Float32Array
    const mats = this.matrices
    const spheres = this.spheres
    const vis = this.visible
    const sphere = scratch.sphere
    const fCount = frustums.length

    let outCount = 0
    let hash = 2166136261 >>> 0

    // Fast path: when no culling is active and only a subrange of matrices changed, upload dirty span only.
    if (forceAll && !this.dirtyAll && this.lastVisibleCount === n && this.dirtyMax >= 0) {
      const start = this.dirtyMin * 16
      const end = (this.dirtyMax + 1) * 16
      dst.set(mats.subarray(start, end), start)
      this.mesh.instanceMatrix.clearUpdateRanges()
      this.mesh.instanceMatrix.addUpdateRange(start, end - start)
      this.mesh.instanceMatrix.needsUpdate = true
      this.dirtyMin = 0
      this.dirtyMax = -1
      return n
    }

    const hadMatrixMutation = this.dirtyAll || this.dirtyMax >= 0
    let writeOffset = 0

    for (let i = 0; i < n; i++) {
      if (!vis[i]) continue
      let keep = forceAll || fCount === 0
      if (!keep) {
        const sOff = i * 4
        sphere.center.set(spheres[sOff], spheres[sOff + 1], spheres[sOff + 2])
        sphere.radius = spheres[sOff + 3]
        for (let f = 0; f < fCount; f++) {
          if (frustums[f].intersectsSphere(sphere)) {
            keep = true
            break
          }
        }
      }
      if (keep) {
        hash = Math.imul(hash ^ i, 16777619) >>> 0
        if (hadMatrixMutation || hash !== this.lastCullHash || outCount >= this.lastVisibleCount) {
          dst.set(mats.subarray(i * 16, i * 16 + 16), writeOffset)
        }
        writeOffset += 16
        outCount++
      }
    }

    const changed = hadMatrixMutation || hash !== this.lastCullHash || outCount !== this.lastVisibleCount
    if (changed) {
      // If hash diverged mid-loop before we started copying, ensure full contiguous copy.
      if (!hadMatrixMutation && outCount > 0) {
        let w = 0
        for (let i = 0; i < n; i++) {
          if (!vis[i]) continue
          let keep = forceAll || fCount === 0
          if (!keep) {
            const sOff = i * 4
            sphere.center.set(spheres[sOff], spheres[sOff + 1], spheres[sOff + 2])
            sphere.radius = spheres[sOff + 3]
            for (let f = 0; f < fCount; f++) {
              if (frustums[f].intersectsSphere(sphere)) {
                keep = true
                break
              }
            }
          }
          if (keep) {
            dst.set(mats.subarray(i * 16, i * 16 + 16), w)
            w += 16
          }
        }
      }
      this.mesh.count = outCount
      this.mesh.visible = outCount > 0
      if (outCount > 0) {
        this.mesh.instanceMatrix.clearUpdateRanges()
        this.mesh.instanceMatrix.addUpdateRange(0, outCount * 16)
        this.mesh.instanceMatrix.needsUpdate = true
      }
      this.lastCullHash = hash
      this.lastVisibleCount = outCount
      this.dirtyAll = false
      this.dirtyMin = 0
      this.dirtyMax = -1
    }

    return outCount
  }

  dispose(): void {
    this.mesh.dispose()
    this.geometry.dispose()
    this.material.dispose()
  }
}
