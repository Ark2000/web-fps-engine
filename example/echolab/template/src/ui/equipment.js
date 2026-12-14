import { COLS, ROWS, ITEMS, size } from '../state.js'
import { act, back, percent, two } from './theme.js'

/** @returns {import('web-fps-engine/ui').UIInventory} */
export function equipment(ui) {
  const { g, stage } = ui
  if (!g.bag.has(ui.selected)) ui.selected = 'torch'
  const key = ui.selected,
    category = ITEMS[key][4],
    kit = g.s.kit
  const use = { tool: kit.mode === key ? '收起' : '装备', misc: '拼合保险管', consumable: '使用' }[category]
  const items = Object.entries(g.bag.slots).map(([id, p]) => {
    const [w, h] = size(id, p.rot),
      [label, detail] = ITEMS[id]
    return {
      id: 'item:' + id,
      label,
      detail: g.touch ? detail.replace(/按 [1-4] /, '') : detail,
      x: p.x,
      y: p.y,
      w,
      h,
      rotated: p.rot,
    }
  })
  const space = items.reduce((n, o) => n + o.w * o.h, 0)
  const c = stage.contact
  let target
  if (c?.kind === 'item' && c.dest) {
    const [w, h] = size(c.key, c.rot)
    target = { ...c.dest, w, h, valid: g.bag.fits(c.key, c.dest.x, c.dest.y, c.rot) }
  }
  const wide = ui.surface.width > 1150
  const hint = (key) => (g.touch || !wide ? undefined : key)
  return {
    kind: 'inventory',
    title: '装备',
    eyebrow: 'INVENTORY',
    status: '占用  ' + space + ' / ' + COLS * ROWS,
    columns: COLS,
    rows: ROWS,
    items,
    selected: 'item:' + key,
    transparent: true,
    externalDrag: true,
    target,
    stats: [
      { label: '手电', value: percent(kit.battery) },
      { label: '夜视', value: percent(kit.scope) },
      { label: '煤油', value: percent(kit.fuel) },
      { label: '火柴', value: String(kit.matches) },
    ],
    actions: [
      ...(use ? [act('use-item', use, category === 'misc' ? 'combine' : undefined)] : []),
      act('examine', '检查', 'examine', hint('E')),
      act('rotate', '旋转', 'rotate', hint('R')),
    ],
    footer: [act('pack', '整理', 'bag'), act('guide', '手册', 'journal', hint('G'))],
    back: back(g.touch),
  }
}

/** @returns {import('web-fps-engine/ui').UIInspect} */
export function inspect(ui) {
  const { g, stage, inspectID: id } = ui,
    [title, detail] = ITEMS[id]
  const prior = g.overlays.entries.at(-2)?.id
  const tight = ui.surface.width < 660
  const b = stage.viewingBack
  const subtitle =
    id === 'tape'
      ? b
        ? '记下刻号，去北墙配电箱。'
        : 'B 面有一组手刻数字。'
      : id === 'photo'
        ? b
          ? '循着暖光返回值班室。'
          : '翻面查看背后的记录。'
        : detail.split('。')[0] + '。'
  const hint = (key) => (g.touch || tight ? undefined : key)
  return {
    kind: 'inspect',
    title,
    transparent: true,
    subtitle,
    eyebrow: (b ? 'B' : 'A') + '   /   ' + two(Object.keys(ITEMS).indexOf(id) + 1),
    status: percent(stage.zoom),
    gesture: { id: 'specimen', label: '拖动旋转，滚轮或双指缩放' },
    footer: [
      act('flip', '翻面', tight ? undefined : 'flip', hint('B')),
      act('minus', '−'),
      act('plus', '＋'),
      act('center', '复位', tight ? undefined : 'display', hint('0')),
    ],
    back: back(g.touch, prior === 'bag' || ['panel', 'radio', 'photo'].includes(prior) ? '返回' : '收起'),
  }
}
