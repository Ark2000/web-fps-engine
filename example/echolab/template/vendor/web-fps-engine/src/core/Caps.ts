import * as THREE from 'three/webgpu'

export type RenderBackend = 'webgpu' | 'webgl2'
export type HdrFormat = 'R11F_G11F_B10F' | 'RGBA16F' | 'RGBA8'

export interface Caps {
  backend: RenderBackend
  webgpu: boolean
  webgl2: boolean
  compute: boolean
  hdrFormat: HdrFormat
  maxSamples: number
  parallelCompile: boolean
  multiDraw: boolean
  timerQuery: boolean
  software: boolean
  integrated: boolean
  touch: boolean
  cores: number
  memoryGB: number
  maxTexture: number
  rendererName: string
}

interface GpuDeviceLike {
  limits?: { maxTextureDimension2D?: number }
  features?: { has(name: string): boolean }
  adapterInfo?: { vendor?: string; architecture?: string; description?: string; device?: string }
}

interface GpuAdapterLike {
  info?: { vendor?: string; architecture?: string; description?: string; device?: string }
}

interface BackendLike {
  isWebGPUBackend?: boolean
  isWebGLBackend?: boolean
  device?: GpuDeviceLike
  adapter?: GpuAdapterLike
  gl?: WebGL2RenderingContext
}

export function probeCaps(renderer: THREE.WebGPURenderer): Caps {
  const backendObj = (renderer as unknown as { backend?: BackendLike }).backend
  const isWebGPU = !!backendObj?.isWebGPUBackend
  const backend: RenderBackend = isWebGPU ? 'webgpu' : 'webgl2'

  let rendererName = ''
  let hdrFormat: HdrFormat = isWebGPU ? 'RGBA16F' : 'RGBA8'
  let maxSamples = 4
  let maxTexture = 4096
  let parallelCompile = isWebGPU
  let multiDraw = isWebGPU
  let timerQuery = false

  if (isWebGPU) {
    const adapter = backendObj?.adapter
    const device = backendObj?.device
    const info =
      device?.adapterInfo ??
      (adapter as unknown as { info?: { vendor?: string; architecture?: string; description?: string; device?: string } })?.info
    if (info) {
      rendererName = [info.vendor, info.architecture, info.description || info.device].filter(Boolean).join(' ')
    }
    if (device?.limits?.maxTextureDimension2D) {
      maxTexture = device.limits.maxTextureDimension2D
    }
    if (device?.features?.has('timestamp-query')) {
      timerQuery = true
    }
    if (device?.features?.has('rg11b10ufloat-renderable')) {
      hdrFormat = 'R11F_G11F_B10F'
    } else {
      hdrFormat = 'RGBA16F'
    }
    maxSamples = 4
  } else {
    const gl = backendObj?.gl
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info')
      rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : ''
      const hasFloat = !!gl.getExtension('EXT_color_buffer_float')
      const hasHalfFloat = hasFloat || !!gl.getExtension('EXT_color_buffer_half_float')
      hdrFormat = hasHalfFloat ? 'RGBA16F' : 'RGBA8'
      maxSamples = Number(gl.getParameter(gl.MAX_SAMPLES)) || 0
      maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096
      parallelCompile = !!gl.getExtension('KHR_parallel_shader_compile')
      multiDraw = !!gl.getExtension('WEBGL_multi_draw')
      timerQuery = !!gl.getExtension('EXT_disjoint_timer_query_webgl2')
    }
  }

  const software = /swiftshader|llvmpipe|software|basic render/i.test(rendererName)
  const integrated =
    !software && /intel|xe-lpg|uhd|iris|radeon\(tm\) graphics|apple gpu|adreno|mali/i.test(rendererName)

  const touch =
    typeof matchMedia === 'function' &&
    (matchMedia('(pointer: coarse)').matches ||
      (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)))

  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined
  const cores = nav?.hardwareConcurrency || 4
  const memoryGB = nav?.deviceMemory || 8

  return {
    backend,
    webgpu: isWebGPU,
    webgl2: !isWebGPU,
    compute: isWebGPU,
    hdrFormat,
    maxSamples,
    parallelCompile,
    multiDraw,
    timerQuery,
    software,
    integrated,
    touch,
    cores,
    memoryGB,
    maxTexture,
    rendererName,
  }
}
