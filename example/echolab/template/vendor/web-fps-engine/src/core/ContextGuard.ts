export interface ContextLostInfo {
  api?: string
  reason?: string | null
  message?: string
}

export interface ContextHandlers {
  lost?: (info?: ContextLostInfo) => void
  restored?: () => Promise<void> | void
}

/**
 * Unified GPU context/device loss guard supporting BOTH WebGPU (`renderer.onDeviceLost`)
 * and WebGL2 fallback (`webglcontextlost` / `webglcontextrestored`).
 */
export class ContextGuard {
  private readonly canvas: HTMLCanvasElement
  private readonly handlers = new Set<ContextHandlers>()
  private readonly onLostInternal: (info?: ContextLostInfo) => void
  private readonly onRestoredInternal: () => Promise<void>
  private lost = false

  constructor(
    canvas: HTMLCanvasElement,
    onLostInternal: (info?: ContextLostInfo) => void,
    onRestoredInternal: () => Promise<void>,
  ) {
    this.canvas = canvas
    this.onLostInternal = onLostInternal
    this.onRestoredInternal = onRestoredInternal
    canvas.addEventListener('webglcontextlost', this.handleWebGLLost, false)
    canvas.addEventListener('webglcontextrestored', this.handleWebGLRestored, false)
  }

  get isLost(): boolean {
    return this.lost
  }

  add(h: ContextHandlers): () => void {
    this.handlers.add(h)
    return () => this.handlers.delete(h)
  }

  /** Programmatically signal a device/context loss (used by WebGPU `renderer.onDeviceLost` and QA). */
  notifyLost(info?: ContextLostInfo): void {
    if (this.lost) return
    this.lost = true
    this.onLostInternal(info)
    for (const h of this.handlers) {
      try {
        h.lost?.(info)
      } catch (err) {
        console.error('[wfe] context lost handler error', err)
      }
    }
  }

  /** Programmatically trigger recovery flow (after WebGPU re-init or WebGL restore). */
  notifyRestored(): Promise<void> {
    return this.restoreFlow()
  }

  private readonly handleWebGLLost = (e: Event): void => {
    e.preventDefault()
    this.notifyLost({ api: 'WebGL2', reason: 'context-lost', message: 'webglcontextlost' })
  }

  private readonly handleWebGLRestored = (): void => {
    void this.restoreFlow()
  }

  private async restoreFlow(): Promise<void> {
    if (!this.lost) return
    await new Promise<void>((r) => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => r())
      else setTimeout(r, 16)
    })
    this.lost = false
    try {
      await this.onRestoredInternal()
      for (const h of this.handlers) {
        await h.restored?.()
      }
    } catch (err) {
      console.error('[wfe] context restore error', err)
    }
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleWebGLLost)
    this.canvas.removeEventListener('webglcontextrestored', this.handleWebGLRestored)
    this.handlers.clear()
  }
}
