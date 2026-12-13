import * as THREE from 'three'

export type HdrFormat = 'R11F_G11F_B10F' | 'RGBA16F' | 'RGBA8'

export interface Caps {
  webgl2: boolean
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

function testRenderableFormat(
  gl: WebGL2RenderingContext,
  internalFormat: number,
  format: number,
  type: number,
): boolean {
  const tex = gl.createTexture()
  const fbo = gl.createFramebuffer()
  if (!tex || !fbo) return false
  const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING)
  const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D)
  try {
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    return ok && gl.getError() === gl.NO_ERROR
  } catch {
    return false
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo)
    gl.bindTexture(gl.TEXTURE_2D, prevTex)
    gl.deleteFramebuffer(fbo)
    gl.deleteTexture(tex)
  }
}

export function probeCaps(renderer: THREE.WebGLRenderer): Caps {
  const gl = renderer.getContext()
  const webgl2 = renderer.capabilities.isWebGL2
  let hdrFormat: HdrFormat = 'RGBA8'

  if (webgl2) {
    const gl2 = gl as WebGL2RenderingContext
    // Request float/half-float color buffer extensions before probing FBO completeness.
    const hasFloat = !!gl2.getExtension('EXT_color_buffer_float')
    const hasHalfFloat = hasFloat || !!gl2.getExtension('EXT_color_buffer_half_float')
    if (hasFloat && testRenderableFormat(gl2, gl2.R11F_G11F_B10F, gl2.RGB, gl2.HALF_FLOAT)) {
      hdrFormat = 'R11F_G11F_B10F'
    } else if (hasHalfFloat && testRenderableFormat(gl2, gl2.RGBA16F, gl2.RGBA, gl2.HALF_FLOAT)) {
      hdrFormat = 'RGBA16F'
    }
  }

  const dbg = gl.getExtension('WEBGL_debug_renderer_info')
  const rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : ''
  const software = /swiftshader|llvmpipe|software|basic render/i.test(rendererName)
  const integrated = !software && /intel|uhd|iris|radeon\(tm\) graphics|apple gpu|adreno|mali/i.test(rendererName)

  const touch =
    typeof matchMedia === 'function' &&
    (matchMedia('(pointer: coarse)').matches ||
      (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)))

  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined
  const cores = nav?.hardwareConcurrency || 4
  const memoryGB = nav?.deviceMemory || 8

  return {
    webgl2,
    hdrFormat,
    maxSamples: renderer.capabilities.maxSamples || 0,
    parallelCompile: !!gl.getExtension('KHR_parallel_shader_compile'),
    multiDraw: !!gl.getExtension('WEBGL_multi_draw'),
    timerQuery: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
    software,
    integrated,
    touch,
    cores,
    memoryGB,
    maxTexture: renderer.capabilities.maxTextureSize || 4096,
    rendererName,
  }
}
