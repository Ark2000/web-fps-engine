/** A toggle descriptor for the framework settings screen. */
export function performanceSetting(value = false) {
  return {
    id: 'setting:showPerformance',
    type: 'toggle',
    label: '性能信息',
    detail: '显示实时帧率（FPS）、平均帧时间（毫秒）和渲染分辨率。',
    labels: ['关闭', '开启'],
    value,
  } as const
}

/** Sample once per rendered frame, independently of simulation speed and dt clamping. */
export class PerformanceMeter {
  private start = -1
  private frames = 0
  private text = ''

  reset(): void {
    this.start = -1
    this.frames = 0
    this.text = ''
  }

  sample(width: number, height: number, now = performance.now()): string {
    if (this.start < 0) {
      this.start = now
      this.text = '— FPS   — ms   ' + width + '×' + height
    } else {
      this.frames++
      const elapsed = now - this.start
      if (elapsed >= 400) {
        const ms = elapsed / this.frames
        this.text = (1000 / ms).toFixed(0) + ' FPS   ' + ms.toFixed(2) + ' ms   ' + width + '×' + height
        this.start = now
        this.frames = 0
      }
    }
    return this.text
  }
}
