import type { CanvasSurface, UIEvent } from '../canvas/index.js'
import type { UIAction, UIScreen, UISystemLayout, UITheme } from './types.js'
import { createUITheme } from './theme.js'
import { Paint } from './paint.js'
import { Navigation } from './navigation.js'
import { backdrop, footer } from './chrome.js'
import { dialog, menu } from './lists.js'
import { settings } from './settings.js'
import { inventory, inspect } from './inventory.js'
import { journal } from './journal.js'
import { hud } from './hud.js'

/**
 * Data in, semantic actions out. Call within surface.begin()/end(). The host
 * owns file dialogs, persistence, text localisation, rendering and time.
 */
export class SystemUI {
  readonly layout: UISystemLayout = {}
  private pendingInput?: NonNullable<UIScreen['input']>
  private theme: UITheme
  private input: NonNullable<UIScreen['input']> = globalThis.matchMedia?.('(pointer:coarse)').matches
    ? 'touch'
    : 'keyboard'
  private readonly nav: Navigation
  constructor(
    readonly surface: CanvasSurface,
    onAction: (action: UIAction) => void,
    theme: Partial<UITheme> = {},
  ) {
    this.theme = createUITheme(theme)
    this.nav = new Navigation(surface, onAction, this.layout)
  }
  setTheme(theme: Partial<UITheme>) {
    this.theme = createUITheme(theme)
  }
  reset() {
    this.nav.reset()
  }
  handle(event: UIEvent) {
    // Don't resize a button halfway through a press on a hybrid device.
    if (event.source === 'pointer' && (event.type === 'up' || event.type === 'cancel'))
      this.pendingInput = (event.original as PointerEvent)?.pointerType === 'touch' ? 'touch' : 'keyboard'
    if (event.source === 'keyboard' || event.source === 'gamepad') {
      this.pendingInput = undefined
      this.input = event.source
    }
    return this.nav.handle(event)
  }
  key(e: KeyboardEvent) {
    this.pendingInput = undefined
    this.input = 'keyboard'
    return this.nav.key(e)
  }
  draw(screen: UIScreen, timeSeconds = 0): void {
    const s = this.surface
    if (this.pendingInput && !this.nav.fingers.size) {
      this.input = this.pendingInput
      this.pendingInput = undefined
    }
    const hot = this.nav.begin(screen)
    for (const k of Object.keys(this.layout)) delete this.layout[k as keyof UISystemLayout]
    if (!(s.safeArea.width > 0 && s.safeArea.height > 0)) return
    const p = new Paint(
      s,
      this.theme,
      screen,
      this.layout,
      this.theme.reducedMotion ? 0 : timeSeconds,
      hot,
      screen.input ?? this.input,
      this.nav.register,
    )
    const c = s.ctx
    c.save()
    try {
      backdrop(p)
      switch (screen.kind) {
        case 'menu':
        case 'title':
        case 'pause':
        case 'saves':
          menu(p, this.nav, screen)
          break
        case 'dialog':
        case 'error':
        case 'loading':
          dialog(p, screen)
          break
        case 'settings':
          settings(p, this.nav, screen)
          break
        case 'journal':
        case 'map':
        case 'tasks':
          journal(p, this.nav, screen)
          break
        case 'inventory':
          inventory(p, this.nav, screen)
          break
        case 'inspect':
          inspect(p, screen)
          break
        case 'hud':
          hud(p, screen)
          break
      }
      footer(p)
      if (!s.focusId && hot && s.region(hot)?.focusable !== false && s.region(hot)) s.focus(hot)
    } finally {
      c.restore()
    }
  }
}
