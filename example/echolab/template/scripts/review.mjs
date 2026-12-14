import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { STATIONS } from '../src/guide.js'
import { digest, singleThree } from './distribution.mjs'
import { launch, address } from './chrome.mjs'

export const reviewFile = 'build/FieldGuide.html'
// Each entry is a design reference, followed by captures from the same run.
const references = {
  walk: [
    '01-lab',
    'release-room',
    'walk',
    'plan',
    'camera-touch',
    'camera-portrait',
    'camera-touch-portrait',
  ],
  inspect: ['02-console', 'cassette', 'inspection', 'touch-zoom'],
  drawer: ['09-service', 'grab-drawer'],
  case: ['08-case', 'equipment', 'release-bag', 'touch-rotated'],
  panel: ['06-lock', 'breaker', 'connected', 'card'],
  radio: ['05-east', 'tuning', 'released-key'],
  door: ['07-hand', 'wheel-grip', 'lock-action', 'door-gap', 'slide-door', 'back-pull'],
  light: [
    '07-hand',
    'light-torch',
    'light-lantern',
    'light-lighter',
    'light-scope',
    'blackout-fixtures',
    'blackout-near',
    'blackout-floor',
    'blackout-locker',
    'blackout-08',
  ],
  stress: ['03-chamber', 'apparition', 'stress'],
  sound: ['09-service', 'listening'],
  lore: ['02-console', 'flashback', 'memory-desk', 'intro'],
  photo: ['10-darkroom', 'developed'],
  loop: ['03-chamber', 'passage', 'peephole'],
  hide: ['05-east', 'locker'],
  chase: ['03-chamber', 'pursuer', 'escape', 'lost'],
  save: ['04-duty', 'duty', 'archive', 'ending'],
  film: ['09-service', 'cinema', 'booth', 'release-intro'],
  prefs: [
    '01-lab',
    'release-pause',
    'settings',
    'release-audio',
    'compact-room',
    'compact-manual',
    'portrait-room',
    'checked',
  ],
}
export function stationShots(id, keys, captures) {
  const shots = keys.filter((k) => captures.includes(k))
  if (id === 'light')
    for (const k of captures) if (k.startsWith('exposure-') && !shots.includes(k)) shots.push(k)
  return shots
}
export async function writeReview(report) {
  const verified = new Map(report.screenshots.map((s) => [s.file, s.sha256]))
  const pairs = ['walking', 'turn', 'hurry'].map((motion, i) => ({
    name: ['步行', '转头', '冲刺'][i],
    when: [1.49, 3.62, 8.01][i],
    a: 'camera-classic-' + motion,
    b: 'camera-body-' + motion,
  }))
  const plates = {},
    items = [],
    used = new Set()
  for (const [path, hash] of verified) {
    assert.match(path, /^reports\/screenshots\/[\w-]+\.webp$/)
    const bytes = await readFile(path)
    assert.equal(digest(bytes), hash, path)
    plates[path.split('/').pop().slice(0, -5)] = 'data:image/webp;base64,' + bytes.toString('base64')
  }
  const captures = Object.keys(plates)
  for (const { id, num, title, text, where, goal } of STATIONS) {
    const [ref, ...keys] = references[id]
    const shots = stationShots(id, keys, captures)
    const station = {
      panel: 'panel',
      locker: 'hide',
      peek: 'loop',
      bag: 'case',
      inspect: 'inspect',
      lens: 'walk',
      film: 'film',
      manual: 'save',
    }
    for (const [name, row] of Object.entries(report.checks.cameraTransitions?.cases ?? {})) {
      if (station[name.split('-')[0]] !== id) continue
      for (const key of row.pictures) {
        assert.ok(plates[key], key)
        shots.push(key)
      }
    }
    assert.ok(shots.length, id)
    shots.forEach((k) => used.add(k))
    items.push({ id, num, title, text, where, goal, ref, shots })
  }
  for (const p of pairs)
    for (const k of [p.a, p.b]) {
      assert.ok(plates[k], k)
      used.add(k)
    }
  const designs = (await files('concepts')).filter((n) => /^concepts\/(?:system\/)?\d\d-[\w-]+\.png$/.test(n))
  for (const path of designs) {
    const ref = path.slice(9, -4)
    const scaled = await sharp(path)
      .resize({ width: 1440, withoutEnlargement: true })
      .webp({ quality: 88 })
      .toBuffer()
    assert.ok(!verified.has('reports/screenshots/' + ref + '.webp'), 'Capture conflicts with concept: ' + ref)
    plates[ref] = 'data:image/webp;base64,' + scaled.toString('base64')
  }
  const screens = [
    ['标题', 'title', 'prefs'],
    ['设置', 'audio', 'prefs'],
    ['装备箱', 'bag', 'case'],
    ['手册', 'manual', 'panel'],
    ['暂停', 'pause', 'prefs'],
    ['检查', 'inspect', 'inspect'],
    ['存档', 'save', 'save'],
    ['现场', 'room', 'walk'],
  ]
  for (const [i, [title, key, id]] of screens.entries()) {
    const ref = designs.find((n) => n.startsWith('concepts/system/0' + (i + 1) + '-'))?.slice(9, -4)
    const shots = captures.filter((k) => ['release-', 'compact-', 'portrait-'].some((p) => k === p + key))
    if (!shots.length && key === 'save') shots.push('archive')
    assert.ok(ref && shots.length && shots.every((k) => plates[k]), title)
    shots.forEach((k) => used.add(k))
    items.push({
      id,
      num: 'S' + (i + 1),
      title,
      where: '系统界面',
      text: '切换画面查看本轮采集结果。设计稿记录布局与美术方向。',
      goal: '进入关联实验',
      ref,
      shots,
    })
  }
  for (const key of captures.filter((k) => !used.has(k))) {
    const target =
      items.find((s) => s.num === 'S' + { breaker: 4, intro: 8 }[key.split('-').pop()]) ?? items[0]
    target.shots.push(key)
  }
  for (const item of items) assert.ok(plates[item.ref], item.ref)
  const data = JSON.stringify({
    items,
    plates,
    pairs,
    sha: report.html.sha256,
    engine: report.engine,
  }).replaceAll('<', '\\u003c')
  const { outputFiles } = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents:
        "import {CanvasSurface,wrapText} from 'web-fps-engine/ui';(" +
        gallery.toString() +
        ')(CanvasSurface,wrapText,' +
        data +
        ')',
    },
    bundle: true,
    write: false,
    minify: true,
    target: 'es2022',
    plugins: [singleThree],
  })
  const license = await readFile('vendor/web-fps-engine/LICENSE', 'utf8')
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>回声实验室 · 现场图册</title><!-- ${license} --><body style="margin:0;background:#101817">
  <canvas tabindex="0" aria-label="现场图册，左右切换实验，上下换图，R 对照设计，C 镜头比较" style="display:block;width:100vw;height:100vh;touch-action:none"></canvas>
  <script>${outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script')}</script></body></html>`
  await writeFile(reviewFile, html)
  return {
    file: reviewFile,
    sha256: digest(html),
    stations: STATIONS.length,
    systems: screens.length,
    frames: Object.keys(plates).length,
    exposureShots: items
      .find((item) => item.id === 'light')
      .shots.filter((k) => k.startsWith('exposure-'))
      .sort(),
    captures: captures.length,
    designs: designs.length,
  }
}
import { build } from 'esbuild'
import { files } from './distribution.mjs'
import { observeHUD, canvasOnly } from './canvas-input.mjs'

function gallery(CanvasSurface, wrapText, { items, plates, pairs, sha, engine }) {
  const canvas = document.querySelector('canvas'),
    ui = new CanvasSurface(canvas, event),
    c = ui.ctx
  const gold = '#f2c27d',
    white = '#f0ebd8',
    green = '#89c8b7',
    dark = '#0c1616'
  let index = 0,
    shot = 0,
    mode = 'live',
    motion = 0,
    cut = 0.5,
    dirty = true
  const cache = new Map()
  function load(key) {
    if (!cache.has(key)) {
      if (cache.size >= 6) cache.delete(cache.keys().next().value)
      const img = new Image()
      img.onload = () => (dirty = true)
      img.src = plates[key]
      cache.set(key, img)
    }
    return cache.get(key)
  }
  function action(id) {
    const s = items[index]
    switch (id) {
      case 'go':
        location.href = 'EchoLab.html#demo=' + s.id
        return
      case 'prev':
      case 'next':
      case 'system':
        index =
          id === 'system'
            ? index >= items.length - 8
              ? 0
              : items.length - 8
            : (index + items.length + (id === 'next' ? 1 : -1)) % items.length
        shot = motion = 0
        mode = 'live'
        break
      case 'design':
        mode = mode === 'design' ? 'live' : 'design'
        break
      case 'pair':
        mode = mode === 'pair' ? 'live' : 'pair'
        break
      case 'back':
      case 'forward': {
        const d = id === 'back' ? -1 : 1
        if (mode === 'pair') motion = (motion + d + pairs.length) % pairs.length
        else {
          mode = 'live'
          shot = (shot + d + s.shots.length) % s.shots.length
        }
        break
      }
    }
    dirty = true
  }
  function event(e) {
    if (
      e.id === 'wipe' &&
      mode === 'pair' &&
      (e.type === 'down' || (e.type === 'move' && ui.pressed('wipe')))
    ) {
      cut = Math.min(0.98, Math.max(0.02, (e.x - e.region.left) / e.region.width))
    } else if (e.type === 'activate') action(e.id)
    dirty = true
  }
  for (const p of ['down', 'move', 'up', 'cancel'])
    canvas.addEventListener('pointer' + p, (e) => {
      if (ui.pointer(p, e) && p === 'down') canvas.setPointerCapture(e.pointerId)
      dirty = true
    })
  window.onblur = () => ui.cancel()
  window.onresize = () => (dirty = true)
  window.onkeydown = (e) => {
    const id = {
      ArrowLeft: 'prev',
      ArrowRight: 'next',
      ArrowUp: 'back',
      ArrowDown: 'forward',
      r: 'design',
      c: 'pair',
      s: 'system',
    }[e.key]
    if (id) action(id)
    else if (!ui.key(e)) return
    dirty = true
    e.preventDefault()
  }
  function draw() {
    requestAnimationFrame(draw)
    if (!dirty) return
    dirty = false
    const w = innerWidth,
      h = innerHeight,
      small = w < 720,
      low = h < 550,
      m = small ? 12 : 24,
      W = w - 2 * m
    ui.resize(w, h, Math.min(devicePixelRatio, 2))
    ui.begin()
    function box(x, y, a, b, color) {
      c.fillStyle = color
      c.fillRect(x, y, a, b)
    }
    function text(value, x, y, size, color = white, max = W, align = 'left') {
      c.fillStyle = color
      c.textAlign = align
      c.textBaseline = 'middle'
      c.font = size + 'px "Microsoft YaHei",sans-serif'
      c.fillText(value, x, y, max)
    }
    function button(id, label, x, y, width, on = false) {
      ui.add({ id, label, left: x, top: y, width, height: 38 })
      box(x, y, width, 38, on ? gold : ui.hoverId === id ? '#41635c' : '#233735')
      if (ui.focusId === id) {
        c.strokeStyle = green
        c.strokeRect(x + 1, y + 1, width - 2, 36)
      }
      text(label, x + width / 2, y + 19, 14, on ? dark : white, width - 8, 'center')
    }
    box(0, 0, w, h, dark)
    const s = items[index],
      pair = pairs[motion],
      split = mode === 'pair',
      design = mode === 'design',
      legacy = design && s.ref === '07-hand'
    const key = split ? pair.a : design ? s.ref : s.shots[shot],
      a = load(key),
      b = split ? load(pair.b) : a
    const top = low ? 54 : 91,
      y = h - 50,
      bar = y - 46,
      bottom = bar - (low ? 30 : small ? 160 : 105),
      H = Math.max(12, bottom - top)
    if (!low) {
      text('ECHO  /  07     现场图册', m, 22, 14, green, W * 0.54)
      text('WFE ' + engine + '   ·   ' + sha.slice(0, 10), w - m, 22, 12, green, W * 0.43, 'right')
    }
    button('prev', '‹', m, top - 48, 40)
    button('next', '›', w - m - 40, top - 48, 40)
    text(
      s.num + '   ' + s.title + (small ? '' : '    /    ' + s.where),
      m + 55,
      top - 28,
      small ? 17 : 22,
      white,
      W - 110,
    )
    box(m, top, W, H, '#050909')
    const ready = !!(a.naturalWidth && b.naturalWidth)
    if (ready) {
      const scale = Math.min(W / a.width, H / a.height),
        aw = a.width * scale,
        ah = a.height * scale,
        x = (w - aw) / 2,
        t = top + (H - ah) / 2
      c.drawImage(a, x, t, aw, ah)
      if (split) {
        const z = x + aw * cut
        ui.clip({ left: z, top: t, width: aw * (1 - cut), height: ah }, () => c.drawImage(b, x, t, aw, ah))
        box(z - 1, t, 2, ah, gold)
        box(z - 10, t + ah / 2 - 16, 20, 32, gold)
        text('↔', z, t + ah / 2, 15, dark, 18, 'center')
        ui.add({ id: 'wipe', label: '拖动比较', left: x, top: t, width: aw, height: ah, focusable: false })
      }
    }
    text(
      split
        ? 'A 原版   /   B 随身记录    ' + pair.name + '   ' + pair.when + ' s    ·    拖动分隔线'
        : design
          ? legacy
            ? '早期概念图 · 持灯与手轮'
            : '设计稿    /    ' + key
          : '实拍   ' +
            (shot + 1) +
            ' / ' +
            s.shots.length +
            '     ' +
            (key === 'blackout-fixtures'
              ? '曝光 1.14 · 灯具开／关／恢复'
              : key.startsWith('blackout-')
                ? {
                    'blackout-near': '近处',
                    'blackout-floor': '地面',
                    'blackout-locker': '贴近柜门',
                    'blackout-08': '08 隔音间墙面',
                  }[key] + ' · 曝光 1.14 · 空手／手电／煤油灯／打火机'
                : ({
                    'exposure-adaptation': 'HDR 自动曝光 · 明暗适应',
                    'exposure-darkroom': 'HDR 自动曝光 · 暗房',
                    'exposure-bloom': 'Bloom · 高光泛光',
                    'wheel-grip': '拖动手轮',
                    'lock-action': '钥匙转动',
                    'grab-drawer': '抽屉行程',
                    'light-torch': '手电筒',
                    'light-lantern': '煤油灯',
                    'light-lighter': '打火机',
                    'light-scope': '夜视',
                  }[key] ?? key)),
      m,
      bottom + 16,
      14,
      gold,
    )
    if (!low) {
      c.font = '14px "Microsoft YaHei",sans-serif'
      const description = legacy
        ? '原稿保留早期持灯构图。新版实拍只显示灯具，操作时可观察手轮转动和门板滑移。'
        : s.text
      wrapText(c, description, W, small ? 4 : 2).forEach((line, i) => text(line, m, bottom + 43 + i * 21, 14))
      text(legacy ? '按 R 返回本轮实拍' : '核验    ' + s.goal, m, bar - 19, 13, green)
    }
    const u = (W - 18) / 4
    button('back', split ? '上个动作' : '上一图', m, bar, u)
    button('forward', split ? '下个动作' : '下一图', m + u + 6, bar, u)
    button(
      'design',
      design ? '看实拍' : s.ref === '07-hand' ? '概念图' : '设计稿',
      m + 2 * (u + 6),
      bar,
      u,
      design,
    )
    button('pair', split ? '退出对照' : '镜头 A/B', m + 3 * (u + 6), bar, u, split)
    button('system', index >= items.length - 8 ? '返回实验' : '系统界面', m, y, (W - 6) * 0.4)
    button('go', '去场内体验  →', m + (W - 6) * 0.4 + 6, y, (W - 6) * 0.6, true)
    ui.end()
    canvas.dataset.view = [s.id, mode, key, ready, Math.round(cut * 100)].join(':')
  }
  draw()
}
export async function reviewTest(report) {
  const details = await writeReview(report),
    browser = await launch(),
    errors = []
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, hasTouch: true })
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    await page.goto(address(reviewFile))
    const wait = (prefix, cut) =>
      page.waitForFunction(
        ([p, n]) => {
          const view = document.querySelector('canvas')?.dataset.view
          return (
            view?.startsWith(p) && view.includes(':true:') && (n === undefined || +view.split(':').pop() < n)
          )
        },
        [prefix, cut],
        { timeout: 10000 },
      )
    await wait('walk:live:')
    assert.deepEqual(await page.evaluate(() => Array.from(document.body.children, (e) => e.tagName)), [
      'CANVAS',
      'SCRIPT',
    ])
    for (const s of STATIONS) {
      await wait(s.id + ':live:')
      await page.keyboard.press('r')
      await wait(s.id + ':design:')
      await page.keyboard.press('ArrowRight')
    }
    for (let i = 1; i <= 8; i++) {
      await page.keyboard.press('r')
      await wait(
        ['prefs', 'prefs', 'case', 'panel', 'prefs', 'inspect', 'save', 'walk'][i - 1] +
          ':design:system/0' +
          i,
      )
      await page.keyboard.press('ArrowRight')
    }
    await wait('walk:live:')
    await page.mouse.click(1200, 690)
    for (const name of ['walking', 'turn', 'hurry']) {
      await wait('walk:pair:camera-classic-' + name)
      if (name !== 'hurry') await page.keyboard.press('ArrowDown')
    }
    await page.mouse.move(683, 310)
    await page.mouse.down()
    await page.mouse.move(530, 310, { steps: 5 })
    await page.mouse.up()
    await wait('walk:pair:', 48)
    await page.screenshot({ path: 'reports/field-compare.png' })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForFunction(() => document.querySelector('canvas').width === 390)
    await page.touchscreen.tap(60, 811)
    await wait('prefs:live:')
    await page.screenshot({ path: 'reports/field-guide.png' })
    await page.touchscreen.tap(60, 811)
    await wait('walk:live:')
    await page.setViewportSize({ width: 1366, height: 768 })
    for (const s of STATIONS.slice(1)) {
      await page.keyboard.press('ArrowRight')
      await wait(s.id + ':live:')
      if (s.id === 'panel') break
    }
    await page.addInitScript(observeHUD)
    await page.mouse.click(1010, 738)
    await page.waitForURL('**/EchoLab.html#demo=panel')
    await page.waitForFunction(
      () =>
        document.body.dataset.ready === 'true' &&
        document.body.dataset.state === 'guide' &&
        hudLines.join('').includes('接通电路'),
      null,
      { timeout: 90000 },
    )
    await canvasOnly(page)
    assert.equal(await page.evaluate(() => 'qa' in window), false)
    assert.deepEqual(errors, [])
    const previews = {}
    for (const f of ['reports/field-guide.png', 'reports/field-compare.png'])
      previews[f] = digest(await readFile(f))
    return { ...details, previews, deepLink: true, pairedFrames: 3, canvas: true }
  } finally {
    await browser.close()
  }
}
