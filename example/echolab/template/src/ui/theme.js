import { createUITheme } from 'web-fps-engine/ui'
import { still } from '../art.js'
import titleURL from '../../concepts/system/art-laboratory.png'
import workbenchURL from '../../concepts/02-console.png'
import lockURL from '../../concepts/06-lock.png'
import radioURL from '../../concepts/05-east.png'
import darkroomURL from '../../concepts/10-darkroom.png'
import serviceURL from '../../concepts/09-service.png'
import caseURL from '../../concepts/08-case.png'

export const theme = createUITheme({
  background: '#070e13',
  text: '#f6f0e5',
  muted: '#b4bfc2',
  accent: '#f6cf8b',
  warning: '#ff9976',
  font: '"Microsoft YaHei UI", "PingFang SC", "Noto Sans SC", sans-serif',
  display: 'Georgia, "Songti SC", "Noto Serif CJK SC", SimSun, serif',
  mono: 'Consolas, "SFMono-Regular", "Microsoft YaHei UI", monospace',
  tracking: 0.145,
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
})

export function resizeSurface(s) {
  s.resize(innerWidth, innerHeight, Math.min(/Android/i.test(navigator.userAgent) ? 1.5 : 2.5, devicePixelRatio || 1))
  const style = getComputedStyle(s.canvas)
  const safe = {}
  for (const edge of ['top', 'left', 'right', 'bottom'])
    safe[edge] = parseFloat(style.getPropertyValue('--' + edge)) || 0
  s.setSafeArea(safe)
}

function image(url) {
  const im = new Image()
  im.src = url
  return im
}
export const laboratory = image(titleURL)
const plates = {
  workbench: image(workbenchURL),
  service: image(serviceURL),
  lock: image(lockURL),
  radio: image(radioURL),
  case: image(caseURL),
  darkroom: image(darkroomURL),
}
const locations = {
  walk: 'lab',
  inspect: 'workbench',
  drawer: 'service',
  case: 'case',
  panel: 'lock',
  radio: 'radio',
  door: 'lab',
  light: 'film',
  stress: 'film',
  sound: 'service',
  lore: 'workbench',
  photo: 'darkroom',
  loop: 'film',
  hide: 'radio',
  chase: 'film',
  save: 'duty',
  film: 'service',
  prefs: 'lab',
}
export const plate = (id) => plates[locations[id]] || still(locations[id])?.image || laboratory

function texture(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas
}

// Leave the typography and focus animation to SystemUI. The only title mark
// is a sequence of fading wave fronts, independent of the display font.
export const echo = texture(240, 160)
const c = echo.getContext('2d')
for (let i = 0; i < 4; i++) {
  const r = 76 - i * 15
  const ink = c.createLinearGradient(0, 80 - r, 0, 80 + r)
  ink.addColorStop(0, 'transparent')
  ink.addColorStop(0.5, theme.text)
  ink.addColorStop(1, 'transparent')
  c.strokeStyle = ink
  c.globalAlpha = 0.98 - i * 0.16
  c.lineWidth = 4 - i * 0.35
  c.beginPath()
  c.ellipse(8 + i * 54, 80, r * 0.6, r, 0, -1.44, 1.44)
  c.stroke()
}

// One small defocused plate for secondary views. Bake it once, avoiding
// per-frame CSS filters, canvas readbacks and changes to the live 3D camera.
export const ambient = texture(800, 450)
export const interfaceReady = Promise.all(
  [laboratory, ...Object.values(plates)].map((im) => im.decode()),
).then(() => {
  const ctx = ambient.getContext('2d')
  ctx.fillStyle = theme.background
  ctx.fillRect(0, 0, 800, 450)
  ctx.filter = 'blur(7px) brightness(1.32) saturate(0.83)'
  ctx.drawImage(laboratory, -112, -30, 950, 535)
})

export const two = (n) => String(Math.floor(n)).padStart(2, '0')
export const percent = (v) => Math.round(v * 100) + '%'
export const duration = (t) => [two(t / 3600), two((t / 60) % 60), two(t % 60)].join(':')
export const act = (id, label, icon, hint) => ({ id: 'act:' + id, label, icon, hint })
export const back = (touch, label = '返回') =>
  act('back', label, touch ? 'back' : undefined, touch ? undefined : 'Esc')
