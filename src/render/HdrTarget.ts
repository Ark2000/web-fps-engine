import * as THREE from 'three'
import type { HdrFormat } from '../core/Caps'

export interface HdrTargetOptions {
  depth?: boolean
  samples?: number
  format?: HdrFormat
  minFilter?: THREE.MinificationTextureFilter
  magFilter?: THREE.MagnificationTextureFilter
}

export function createHdrTarget(
  width: number,
  height: number,
  opts: HdrTargetOptions = {},
): THREE.WebGLRenderTarget {
  const fmt = opts.format ?? 'RGBA16F'
  const isFloat = fmt !== 'RGBA8'
  const targetOpts: THREE.RenderTargetOptions = {
    type: isFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: opts.minFilter ?? THREE.LinearFilter,
    magFilter: opts.magFilter ?? THREE.LinearFilter,
    depthBuffer: opts.depth ?? false,
    stencilBuffer: false,
    samples: opts.samples ?? 0,
  }
  if (fmt === 'R11F_G11F_B10F' && (opts.samples ?? 0) === 0) {
    // Packed 32-bit float format (half the bandwidth of RGBA16F) for non-MSAA color passes.
    // WebGL2 requires RGB format + UNSIGNED_INT_10F_11F_11F_REV with R11F_G11F_B10F.
    targetOpts.format = THREE.RGBFormat
    targetOpts.type = THREE.UnsignedInt101111Type
    targetOpts.internalFormat = 'R11F_G11F_B10F' as THREE.PixelFormatGPU
  }
  const rt = new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), targetOpts)
  if (opts.depth) {
    rt.depthTexture = new THREE.DepthTexture(Math.max(1, width), Math.max(1, height), THREE.UnsignedIntType)
  }
  return rt
}
