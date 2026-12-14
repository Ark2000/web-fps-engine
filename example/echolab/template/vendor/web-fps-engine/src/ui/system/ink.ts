/** Original line art. Normalised strokes retain consistent weight at UI scale. */
const paths: Record<string, string> = {
  display: 'M3 9V4H9 M15 4H21V9 M3 15V20H9 M15 20H21V15',
  camera: 'M12 2 A10 10 0 0 1 12 22 A10 10 0 0 1 12 2 M3 8H15L21 18 M10 2L4 13L10 22 M20 7L14 17H3',
  sound: 'M3 10V14 M7.5 6V18 M12 2V22 M16.5 7V17 M21 9V15',
  controls: 'M12 1V6M12 18V23M1 12H6M18 12H23M12 4L20 12L12 20L4 12Z',
  access: 'M11 4A1.3 1.3 0 1 0 13.6 4A1.3 1.3 0 1 0 11 4 M3 7Q12 10 21 7 M12 9V12L8 22 M12 12L16 22',
  bag: 'M3 7H21V20H3Z M9 7V4H15V7M3 11H21M8 10V13M16 10V13',
  map: 'M2 5L8 2L16 5L22 2V19L16 22L8 19L2 22Z M8 2V19 M16 5V22',
  journal: 'M5 2H14L20 8V22H5Z M14 2V8H20M8 11H17M8 15H17M8 19H14',
  tasks: 'M3 6L5 8L9 3M12 6H21M3 13L5 15L9 10M12 13H21M4 20H8M12 20H21',
  gear: 'M10 2H14L15 5L18 4L21 7L20 10L23 11V14L20 15L20.5 18L18 20L15 19L14 22H10L9 19L6 20L3 17L4 14L1 13V10L4 9L3 6L6 4L9 5Z M12 8A4 4 0 1 0 12 16A4 4 0 1 0 12 8',
  examine: 'M10 3A7 7 0 1 0 10 17A7 7 0 1 0 10 3 M15 15L22 22',
  rotate: 'M2 12A10 10 0 0 1 21 8 M21 3V8H16 M22 12A10 10 0 0 1 3 16 M3 21V16H8',
  flip: 'M3 5L10 3V21L3 19Z M21 5L14 3V21L21 19Z M1 11L4 8M1 11L4 14M23 11L20 8M23 11L20 14',
  back: 'M3 10H15C23 10 23 19 15 19H11M9 4L3 10L9 16',
  left: 'M15 5L8 12L15 19',
  right: 'M9 5L16 12L9 19',
  check: 'M3 12L9 18L21 5',
  combine: 'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15M12 7V17M7 12H17',
  play: 'M6 4V20L20 12Z',
  pause: 'M8 4V20M16 4V20',
  replay: 'M2 5V11H8 M3 11A9 9 0 1 1 5 18 M10 8V16L16 12Z',
  step: 'M4 6V18L14 12Z M19 5V19',
  plus: 'M5 12H19M12 5V19',
  minus: 'M5 12H19',
  light: 'M7 4H17V8L14 12V22H10V12L7 8Z M7 8H17M12 15V16M5 1L3 3M19 1L21 3',
  hand: 'M7 13V5C7 3 9.8 3 9.8 5V11 V3C9.8 1 13 1 13 3V11 V4C13 2 16 2 16 4V12 V6C16 4 19 4 19 6V15Q19 21 14 22H12Q8 22 6 18L2.5 12C2 10 4 9 5 11L7 13Z',
  sprint: 'M15 3A2 2 0 1 0 19 3A2 2 0 1 0 15 3M4 11L8 7H14L10 14L15 17V22 M14 7L17 12H22 M10 14L7 19H1',
  duck: 'M14 4A2 2 0 1 0 18 4A2 2 0 1 0 14 4M8 13L11 7H15L16 11L21 12M8 13L16 15L13 21H17 M8 13L6 18L2 20',
  hold: 'M12 2V10M12 10L8 15M12 10L16 15 M9 7C3 7 1 19 3 21C5 22 10 20 10 17V12M15 7C21 7 23 19 21 21C19 22 14 20 14 17V12',
  close: 'M5 5L19 19M19 5L5 19',
  arrow: 'M3 12H21M15 6L21 12L15 18',
  power: 'M12 2V12M7 5A9 9 0 1 0 17 5',
  grip: 'M5 8L1 12L5 16 M1 12H23 M19 8L23 12L19 16',
  save: 'M3 3H17L21 7V21H3Z M7 3V10H16V3M7 21V14H17V21',
}
const cache = new Map<string, Path2D>()
/** Draw one of the system's neutral outline symbols on a 24-unit grid. */
export function drawUIGlyph(
  c: CanvasRenderingContext2D,
  name: string,
  cx: number,
  cy: number,
  size: number,
  color: string,
  stroke = 1.4,
) {
  const data = Object.hasOwn(paths, name) ? paths[name] : ''
  if (!data || !(size > 0) || typeof Path2D === 'undefined') return false
  let p = cache.get(name)
  if (!p) {
    p = new Path2D(data)
    cache.set(name, p)
  }
  c.save()
  c.translate(cx - size * 0.5, cy - size * 0.5)
  c.scale(size / 24, size / 24)
  c.strokeStyle = color
  c.lineWidth = Math.max(stroke, 22 / size)
  c.lineJoin = 'round'
  c.lineCap = 'round'
  c.stroke(p)
  c.restore()
  return true
}
