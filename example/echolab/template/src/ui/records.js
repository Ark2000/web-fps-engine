import { act, back, duration, echo, laboratory, percent, plate, two } from './theme.js'
import { goalText, station } from '../guide.js'

const timestamp = (ms) =>
  ms
    ? new Date(ms).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : ''
function chapter(p) {
  if (p.finished) return '母盘已归档'
  if (p.reel) return '撤回值班室'
  if (p.unlocked) return '进入隔音廊'
  if (p.radio) return '开启隔音门'
  if (p.power) return '校准频率'
  return '恢复供电'
}
function record(s) {
  return chapter(s.progress) + '   ·   ' + duration(s.elapsed)
}
export function title(g) {
  const resume = g.store.save.load()
  return {
    kind: 'title',
    title: '回声实验室',
    eyebrow: 'ECHO LAB  /  07',
    status: '02:17:00:00',
    background: laboratory,
    emblem: echo,
    items: [
      ...(resume ? [act('load', '继续记录')] : []),
      act('start', resume ? '新游戏' : '进入实验室'),
      act('saves', '载入记录'),
      act('guide', '演示目录', undefined, two(g.checked.size) + ' / 18'),
      act('comparison', '镜头对照', undefined, 'A / B'),
      act('settings', '设置'),
    ],
  }
}
export function pause(g) {
  const s = station(g.demo)
  const summary = s ? s.title : chapter(g.s.progress)
  const detail = s ? goalText(s, g.touch) : g.goal
  return {
    kind: 'pause',
    title: '暂停',
    eyebrow: 'PAUSE',
    subtitle: s ? '演示  ' + s.num : '当前任务',
    body: summary + '\n' + detail,
    status: g.bpm + ' BPM   ' + percent(g.s.vitals.sanity),
    items: [
      act('back', '返回现场'),
      g.compare ? act('stopCompare', '结束对照') : act('saves', g.demo ? '演示存档' : '记录与载入'),
      act('guide', '实验目录'),
      act('settings', '设置'),
      g.demo ? act('story', g.backup ? '回到主线' : '结束演示') : act('title', '返回标题'),
    ],
    footer: [act('controls', '操作说明', 'controls')],
  }
}
export function saves(g) {
  const manual = g.readSlot(true),
    auto = g.demo ? null : g.readSlot()
  const canSave = g.started && !g.sequence.isPlaying && !g.hidden && !g.compare
  const slot = (snap, isManual) => {
    const id = isManual ? 'manualLoad' : 'load'
    const label = g.demo ? '演示存档' : isManual ? '手动存档' : '自动检查点'
    const source = isManual ? g.store.manual : g.store.save
    const p = snap?.state.progress
    return {
      ...act(id, label),
      disabled: !snap,
      detail: snap ? record(snap.state) : '空白记录',
      hint: snap && !g.demo ? timestamp(source.savedAt()) : undefined,
      image: snap ? plate(p.reel ? 'save' : p.unlocked ? 'loop' : p.power ? 'radio' : 'walk') : undefined,
    }
  }
  const items = []
  if (canSave) items.push({ ...act('save', g.demo ? '保存演示' : '保存进度', 'save'), detail: record(g.s) })
  if (!g.demo) items.push(slot(auto, false))
  items.push(slot(manual, true))
  const files = g.demo
    ? []
    : [
        ...(canSave ? [act('export-file', '导出进度', 'save')] : []),
        act('import-file', '从文件恢复', 'journal'),
      ]
  return {
    kind: 'saves',
    title: '存档',
    eyebrow: 'RECORDS',
    items,
    footer: files,
    back: back(g.touch),
    status: g.demo ? '演示  /  ' + station(g.demo).num : 'B – 07',
    subtitle: g.demo ? '演示记录' : '主线记录',
    body: g.demo
      ? '本次演示有效\n切换演示后清空。主线存档独立保留。'
      : !g.store.manual.persistent
        ? '仅在本次会话有效\n离开前，请导出进度文件。'
        : canSave
          ? '保存与载入\n手动存档与自动检查点分开保存。'
          : '载入记录\n选择存档，或打开之前导出的进度文件。',
  }
}
export function archive(g) {
  const p = g.s.progress
  return {
    kind: 'saves',
    page: 'archive',
    title: '归档机',
    eyebrow: 'ARCHIVE',
    subtitle: '值班室　/　安全区',
    body:
      (p.finished ? '母盘已封存' : p.reel ? '已接收原始母盘' : '等待原始母盘') +
      '\n' +
      (g.demo
        ? '试存仅在本次演示中保留。'
        : g.store.manual.persistent
          ? '可记录当前进度，补充电池、煤油与火柴。'
          : '请在离开前导出进度文件。'),
    items: [
      ...(p.reel && !p.finished ? [act('finish', '封存母盘', 'arrow')] : []),
      act('save', g.demo ? '保存演示' : '保存进度', 'save'),
      act('resupply', '领取补给', 'bag'),
      ...(g.readSlot(true) ? [act('manualLoad', g.demo ? '读取演示存档' : '读取手动存档', 'replay')] : []),
    ],
    footer: g.demo ? [] : [act('export-file', '导出进度', 'save')],
    back: back(g.touch),
  }
}
export function dialog(ui) {
  const { g } = ui
  const cancel = act('back', '取消')
  const q = (eyebrow, title, subtitle, ...items) => ({
    kind: 'dialog',
    page: g.top,
    eyebrow,
    title,
    subtitle,
    items,
  })
  switch (g.top) {
    case 'import':
      return q(
        'RESTORE',
        '载入进度文件？',
        record(g.imported.state) + '\n载入会更新自动检查点，保留手动存档。',
        act('accept-import', '载入进度'),
        cancel,
      )
    case 'overwrite':
      return q(
        'NEW RECORDING',
        '开始新记录？',
        '新记录将覆盖自动检查点，保留单独的手动存档。',
        act('new', '开始记录'),
        cancel,
      )
    case 'ending':
      return q(
        'END OF TAPE',
        '母盘已归档',
        '归档机里，多出了一段你走进实验室之前的录音。',
        act('back', '继续探索'),
        act('guide', '演示目录'),
        act('title', '返回标题'),
      )
    case 'caught':
      return q(
        'SIGNAL LOST',
        '信号中断',
        '你听见的最后一声，是自己的呼吸。\n退回南侧的值班室，或在柜里屏息，等待脚步远去。',
        act('retry', g.demo ? '重新演示' : '回到检查点'),
        act('guide', '查看手册'),
      )
    case 'confirm': {
      const manual = ui.loadManual
      return q(
        'RESTORE',
        '载入存档？',
        (manual ? '手动存档' : '自动检查点') +
          '　' +
          record(g.readSlot(manual).state) +
          '\n当前未保存的进度将丢失。',
        act('accept-load', '载入'),
        cancel,
      )
    }
  }
}
