import { CanvasSurface, SystemUI, createUITheme, type UIAction, type UIScreen } from 'web-fps-engine/ui'
import { artwork, points } from './art.js'

// One game state, independent of the UI. Different routes take different amounts of time.
const sites = [
  { name: '白塔岬', note: '沿东堤进港，查验塔下的第一道冰线。', found: '水位涨了两格。塔顶的风向标转向北方。' },
  { name: '沉杉岛', note: '向北绕过杉林，提起白色浮标下的探头。', found: '浮标下仍有暖流。早班渡船能从这里绕行。' },
  { name: '西渡口', note: '从栈桥背风处靠岸，在系缆桩旁量水深。', found: '水深三米。废弃的系缆桩上多了一根新绳。' },
]
const minutes = [[0, 21, 35], [21, 0, 16], [35, 16, 0], [13, 24, 20]]
const leg = (from: number | undefined, to: number) => minutes[from ?? 3][to]
const duration = (route: number[]) => route.reduce((n, site, i) => n + leg(route[i-1], site), 0)
const summary = (route: number[]) => `已测 ${route.length}/3 · ${duration(route)} 分钟`
const presets = [{ id: 'mist', label: '晨雾' }, { id: 'plot', label: '海图' }]
const profile = { theme: 'mist', scale: 100, contrast: false, still: matchMedia('(prefers-reduced-motion: reduce)').matches }
const slot = 'northbound.v1'
let route: number[] = [], saved: number[] | null = null, active = 0
let notice = ''
try {
  const file = JSON.parse(localStorage.getItem(slot) ?? '{}')
  if (Array.isArray(file.route) && file.route.every((v: number) => Number.isInteger(v) && sites[v]) &&
      new Set(file.route).size === file.route.length) saved = file.route
  if (file.theme === 'plot') profile.theme = 'plot'
  if ([90, 100, 110, 120].includes(file.scale)) profile.scale = file.scale
  if (typeof file.still === 'boolean') profile.still = file.still
  profile.contrast = file.contrast === true
} catch { notice = '仅在本次航行期间保留记录' }
function persist() {
  try { localStorage.setItem(slot, JSON.stringify({ ...profile, route: saved })) }
  catch { notice = '仅在本次航行期间保留记录' }
}

function theme() {
  const plot = profile.theme === 'plot'
  return createUITheme({
    ...(plot
      ? { background: '#062024', text: '#e3fffa', muted: '#a6ceca', accent: '#72fbbe', display: '"Microsoft YaHei", sans-serif', tracking: .02 }
      : { background: '#121820', text: '#fff5de', muted: '#f0e6da', accent: '#ffbe81', display: '"Songti SC", SimSun, serif', tracking: .13 }),
    scale: profile.scale / 100, contrast: profile.contrast, reducedMotion: profile.still,
  })
}
const canvas = document.querySelector('canvas')!
const surface = new CanvasSurface(canvas, event => { ui.handle(event) })
const ui = new SystemUI(surface, act, theme())
type Page = 'title' | 'tasks' | 'pause' | 'settings' | 'saves' | 'result' | 'confirm'
let page: Page = 'title', parent: 'title' | 'pause' = 'title'
const map = artwork(true, [], -1, false)
let background = artwork(profile.theme === 'plot', route, active)
const item = (id: string, label: string, detail?: string) => ({ id, label, detail })
const back = { ...item('back', '返回'), icon: 'back' }
const settings = { ...item('settings', '偏好设置'), icon: 'gear' }
const saves = { ...item('saves', '航行记录'), icon: 'save' }
const resume = { ...item('resume', '继续航行'), icon: 'play' }
const launch = item('new', '重新出发')

// All views, labels and hit targets come from the public screen union.
function screen(): UIScreen {
  const base = { background, page, status: notice }
  switch (page) {
    case 'title': return { ...base, kind: 'title', title: '雾线以北', eyebrow: 'NORTHBOUND    /    62° N',
      subtitle: '在 60 分钟内完成三处测绘，赶上早班渡船。',
      items: [...(saved ? [{ ...item('load', '继续记录', summary(saved)), icon: 'save' }] : []),
        { ...item('new', '开始航行'), icon: 'play' }, settings] }
    case 'tasks': {
      const done = route.includes(active)
      const cost = (i: number) => leg(route.at(-1), i)
      return { kind: 'map', title: '测绘航线', eyebrow: summary(route), status: '限时 60 分钟',
        back: { ...item('pause', '暂停'), icon: 'pause' }, selected: 'site' + active,
        items: sites.map(({ name }, i) => ({ ...item('site' + i, name), hint: route.includes(i) ? '' : cost(i) + ' 分钟', completed: route.includes(i) })),
        map: { width: 1600, height: 900, image: map,
          markers: points.map(([x,y], i) => ({ ...item('pin' + i, sites[i].name), x: x * 16, y: y * 9, index: String(i+1), active: i === active })),
          paths: route.map((i,k) => {
            const [x,y] = points[route[k-1]] ?? [46,88]
            return [x * 16, y * 9, points[i][0] * 16, points[i][1] * 9]
          }) },
        heading: sites[active].name, body: done ? sites[active].found : sites[active].note,
        actions: [{ ...item('sail', done ? '已测绘' : '驶往此处'), icon: done ? 'check' : 'arrow', active: !done, disabled: done }] }
    }
    case 'pause': return { ...base, kind: 'pause', title: '航行暂停', subtitle: summary(route),
      items: [resume, saves, settings, item('return', '返回起点')] }
    case 'settings': return { ...base, kind: 'settings', title: '偏好设置', back,
      rows: [
        { ...item('theme', '界面风格'), type: 'choice', value: profile.theme, options: presets, icon: 'display' },
        { ...item('scale', '文字比例'), type: 'range', value: profile.scale, min: 90, max: 120, step: 10, unit: '%' },
        { ...item('contrast', '高对比度'), type: 'toggle', value: profile.contrast, labels: ['关','开'], icon: 'access' },
        { ...item('still', '减少动态'), type: 'toggle', value: profile.still, labels: ['关','开'] },
      ] }
    case 'saves': return { ...base, kind: 'saves', title: '航行记录', back, subtitle: '保留一份手动记录。',
      items: [item('save', saved ? '更新记录' : '写入记录', summary(route)),
        { ...item('load', '读取记录', saved ? summary(saved) : '空白'), disabled: !saved }] }
    case 'confirm': return { ...base, kind: 'dialog', title: '结束本次航行？', subtitle: '只保留手动写入的记录。', back,
      items: [item('title', '结束航行'), resume] }
    case 'result': return { ...base, kind: 'dialog', title: duration(route) <= 60 ? '赶上了早班渡船' : '渡船已驶入晨雾',
      subtitle: route.map(i => sites[i].name).join(' → ') + '　' + summary(route), items: [launch, item('title', '返回起点')] }
  }
}
function open(next: Page) {
  surface.cancel()
  surface.backId = '' // Release the pause page's custom B / Escape target.
  ui.reset()
  notice = ''
  page = next
}
function act({ id, value }: UIAction) {
  if (id === 'theme' || id === 'scale' || id === 'contrast' || id === 'still') {
    if (id === 'theme' && typeof value === 'string') profile.theme = value
    if (id === 'scale' && typeof value === 'number') profile.scale = value
    if ((id === 'contrast' || id === 'still') && typeof value === 'boolean') profile[id] = value
    ui.setTheme(theme())
    persist()
  } else if (id === 'settings' || id === 'saves') {
    parent = page === 'title' ? 'title' : 'pause'
    open(id)
  } else if (id === 'back') open(page === 'confirm' ? 'pause' : parent)
  else if (id === 'title' || id === 'pause') open(id)
  else if (id === 'resume') open('tasks')
  else if (id === 'return') open('confirm')
  else if (id === 'save') {
    saved = [...route]
    notice = '航行记录已写入'
    persist()
  } else if (id.startsWith('site') || id.startsWith('pin')) active = Number(id.at(-1))
  else if (id === 'new' || id === 'load' || id === 'sail') {
    if (id === 'sail' && !route.includes(active)) route.push(active)
    else if (id !== 'sail') route = id === 'load' && saved ? [...saved] : []
    active = sites.findIndex((_, i) => !route.includes(i))
    open(active < 0 ? 'result' : 'tasks')
  }
  if (['new', 'sail', 'load', 'theme'].includes(id) || id.startsWith('site') || id.startsWith('pin'))
    background = artwork(profile.theme === 'plot', route, active)
}

function resize() {
  surface.cancel()
  if ((surface.width < surface.height) !== (innerWidth < innerHeight)) background = artwork(profile.theme === 'plot', route, active)
  surface.resize(innerWidth, innerHeight, devicePixelRatio)
}
window.addEventListener('resize', resize)
window.addEventListener('blur', () => surface.cancel())
for (const phase of ['down','move','up','cancel'] as const) {
  canvas.addEventListener('pointer' + phase, event => {
    const e = event as PointerEvent
    if (surface.pointer(phase, e)) {
      if (phase === 'down') canvas.setPointerCapture(e.pointerId)
      e.preventDefault()
    }
  })
}
canvas.addEventListener('wheel', e => { if (surface.wheel(e)) e.preventDefault() }, { passive: false })
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return
  if (e.code === 'KeyT' && !e.repeat) act({ id: 'theme', value: profile.theme === 'plot' ? 'mist' : 'plot' })
  else if (!ui.key(e) && !surface.key(e)) return
  e.preventDefault()
})
let last = 0
function frame(now: number) {
  const state = screen()
  surface.begin()
  ui.draw(state, now * .001)
  // Pause already has a Resume item, so reuse it as the back action.
  if (page === 'pause') surface.backId = 'resume'
  surface.end()
  surface.gamepad(navigator.getGamepads?.()[0], Math.min(.1,(now - last) * .001))
  last = now
  requestAnimationFrame(frame)
}
resize()
requestAnimationFrame(frame)
