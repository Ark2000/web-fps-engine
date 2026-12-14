/** Text is measured with the active canvas font. Never assign a DOM element or use a CSS ruler. */
type MeasureContext = Pick<CanvasRenderingContext2D, 'measureText'>

let segmenter: Intl.Segmenter | undefined

function clusters(s: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    return Array.from(segmenter.segment(s), (part) => part.segment)
  }
  // Engines without Segmenter still keep combining marks, modifiers, flags and ZWJ sequences intact.
  const out: string[] = []
  for (const cp of s) {
    const last = out[out.length - 1]
    if (last && (last.endsWith('\u200d') || /[\p{M}\p{Emoji_Modifier}\u200d]/u.test(cp)
      || (/^\p{Regional_Indicator}$/u.test(last) && /\p{Regional_Indicator}/u.test(cp)))) {
      out[out.length - 1] += cp
    } else out.push(cp)
  }
  return out
}

// Measure whole runs so kerning, shaping and variable fonts use the exact same advances as fillText.
// Exponential search bounds work by the visible line length, even for very long journal entries.
function prefix(ctx: MeasureContext, chars: string[], start: number, width: number, suffix = ''): number {
  const fits = (end: number) => ctx.measureText(chars.slice(start, end).join('') + suffix).width <= width
  let lo = start
  let hi = Math.min(start + 8, chars.length)
  while (fits(hi)) {
    if (hi === chars.length) return hi
    lo = hi
    hi = Math.min(start + (hi - start) * 2, chars.length)
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return lo
}

/** Truncate one line at a grapheme boundary, including the suffix in the width budget. */
export function fitText(ctx: MeasureContext, text: string, maxWidth: number, suffix = '…'): string {
  if (!(maxWidth > 0)) return ''
  if (ctx.measureText(text).width <= maxWidth) return text
  if (ctx.measureText(suffix).width > maxWidth) return ''
  const chars = clusters(text)
  const end = prefix(ctx, chars, 0, maxWidth, suffix)
  return chars.slice(0, end).join('').trimEnd() + suffix
}

const opening = /^[（《「『【〈［(“‘\[]/u
const closing = /^[，。！？：；、…）》」』】〉］)”’\],.!?:;]/u
const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

function breakAt(chars: string[], start: number, end: number): number {
  if (end >= chars.length) return end
  for (let i = end; i > start; i--) {
    const a = chars[i - 1]
    const b = chars[i]
    if (closing.test(b) || opening.test(a)) continue
    if (/[\s\-‐/]/u.test(a) || /\s/u.test(b) || eastAsian.test(a) || eastAsian.test(b)) return i
  }
  // A single very long word may occupy several lines. Keep at least one grapheme on each line.
  return end
}

// Repeatedly shaping a long, unchanged paragraph can cost more than drawing the entire menu.
// Keep a bounded per-context cache. A real measurement catches late font loading and fallback changes.
const paragraphs = new WeakMap<MeasureContext, Map<string, string[]>>()

/** Optional explicit invalidation after replacing a font with another of identical advance width. */
export function clearTextCache(ctx: MeasureContext): void {
  paragraphs.delete(ctx)
}

/**
 * Word-aware wrapping with explicit line breaks, CJK punctuation, and an optional line budget.
 * A glyph wider than the available column remains a single grapheme on its own line.
 */
export function wrapText(ctx: MeasureContext, text: string, maxWidth: number, maxLines = Infinity): string[] {
  if (text.length < 32 || text.length > 8192 || !('font' in ctx)) {
    return wrap(ctx, text, maxWidth, maxLines)
  }
  const c = ctx as CanvasRenderingContext2D
  const key = [maxWidth, maxLines, c.font, c.direction, c.fontKerning, c.fontStretch, c.fontVariantCaps,
    c.letterSpacing, c.wordSpacing, c.textRendering, ctx.measureText(text).width, text].join('\u0000')
  let cache = paragraphs.get(ctx)
  if (!cache) paragraphs.set(ctx, cache = new Map())
  const hit = cache.get(key)
  if (hit) return hit.slice()
  const rows = wrap(ctx, text, maxWidth, maxLines)
  if (cache.size >= 64) cache.delete(cache.keys().next().value!)
  cache.set(key, rows.slice())
  return rows
}

function wrap(ctx: MeasureContext, text: string, maxWidth: number, maxLines: number): string[] {
  const limit = Math.floor(maxLines)
  if (!(maxWidth > 0 && limit > 0)) return []
  const lines: string[] = []
  function truncated(): string[] {
    lines[limit - 1] = fitText(ctx, lines[limit - 1] + '…', maxWidth)
    return lines
  }
  for (const paragraph of text.split(/\r\n?|\n/u)) {
    if (lines.length >= limit) return truncated()
    if (ctx.measureText(paragraph).width <= maxWidth) {
      lines.push(paragraph)
      continue
    }
    const chars = clusters(paragraph)
    let start = 0
    while (start < chars.length) {
      const fit = Math.max(start + 1, prefix(ctx, chars, start, maxWidth))
      const end = breakAt(chars, start, fit)
      lines.push(chars.slice(start, end).join('').trimEnd())
      start = end
      while (start < chars.length && /\s/u.test(chars[start])) start++
      if (lines.length >= limit && start < chars.length) return truncated()
    }
  }
  return lines
}

export interface UITextOptions {
  /** Canvas font shorthand. Defaults to the current font. */
  font?: string
  maxWidth?: number
  maxLines?: number
  lineHeight?: number
  align?: CanvasTextAlign
  color?: CanvasRenderingContext2D['fillStyle']
}

export interface UITextBlock {
  lines: string[]
  width: number
  height: number
  lineHeight: number
}

function layout(ctx: CanvasRenderingContext2D, text: string, o: UITextOptions): UITextBlock {
  if (o.font) ctx.font = o.font
  const lines = wrapText(ctx, text, o.maxWidth ?? Infinity, o.maxLines)
  const em = Number(ctx.font.match(/([\d.]+)px/u)?.[1]) || 16
  const lineHeight = o.lineHeight ?? Math.ceil(em * 1.25)
  let width = 0
  for (const line of lines) width = Math.max(width, ctx.measureText(line).width)
  return { lines, lineHeight, width, height: lineHeight * lines.length }
}

/** Return precisely the rows and line boxes that drawText will paint, without changing the context. */
export function measureTextBlock(ctx: CanvasRenderingContext2D, text: string, o: UITextOptions = {}): UITextBlock {
  ctx.save()
  try {
    return layout(ctx, text, o)
  } finally {
    ctx.restore()
  }
}

/** x is the text alignment anchor. top is the top of the first line box. */
export function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, top: number, o: UITextOptions = {}): UITextBlock {
  ctx.save()
  try {
    const block = layout(ctx, text, o)
    ctx.textAlign = o.align ?? 'left'
    ctx.textBaseline = 'middle'
    if (o.color) ctx.fillStyle = o.color
    for (let i = 0; i < block.lines.length; i++) {
      const y = top + (i + 0.5) * block.lineHeight
      if (o.maxWidth !== undefined && block.width > o.maxWidth) ctx.fillText(block.lines[i], x, y, o.maxWidth)
      else ctx.fillText(block.lines[i], x, y)
    }
    return block
  } finally {
    ctx.restore()
  }
}
