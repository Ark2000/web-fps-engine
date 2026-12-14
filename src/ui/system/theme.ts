import type { UITheme } from './types.js'

/** A warm, low-key default. Themes are plain data, not shared mutable state. */
export function createUITheme(overrides: Partial<UITheme> = {}): UITheme {
  const theme: UITheme = {
    text: '#f4eee2',
    accent: '#ffcf7e',
    muted: '#babbb8',
    warning: '#ff977e',
    background: '#0b1014',
    font: 'system-ui, sans-serif',
    display: 'Georgia, "Times New Roman", serif',
    mono: 'Consolas, "SFMono-Regular", monospace',
    tracking: 0.13,
    scale: 1,
    reducedMotion: false,
    contrast: false,
    ...overrides,
  }
  if (theme.contrast) {
    theme.muted = theme.text
    theme.background = '#020406'
  }
  theme.scale = Number.isFinite(theme.scale) ? Math.min(2, Math.max(0.75, theme.scale)) : 1
  return theme
}
