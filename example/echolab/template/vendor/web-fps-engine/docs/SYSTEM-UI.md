# Canvas system UI

Import from `web-fps-engine/ui` to run menus, inventory, journal pages or a HUD on a supplied 2D canvas. The standalone entry loads no renderer, game content, fonts or network resources. It can be imported in Node. The main engine entry re-exports the same classes. `I18n` and `OverlayManager` are available from either path.

The game owns the screen data, settings, simulation clock and save files. `SystemUI` draws a screen and returns actions. `CanvasSurface` draws and hit-tests in one logical coordinate space. Use the surface on its own for a custom interface or add controls around a system view.

## Connect one screen

Pass a canvas with an independently sized display box, a 2D context available and touch gestures reserved for the game. Call `frame` from the game's existing render loop, including while world simulation is paused. Both time arguments are seconds.

```ts
import {
  CanvasSurface, SystemUI, createUITheme,
  type UIAction, type UIScreen,
} from 'web-fps-engine/ui'

export function mountMenu(canvas: HTMLCanvasElement, onAction: (a: UIAction) => void) {
  const surface = new CanvasSurface(canvas, e => { ui.handle(e) })
  const ui = new SystemUI(surface, onAction, createUITheme({ accent: '#f1bd71' }))
  let screen: UIScreen = {
    kind: 'menu', title: 'Nightfall', eyebrow: 'Chapter IV',
    items: [
      { id: 'resume', label: 'Continue', detail: 'North station' },
      { id: 'prefs', label: 'Settings' },
    ],
  }

  const listeners = new AbortController()
  const signal = listeners.signal
  canvas.tabIndex = 0
  for (const phase of ['down', 'move', 'up', 'cancel'] as const) {
    const name = `pointer${phase}` as const
    canvas.addEventListener(name, e => {
      if (!surface.pointer(phase, e)) return
      if (phase === 'down') {
        canvas.focus({ preventScroll: true })
        canvas.setPointerCapture(e.pointerId)
      }
      e.preventDefault()
    }, { signal })
  }
  canvas.addEventListener('lostpointercapture', e => surface.pointer('cancel', e), { signal })
  canvas.addEventListener('wheel', e => {
    if (surface.wheel(e)) e.preventDefault()
  }, { signal, passive: false })
  canvas.addEventListener('keydown', e => {
    if (ui.key(e) || surface.key(e)) e.preventDefault()
  }, { signal })
  window.addEventListener('blur', () => surface.cancel(), { signal })

  function frame(time: number, dt: number, pad?: Gamepad) {
    surface.resize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio)
    surface.begin()
    ui.draw(screen, time)
    surface.end()
    surface.gamepad(pad, dt)
  }

  function show(next: UIScreen) {
    surface.cancel()
    ui.reset()
    screen = next
  }

  function dispose() {
    listeners.abort()
    surface.dispose()
  }
  return { frame, show, dispose, surface, ui }
}
```

Give the canvas keyboard focus when opening the menu. In a shared game input router, forward keydown to `ui.key(e)` first, then `surface.key(e)`. The host determines pointer capture, pointer lock, event propagation and modal ownership. Consume even blank clicks in an open modal. Keep unclaimed HUD input available to the scene. A transparent overlays-only canvas can also receive events forwarded from an identically positioned scene canvas.

## Screen contract

Pass plain data to `ui.draw(screen, timeSeconds)`. Every screen has a `kind` and a `title`. Optional common fields include `eyebrow`, `subtitle`, `status`, `items`, `tabs`, `footer`, `back`, `selected`, `background` and `transparent`. A separate `page` identifies distinct views sharing the same kind. Keep that value stable during ordinary updates such as a slider drag. Change pages with `surface.cancel()` and reset view navigation with `ui.reset()`.

An option has a unique `id` and a localized `label`. Optional data include `detail`, `hint`, `icon`, `disabled`, `active`, `warning`, `completed`, `index` and `image`. IDs are supplied by the host and must be unique across the visible page, including tabs and footer actions.

| Screen kind | Additional data and behavior |
|---|---|
| `title`, `menu`, `pause`, `saves` | Supply `items`, optional `body`, `image` or `emblem`. Use the same action IDs across input devices. |
| `dialog`, `error`, `loading` | Use `subtitle` for the message, `items` for available decisions and `progress` for a loading fraction. |
| `settings` | Supply `rows` of type `toggle`, `range`, `choice`, `binding` or `action`. Ranges take `min`, `max`, `step`, `value` and optional `format` or `unit`. Choices take `options` with a string value and label. The host captures and validates a new binding. |
| `journal`, `tasks`, `map` | Connect `selected` to the current entry. Supply `body`, `image`, `heading`, `caption` or `actions`. Map coordinates use the host's `map.width` and `map.height`, with optional rooms, paths, markers, objects and player pose. |
| `inventory` | Supply `columns`, `rows` and items with cell coordinates `x`, `y`, `w`, `h`. The host validates a proposed drop and redraws the accepted state. Set `externalDrag` for game-owned manipulation. |
| `inspect` | Supply an image or an external preview behind a transparent view. An optional `gesture` marks the input area for the host's orbit/zoom controller. |
| `hud` | Supply optional `caption`, `speaker`, `captionScale`, `captionBackground`, `notice`, `prompt`, `progress`, `crosshair` and positioned `controls`. |

`ui.handle(event)` returns whether the system view consumed the event. Forward the rest to custom controls. A `UIAction` carries the option ID, an optional `value` of type string, number or boolean, and optional `drop` coordinates in grid cells. Apply accepted changes to the host model before the next frame. The view never writes preferences or inventory data itself.

```ts
import { createUITheme, type UIScreen } from 'web-fps-engine/ui'

const theme = createUITheme({
  background: '#091319', text: '#eef5f4', muted: '#9ab4ba', accent: '#99decf',
  font: 'system-ui, sans-serif', display: 'Georgia, serif', mono: 'monospace',
  scale: 1.1, tracking: 0.08, contrast: false, reducedMotion: true,
})
const settings: UIScreen = {
  kind: 'settings', title: 'Sound', back: { id: 'return', label: 'Back' },
  rows: [
    { id: 'volume', label: 'Music', type: 'range', value: 65, min: 0, max: 100, step: 5, unit: '%' },
    { id: 'cc', label: 'Captions', type: 'toggle', value: true, labels: ['Off', 'On'] },
  ],
}
```

Call `ui.setTheme(theme)` to change colors, typography, contrast, motion and scale at runtime. Font properties are canvas font-family lists. `tracking` uses em units. Theme scale is independent of device pixel ratio. Ship or load any custom fonts and artwork in the host.

## Drawing and geometry

- `surface.resize(width, height, dpr)` updates the backing store only when required. Width and height are local logical pixels. Resizing logical dimensions releases active pointers. Use `surface.local(clientX, clientY)` for inset and scaled display boxes.
- `surface.setSafeArea({ left, top, right, bottom })` updates layout insets. `safeArea` is the remaining rectangle. Full-screen artwork can still reach the physical edges.
- `begin()` clears pixels and starts a new region list. `end()` restores drawing state and removes focus if its target disappeared. Redraw with stable IDs to retain focus and pointer ownership.
- `UIRect` contains `left`, `top`, `width`, `height`. Use `insetRect`, `intersectRects` and `containsPoint` for layout. Right and bottom edges are exclusive.
- `surface.clip(rect, draw)` intersects nested clips for drawing and input. Register hit regions in surface coordinates, including when drawing an image with a custom transform.
- `drawBox(ctx, rect, style)` accepts fill, stroke, line width and radius. `drawText(ctx, text, x, top, options)` and `measureTextBlock(ctx, text, options)` share line breaks, width, height and line height. Use `maxLines`, `maxWidth`, `font`, `lineHeight`, `align` and `color` for layout.
- `wrapText(ctx, text, width, maxLines?)` uses the current font, explicit breaks, word boundaries and CJK punctuation. `fitText(ctx, text, width, suffix?)` ellipsizes a single row at a grapheme boundary. Long paragraphs use a bounded cache per context. After replacing font resources, call `clearTextCache(ctx)` if the same family and advance width now produce different internal line breaks.

A custom control can be painted in the same frame as a system screen. Place it after `ui.draw` and before `surface.end`.

```ts
import { drawBox, drawText, type CanvasSurface } from 'web-fps-engine/ui'

export function drawReplay(surface: CanvasSurface) {
  const area = surface.safeArea
  const button = { left: area.left + 16, top: area.top + 16, width: 146, height: 48 }
  const id = 'play-recording'
  const active = surface.focusId === id || surface.hoverId === id || surface.pressed(id)
  drawBox(surface.ctx, button, { fill: active ? '#efd194' : '#1b2428', radius: 4 })
  drawText(surface.ctx, 'Play recording', button.left + 12, button.top + 14, {
    color: active ? '#101516' : '#ffffff', maxWidth: 122, maxLines: 1,
    font: '16px system-ui', lineHeight: 20,
  })
  surface.add({ ...button, id, label: 'Play recording' })
}
```

## Input and ownership

Register visible regions in paint order with `surface.add`. An optional `clip` limits just that region. `surface.regions` and `surface.region(id)` expose visible rectangles for automation and debugging. `surface.at(x, y)` returns the topmost enabled target. Disabled controls shield the controls behind them. Set `focusable: false` for pointer-only targets.

| Call | Result |
|---|---|
| `pointer(phase, e)` | Returns true for an owned pointer. One contact owns its original region through `down`, `move` and `up` or `cancel`. An inside release over the same ID sends `activate`. The release callback runs first. |
| `suppressActivation(pointerId)` | Suppresses a click when a drag, long press or scroll wins. Valid from a move or release handler, even if the browser coalesced intermediate moves. |
| `pressed(id)` | True while any contact owns that ID. Releasing one finger leaves other fingers active. |
| `focus(id)` | Silent focus selection. Use an empty string to clear. User navigation emits `focus`. Prefer a non-destructive initial action in confirmation dialogs. |
| `key(e)` | Handles Tab, Shift+Tab, arrows, Home, End, Enter, Space and Escape. `adjustable` targets receive left/right `adjust` with ±1. Optional `neighbors` overrides spatial navigation. |
| `wheel(e)` | Sends `scroll` in logical pixels. Background scroll has an empty ID, allowing a list to respond between rows. |
| `gamepad(pad, dt)` | Uses the standard D-pad and left stick for navigation, A for activation and B for `backId`. Directions repeat on the host clock. Pass null after disconnect. |
| `cancel()` | Releases all contacts and emits cancellation for each original owner. Call on focus loss, page transitions or interrupted gestures. |
| `dispose()` | Cancels contacts and discards the surface's retained state. Remove the host's input listeners as well. |

`UIEvent` includes `type`, `id`, local `x` and `y`, and optional `source`, `region`, `original` and `delta`. Pointer events carry the original region snapshot throughout a drag. Use the current region list for the latest display geometry. Recognize an action once, either on `activate` or through a gesture with activation suppressed.
