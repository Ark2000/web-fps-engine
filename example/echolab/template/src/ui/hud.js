import { drawText, drawUIGlyph } from 'web-fps-engine/ui'
import { PRESET } from '../camera.js'
import { keyName } from '../controls.js'
import { goalText, station } from '../guide.js'
import { NOTES } from '../profile.js'
import { LIGHTS } from '../state.js'
import { act, back, duration, percent, theme, two } from './theme.js'
import { steps } from './manual.js'
import { fixtures } from '../view.js'
export { fixtures }

function hardware(ui) {
  const { g } = ui,
    p = g.s.progress,
    touch = g.touch
  const footer = []
  const info = { kind: 'hud', page: g.top, title: '', footer, back: back(touch) }
  const hint = (k) => (touch ? undefined : k)
  if (g.top === 'panel') {
    info.title = '配电箱　/　' + (p.power ? '校验通过' : p.fuse ? g.code.join('  ') : '保险座空缺')
    info.subtitle = touch ? '上下拖动数字轮，再扳动右侧红柄' : '拖动或滚动数字轮，也可直接输入数字'
    if (!p.fuse) footer.push(act('insert', '装入保险管', 'combine', hint('E')))
    footer.push(act('test', p.power ? '已通电' : '合闸', 'power', hint('Enter')))
  } else if (g.top === 'radio') {
    const seq = g.board.sequence
    const bar = g.playback
      ? '播放中'
      : p.radio
        ? '校准完成'
        : seq.concat(Array(Math.max(0, NOTES.length - seq.length)).fill('·')).join('  ')
    info.title = g.s.frequency.toFixed(1) + ' MHz　' + (g.board.tuned ? '◆　' : '') + bar
    info.subtitle = touch ? '拖动旋钮，按下播放键，跟着音序弹奏' : '拖动刻度或旋钮 · 方向键微调 · 1 – 4 弹奏'
    info.status = g.sub
    footer.push(act('down', '−'), act('up', '＋'), act('listen', '播放', 'play', hint('Space')))
  } else if (g.top === 'photo') {
    info.title = '暗房　/　' + (p.photo ? '已显影' : '显影 ' + percent(g.develop))
    info.subtitle = p.photo
      ? '照片已收进装备箱。'
      : touch
        ? '按住托盘旁的白色压杆，松开会回退'
        : '按住白色压杆或空格，直到影像稳定'
    if (p.photo) footer.push(act('view-photo', '翻看照片', 'examine'))
  } else {
    info.title = '检视孔'
    info.subtitle = '记住门牌末尾的数字。'
    info.back = back(touch, '离开窥孔')
  }
  if (['panel', 'radio'].includes(g.top) && g.bag.has('tape'))
    footer.push(act('review-tape', '磁带', 'flip', hint('B')))
  if (ui.surface.width >= 425 || footer.length < 3) footer.push(act('guide', '手册', 'journal', hint('G')))
  return info
}

function touchControls(ui, film) {
  const { g } = ui
  if (!g.touch) return []
  const { left, top, width: w, height: h } = ui.surface.safeArea
  const pad = Math.max(9, Math.min(w, h) * 0.032)
  const d = Math.max(42, Math.min(61, Math.min(w, h) * 0.119))
  const x = left + pad + d / 2,
    y = top + pad + d / 2,
    right = left + w - pad - d / 2,
    bottom = top + h - pad - d / 2
  const controls = []
  function place(id, label, icon, cx, cy, size = d, width = size) {
    controls.push({ id, label, icon, left: cx - width / 2, top: cy - size / 2, width, height: size })
  }
  if (film) {
    place('touch:skip', '跳过', null, right - 6, y, d, Math.max(d, 56))
    return controls
  }
  const step = d * 1.14
  place('act:pause', '暂停', 'pause', right, y)
  place('act:guide', '手册', 'journal', right - step, y)
  if (g.demo === 'walk') {
    place('touch:camera', '换镜', 'camera', right - step, y + step)
    place('touch:replay', g.compare ? '结束' : '对照', g.compare ? 'close' : 'replay', right, y + step)
  }
  if (g.compare) return controls
  if (!g.hidden) {
    const side = Math.max(y + step * 2, top + h * 0.365)
    place('act:cycle', '灯', 'light', x, side)
    place('act:bag', '装备箱', 'bag', right, side)
    place('touch:sprint', '跑', 'sprint', x, bottom)
    place('touch:duck', '蹲', 'duck', x + step, bottom)
    if (g.demo === 'walk') place('touch:impact', '震动', null, right, bottom - step * 1.35)
  }
  place('touch:hold', '屏息', null, right - step * 1.29, bottom)
  place('touch:use', '操作', null, right - d * 0.2, bottom - d * 0.24, d * 1.36)
  return controls
}

function prompt(g, grip) {
  const hint = (
    label,
    key = keyName(g.settings.bindings.use || 'KeyE'),
    icon = g.touch ? 'controls' : undefined,
  ) => ({
    id: '',
    label,
    icon,
    hint: g.touch ? undefined : key,
    padHint: icon === 'journal' ? 'View' : key ? 'A' : undefined,
  })
  if (g.hidden) return
  if (!g.settings.hints || g.compare) return
  if (grip) {
    const drawer = grip.id === 'drawer',
      locked = !drawer && !g.s.progress.unlocked
    if (grip.held)
      return hint(
        grip.blocked ? '遇到阻挡' : (drawer ? '抽屉' : '隔音门') + '　' + percent(grip.value),
        '',
        drawer ? 'controls' : 'grip',
      )
    if (locked) return hint(g.bag.has('key') ? '转动钥匙' : '检查门锁')
    const noun = drawer ? '抽屉' : '隔音门'
    return hint((grip.value > 0.6 ? '关上' : '拉开') + noun + (g.touch ? '　·　拖动把手' : '　·　左键拖动'))
  }
  const card = station(g.card)
  if (card) return hint(card.num + '　' + card.title, keyName(g.settings.bindings.guide || 'KeyG'), 'journal')
  const o = g.interact.hovered
  if (o) return hint(o.id === 'cap' ? '取出铜帽' : (o.holdTime ? '按住' : '') + o.prompt.replace(/^按住/, ''))
}

export function vitals(g) {
  const { kit, vitals: v } = g.s,
    data = []
  const mode = kit.mode
  if (mode !== 'none') {
    const value = {
      torch: percent(kit.battery),
      scope: percent(kit.scope),
      lantern: percent(kit.fuel) + ' / ' + kit.matches + ' 根',
    }
    data.push(LIGHTS[mode] + ' ' + (value[mode] || ''))
  }
  if (v.stamina < 0.95 || g.demo === 'walk') data.push('体力 ' + percent(v.stamina))
  if (g.hold || g.hidden || g.gasp) data.push('气息 ' + percent(v.breath))
  if (v.stress > 0.525 || g.demo === 'stress') data.push(g.bpm + ' BPM　理智 ' + percent(v.sanity))
  return data.join('　·　')
}

/** @returns {import('web-fps-engine/ui').UIHUD} */
export function hud(ui) {
  const { g } = ui
  if (g.top) return hardware(ui)
  const film = g.sequence.isPlaying,
    s = station(g.demo),
    route = g.compare
  const q = {
    kind: 'hud',
    title: '',
    caption: g.sub,
    captionScale: g.settings.subtitlesSize,
    controls: touchControls(ui, film),
    page: film ? 'sequence' : 'play',
  }
  if (film) {
    if (!g.touch) q.status = '空格　跳过记录'
    return q
  }
  if (g.hidden) {
    const pad = ui.input === 'gamepad'
    const use = pad ? 'A' : keyName(g.settings.bindings.use || 'KeyE')
    const hold = pad ? 'LB' : keyName(g.settings.bindings.hold || 'KeyQ')
    const duration = g.demo === 'hide' && !g.demoVerified ? ' 2 秒' : ''
    q.title = (g.touch ? '点操作离开 · 按住屏息' : use + ' 离开 · 按住 ' + hold + ' 屏息') + duration
  } else if (route) {
    q.title = PRESET[route.mode] + '　·　' + (1 + route.round) + ' / 2'
    q.subtitle = route.label + '\n' + (g.touch ? '换镜　·　结束' : 'V 换镜头　　T 结束　　P 暂停')
  } else if (s) {
    q.title =
      s.num +
      '　' +
      s.title +
      (s.id === 'walk' ? '　' + PRESET[g.cameraMode] : '') +
      (g.demoVerified ? '　✓' : '')
    q.subtitle = g.demoVerified
      ? g.touch
        ? '已完成　·　手册切换项目'
        : '已完成　·　N 下一项　　G 手册'
      : ui.hintFor > 0
        ? steps(g, s)
        : goalText(s, g.touch)
  } else if (g.settings.hints && !g.hidden) {
    q.title = g.goal
    if (g.s.elapsed < 24)
      q.subtitle = g.touch
        ? '左侧移动　右侧环顾　点右下角「操作」互动'
        : 'WASD 移动　 E 操作　 Tab 装备箱　 G 手册　 Esc 暂停' + (!g.input.locked ? '　拖动环顾' : '')
  }
  if (ui.noticeText && ui.surface.height < 490) q.subtitle = ''
  q.crosshair = !g.hidden && !g.view.actionLocked
  q.progress = g.o?.native?.gpuOverlay ? undefined : g.interact.progress || undefined
  ui.grip = g.view.actionLocked ? null : g.gripHint
  q.prompt = g.view.actionLocked ? undefined : prompt(g, ui.grip)
  return q
}

function shade(c, w, h, edge, color) {
  const top = edge === 'top'
  const gradient = c.createLinearGradient(0, top ? 0 : h, 0, top ? h * 0.26 : h * 0.77)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, 'transparent')
  c.fillStyle = gradient
  c.fillRect(0, top ? 0 : h * 0.77, w, h * 0.26)
}

function circle(c, x, y, r, fill, line) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  if (fill) {
    c.fillStyle = fill
    c.fill()
  }
  if (line) {
    c.strokeStyle = line
    c.lineWidth = 1
    c.stroke()
  }
}

// Game camera masks and physical feedback are painted beneath SystemUI.
export function cameraLayer(ui, q) {
  const { surface: s, g } = ui,
    { ctx: c, width: w, height: h } = s
  c.save()
  if (g.top) {
    if (!g.o?.native?.gpuOverlay) {
      shade(c, w, h, 'top', '#03070bc7')
      shade(c, w, h, 'bottom', '#03070bd6')
    }
    ui.stage.placeHits()
    for (const r of s.regions) {
      const held = s.pressed(r.id)
      if (!held && s.hoverId !== r.id) continue
      const { left, top, width, height } = r
      const d = Math.min(12, width * 0.2, height * 0.2)
      c.strokeStyle = held ? theme.accent : '#fff5d891'
      c.lineWidth = 1.4
      for (const a of [0, 1])
        for (const b of [0, 1]) {
          const x = left + width * a,
            y = top + height * b
          c.beginPath()
          c.moveTo(x + d * (1 - 2 * a), y)
          c.lineTo(x, y)
          c.lineTo(x, y + d * (1 - 2 * b))
          c.stroke()
        }
    }
  } else if (g.sequence.isPlaying) {
    if (!g.o?.native?.gpuOverlay) {
      const border = h * 0.08 * g.sequence.weight
      c.fillStyle = '#020507'
      c.fillRect(0, 0, w, border)
      c.fillRect(0, h - border, w, border)
    }
  } else {
    if (!g.o?.native?.gpuOverlay && g.o.fx.night.value > 0.001) {
      c.globalAlpha = g.o.fx.night.value
      c.translate(w / 2, h / 2)
      c.scale(w * 0.52, h * 0.58)
      const v = c.createRadialGradient(0, 0, 0.68, 0, 0, 1.06)
      v.addColorStop(0, 'transparent')
      v.addColorStop(1, '#020704f0')
      c.fillStyle = v
      c.fillRect(-1, -1, 2, 2)
    }
  }
  c.restore()
  c.save()
  for (const control of q.controls || []) {
    const { id, left, top, width, height } = control
    if (id === 'touch:skip') continue
    const held = s.pressed(id)
    circle(
      c,
      left + width / 2,
      top + height / 2,
      height * 0.455,
      held ? '#13100a8c' : '#0610154a',
      held ? theme.accent : '#ece8dc59',
    )
  }
  const stick = g.input.touch?.stick
  if (!g.o.native?.gpuStick && !g.top && ui.stick && stick?.active) {
    const { x, y } = ui.stick,
      radius = g.input.rates.radius
    circle(c, x, y, radius, '#02060433', '#f9f2e568')
    circle(c, x + stick.x * radius, y - stick.y * radius, radius * 0.42, '#eee8d427', '#eee8d480')
  }
  c.restore()
}

export function overlays(ui) {
  const { g, surface: s } = ui,
    { ctx: c } = s
  const { left, top, width: w, height: h } = s.safeArea
  const size = Math.max(12, Math.min(19, w * 0.0115, h * 0.024))
  const x = left + w / 2,
    y = top + h / 2,
    pad = Math.max(14, w * 0.033)
  c.save()
  c.shadowColor = '#000'
  c.shadowOffsetY = 1
  c.shadowBlur = 4
  if (!g.top && !g.sequence.isPlaying) {
    if (g.settings.film && !g.hidden && !g.touch && !g.o?.native?.timecode) {
      const t = g.s.elapsed + 8220
      const line = 'REC   ' + duration(t) + ':' + two((t * 25) % 25)
      const label = drawText(c, line, left + w - pad, top + pad * 0.71, {
        font: size + 'px ' + theme.mono,
        color: theme.text,
        align: 'right',
      })
      circle(c, left + w - pad - label.width - size, top + pad * 0.71 + size * 0.49, size * 0.24, '#f15e42')
    }
    if (g.settings.showPerformance && ui.performanceText) {
      c.save()
      c.font = 'bold ' + size + 'px ' + theme.mono
      c.textAlign = 'right'
      c.textBaseline = 'middle'
      const right = left + w - pad
      const baseline = top + (g.touch ? 10 : pad * 0.71 + size * (g.settings.film && !g.hidden ? 2.6 : 0.6))
      const width = Math.min(w - pad * 2, c.measureText(ui.performanceText).width)
      c.fillStyle = '#051211dd'
      c.fillRect(right - width - 6, baseline - size * 0.8, width + 12, size * 1.6)
      c.fillStyle = '#aaf7d5'
      c.fillText(ui.performanceText, right, baseline, width)
      c.restore()
    }
    const meter = vitals(g)
    if (meter && !g.o?.native?.liveMeter) {
      // Hiding frees the movement area. In portrait, put the readout
      // there so it clears the two action buttons and the captions.
      const narrowLocker = g.touch && g.hidden && w < 540
      const centered = g.touch && !narrowLocker
      const inset = narrowLocker ? size * 3 : centered ? size * 1.95 : pad * 0.95 + size
      drawText(c, meter, centered ? x : left + pad, top + h - inset, {
        font: size + 'px ' + theme.font,
        align: centered ? 'center' : 'left',
        color: theme.text,
        maxWidth: g.touch ? Math.max(60, w - (narrowLocker ? 150 : 282)) : w * 0.7,
        maxLines: narrowLocker ? 2 : 1,
      })
    }
    if (g.compare && !g.o?.native?.gpuOverlay) {
      const start = left + pad,
        end = start + w * 0.24,
        v = top + pad * 0.71 + size * 5.6
      c.fillStyle = '#eee4d150'
      c.fillRect(start, v, end - start, 2)
      c.fillStyle = theme.accent
      c.fillRect(start, v, (end - start) * g.compare.progress, 2)
    }
    const grip = ui.grip
    if (grip && g.settings.hints && (!grip.blocked || grip.held)) {
      c.save()
      c.translate(x, y)
      c.rotate(Math.atan2(grip.axisY, grip.axisX))
      const color = grip.blocked ? theme.warning : grip.held ? theme.accent : theme.text
      for (const sign of [-1, 1]) drawUIGlyph(c, sign < 0 ? 'left' : 'right', sign * 16, 0, 13, color, 1.75)
      c.restore()
    }
  }
  if (ui.noticeText) {
    const inMenu = g.top && !fixtures.has(g.top)
    const px = Math.max(13, Math.min(22, w * 0.022, h * 0.026))
    const yy = inMenu ? top + h * 0.815 : top + Math.max(74, h * 0.196)
    const opts = {
      font: px + 'px ' + theme.font,
      align: 'center',
      color: theme.text,
      maxWidth: w * 0.82,
      maxLines: 2,
      lineHeight: px * 1.42,
    }
    c.font = opts.font
    const length = Math.min(opts.maxWidth, c.measureText(ui.noticeText).width) + px * 3
    const bg = c.createLinearGradient(x - length / 2, 0, x + length / 2, 0)
    bg.addColorStop(0, 'transparent')
    bg.addColorStop(0.13, '#050a0ece')
    bg.addColorStop(0.87, '#050a0ece')
    bg.addColorStop(1, 'transparent')
    c.fillStyle = bg
    c.fillRect(
      x - length / 2,
      yy - px * 0.6,
      length,
      c.measureText(ui.noticeText).width > opts.maxWidth ? px * 3.7 : px * 2.3,
    )
    drawText(c, ui.noticeText, x, yy, opts)
  }
  c.restore()
}
