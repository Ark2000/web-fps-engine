import { JOURNAL, STATIONS, goalText, instructions, nextStation, station } from '../guide.js'
import { floorPlan } from '../map.js'
import { act, back, plate, two } from './theme.js'

export function steps(g, s) {
  let text = instructions(s, g.touch)
  if (!g.touch && s.id === 'walk') text = text.replace('C 蹲伏', g.holdCrouch ? '按住 C 蹲伏' : 'C 切换蹲伏')
  return text
}

/** @returns {import('web-fps-engine/ui').UIJournal} */
export function manual(ui) {
  const { g, showPlan, guideID } = ui,
    s = station(guideID)
  const { width, height } = ui.surface.safeArea
  const short = height < 520,
    narrow = width < 660 || width < height * 0.98
  const crowded = short && width < 510
  const footer = []
  if (g.demo) footer.push(act('story', g.backup ? '回到主线' : '结束演示', 'back'))
  if (g.s.notes.includes('memo')) footer.push(act('memo', '值班笔记', 'journal'))
  if (g.demoVerified && g.demo)
    footer.push(act('next', '下一项 ' + nextStation(g.demo).num, 'step', g.touch ? undefined : 'N'))
  const tabs = [
    { ...act('directory', '目录', 'journal'), active: !showPlan },
    { ...act('plan', '地图', 'map'), active: showPlan },
    act('settings', '设置', 'gear'),
  ]
  const actions = [
    act(
      'go:' + s.id,
      (g.demo === s.id ? '重试' : '进入') + ' ' + s.num,
      'play',
      g.touch ? undefined : 'Enter',
    ),
  ]
  if (s.id === 'walk') actions.push(act('comparison', '镜头对照', 'camera', g.touch ? undefined : 'T'))
  if (s.answer) actions.push(act('answer', ui.showAnswer ? '收起解法' : '查看解法', 'examine'))
  const goal = goalText(s, g.touch)
  const answer = ui.showAnswer && s.answer
  const body = answer || steps(g, s)
  // On small horizontal screens give the map the full pane. Its numbered
  // markers have the same IDs and actions as the mutually exclusive list.
  return {
    kind: showPlan ? 'map' : 'journal',
    page: 'manual',
    title: '手册',
    eyebrow: 'FIELD MANUAL',
    status: two(g.checked.size) + ' / ' + STATIONS.length,
    tabs,
    footer,
    back: back(g.touch),
    selected: 'act:guide:' + s.id,
    items: showPlan
      ? []
      : STATIONS.map((t) => ({
          ...act('guide:' + t.id, t.title),
          index: t.num,
          completed: g.checked.has(t.id),
        })),
    map: showPlan ? floorPlan(g, s.id, ui.surface.safeArea) : undefined,
    image: !showPlan && !short && (!narrow || height >= 725) ? plate(s.id) : undefined,
    heading: crowded && !showPlan ? '' : showPlan ? s.num + '　' + s.title : s.title,
    body: showPlan ? undefined : body,
    caption: showPlan ? answer || s.where + '　/　' + goal : crowded ? undefined : s.where + '　/　' + goal,
    actions,
  }
}
export function memo(ui) {
  const { width, height } = ui.surface.safeArea
  const split = height < 435 || (width < 400 && height < 615)
  const second = split && ui.memoPage
  return {
    kind: 'journal',
    page: 'memo',
    title: '夜班记录',
    eyebrow: 'NIGHT SHIFT   /   B – 07',
    status: '林   02:17',
    heading: JOURNAL[0],
    body: (split ? (second ? JOURNAL.slice(3) : JOURNAL.slice(1, 3)) : JOURNAL.slice(1)).join(
      height < 650 ? '\n' : '\n\n',
    ),
    actions: split ? [act('turn-page', second ? '上一页' : '下一页', second ? 'left' : 'right')] : [],
    back: back(ui.g.touch, '合上笔记'),
  }
}
