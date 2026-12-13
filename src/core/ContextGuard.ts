export interface ContextHandlers {
  lost?: () => void
  restored?: () => Promise<void> | void
}

export class ContextGuard {
  private readonly canvas: HTMLCanvasElement
  private readonly handlers = new Set<ContextHandlers>()
  private readonly onLostInternal: () => void
  private readonly onRestoredInternal: () => Promise<void>
  private lost = false

  constructor(
    canvas: HTMLCanvasElement,
    onLostInternal: () => void,
    onRestoredInternal: () => Promise<void>,
  ) {
    this.canvas = canvas
    this.onLostInternal = onLostInternal
    this.onRestoredInternal = onRestoredInternal
    canvas.addEventListener('webglcontextlost', this.handleLost, false)
    canvas.addEventListener('webglcontextrestored', this.handleRestored, false)
  }

  get isLost(): boolean {
    return this.lost
  }

  add(h: ContextHandlers): () => void {
    this.handlers.add(h)
    return () => this.handlers.delete(h)
  }

  private readonly handleLost = (e: Event): void => {
    e.preventDefault()
    if (this.lost) return
    this.lost = true
    this.onLostInternal()
    for (const h of this.handlers) {
      try {
        h.lost?.()
      } catch (err) {
        console.error('[wfe] context lost handler error', err)
      }
    }
  }

  private readonly handleRestored = (): void => {
    void this.restoreFlow()
  }

  private async restoreFlow(): Promise<void> {
    if (!this.lost) return
    // Wait one microtask/frame so Three.js finishes its internal context re-init.
    await new Promise<void>((r) => requestAnimationFrame(() => r()))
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
    this.canvas.removeEventListener('webglcontextlost', this.handleLost)
    this.canvas.removeEventListener('webglcontextrestored', this.handleRestored)
    this.handlers.clear()
  }
}
