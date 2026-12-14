import { PIN, HZ, NOTES } from './profile.js'
import { freshBag, freshState } from './state.js'

// A point of view plus the minimum prerequisites for each repeatable exercise.
// Rehearsals never read or write the story checkpoints.
export const STATIONS = [
  [
    'walk',
    '步态与镜头震动',
    '中央过道',
    'WASD 移动，Shift 奔跑，C 蹲伏，右键凝视。X 触发顶管重击。V 切换原版和随身记录镜头。T 播放两轮同路线对照，途中也可按 V。',
    [0.36, 3.54, 0.02, -0.12],
    '跑几步再蹲下 · X 试震',
  ],
  [
    'inspect',
    '翻看实物',
    '记录台',
    '对准黄壳磁带按 E。拖动可旋转，滚轮缩放，按 B 翻到背面。看清刻痕后收下。装备箱内的物品也能重新检查。',
    [-1.83, 1.98, 0, -0.49],
    '翻到磁带 B 面',
  ],
  [
    'drawer',
    '推拉抽屉',
    '西侧检修台',
    '对准抽屉把手，按住鼠标左键下拉，上推可关回。也可按 E 自动拉开。露出铜帽后，对准它按 E 取出。',
    [-4.09, 0.56, 1.57, -0.5],
    '拉开抽屉并取走铜帽',
  ],
  [
    'case',
    '格子装备箱',
    '记录台',
    'Tab 或 I 打开箱子。拖放换位，R 旋转选中物，叠放会退回。选中陶瓷熔芯或铜帽，按「拼合保险管」。',
    [-1.5, 2.18, 0.17, -0.4],
    '拼合两件零件',
  ],
  [
    'panel',
    '接通电路',
    '北墙配电箱',
    '对准配电箱按 E，装入保险管，再输入磁带背面的数字。按 B 复查磁带，Esc 回到电箱。演示已备好磁带和保险管。',
    [3.42, -3.24, 0, -0.145],
    '合上电闸',
    '磁带 B 面刻着 ' + PIN + '。',
  ],
  [
    'radio',
    '频率与音序',
    '东侧调音台',
    '调谐到便签上的频率，按下扬声器上的播放键。听一组音，按相同顺序弹下琴键。声音提示可在设置中切换。',
    [4.15, -1.63, -1.57, -0.31],
    '取出弹出的铜钥匙',
    '调到 ' + HZ.toFixed(1) + ' MHz，再按 ' + NOTES.join('、') + '。',
  ],
  [
    'door',
    '转钥匙与推门',
    '北墙隔音门',
    '按 E 转动钥匙，再按住左键往左拖门，反向可关回。轻推只露门缝，快速推开会发出更大的声音。E 也能自动开合。',
    [-0.33, -4.005, 0.087, -0.465],
    '把门推开一半以上',
  ],
  [
    'light',
    '四种随身光源',
    '隔音间',
    '1 手电，2 煤油灯，3 打火机，4 夜视。F 切换最近的光源。装备箱可补电和加油。手电与夜视仪各自耗电，火柴按次消耗。',
    [0.2, -6.67, 0.42, -0.12],
    '依次打开四种光源',
  ],
  [
    'stress',
    '黑暗与心跳',
    '隔音间',
    '关闭所有光源，留在黑暗里。听呼吸和心跳加快，观察边缘暗角与干扰。长时间不点灯会引来脚步。打开灯或回值班室恢复。',
    [0.3, -7.08, -0.16, -0.07],
    '让黑暗中的心率升至 110 以上',
  ],
  [
    'sound',
    '声源与遮挡',
    '西北监听台',
    '按 E 开启监听，转身比较左右声道。走到隔墙背后，听敲击高频如何衰减。脚下的金属、木板和地砖也有不同声音。',
    [-4.47, -2.64, 0, -0.29],
    '开启监听，绕到隔墙背后',
  ],
  [
    'lore',
    '纸页与闪回',
    '记录台',
    '阅读记录台上的值班笔记。纸上的末行会触发一段可跳过的回忆。档案在手册里可重读。',
    [-2.66, 1.87, 0, -0.52],
    '读完笔记并关闭',
  ],
  [
    'photo',
    '暗房显影',
    '隔音间西墙',
    '按 E 检查显影盘。按住压杆，让底片完整显影，松开会中断。显影照片的背面另有记录。',
    [-1.49, -8.16, 1.57, -0.39],
    '显影后收取照片',
  ],
  [
    'loop',
    '重复走廊',
    '隔音廊',
    '先贴近右侧窥孔按 E，观察墙后。然后沿走廊前进，留意每次经过同一块编号牌时的变化。',
    [1.63, -9.29, -1.57, -0.06],
    '向前穿过两次折返区',
  ],
  [
    'hide',
    '藏匿与屏息',
    '东侧衣柜',
    '按 E 躲入铁柜。脚步接近时按住 Q 屏息，观察剩余气息。长时间屏息会引发喘息。待脚步远去，按 E 离开。',
    [4.26, 2.01, -1.57, -0.16],
    '躲入衣柜并屏息两秒',
  ],
  [
    'chase',
    '取盘与撤离',
    '隔音廊尽头',
    '按住 E 取下母盘。脚步声响起后往南撤，穿过主实验室进入暖光值班室。奔跑会暴露位置，东侧铁柜可以暂避。',
    [0, -16.32, 0, -0.22],
    '带母盘回到值班室',
  ],
  [
    'save',
    '存档与补给',
    '南侧值班室',
    '按 E 操作归档机。可手动保存或领取电池和灯油。暂停菜单可读档，主线另有自动检查点。演示内的试存档仅在本次演示有效。',
    [0.39, 6.09, Math.PI, -0.28],
    '在归档机试存一次',
  ],
  [
    'film',
    '过场与字幕',
    '西北监听台',
    '按 E 回放监听记录。观察镜头轨迹、声响与字幕的配合。空格跳过，Esc 暂停，重新操作可回放。',
    [-3.43, -2.63, 0, -0.27],
    '播放一段记录',
  ],
  [
    'prefs',
    '暂停与设置',
    '中央过道',
    '按 Esc 暂停。修改动态幅度、视野、感光度、声音或字幕，再逐层返回。切换标签页会自动暂停。',
    [0.3, 3.33, 0.18, -0.1],
    '进入设置并返回现场',
  ],
].map(([id, title, where, text, pose, goal, answer], i) => ({
  id,
  title,
  where,
  text,
  pose,
  goal,
  answer,
  num: String(i + 1).padStart(2, '0'),
}))
export const station = (id) => STATIONS.find((x) => x.id === id)
export const nextStation = (id) => STATIONS[(STATIONS.indexOf(station(id)) + 1) % STATIONS.length]
export function rehearsal(id) {
  const state = freshState(),
    bag = freshBag(),
    p = state.progress
  const [x, z, yaw, pitch] = station(id).pose
  state.pose = { x, z, yaw, pitch, crouch: false }
  if (['case', 'panel', 'radio', 'door', 'light', 'stress', 'photo', 'loop', 'hide', 'chase'].includes(id))
    bag.add('tape')
  if (id === 'case') {
    bag.add('core')
    bag.add('cap')
  }
  if (id === 'panel') bag.add('fuse')
  if (['radio', 'door', 'light', 'stress', 'photo', 'loop', 'hide', 'chase'].includes(id))
    Object.assign(p, { fuse: true, power: true })
  if (id === 'door') {
    state.kit.mode = 'torch'
    p.radio = true
    bag.add('key')
  }
  if (['light', 'stress', 'photo', 'loop', 'hide', 'chase'].includes(id))
    Object.assign(p, { radio: true, unlocked: true, door: 1 })
  if (id === 'walk') state.kit.mode = 'torch'
  if (id === 'stress') Object.assign(state.vitals, { sanity: 0.6, darkness: 3 })
  if (id === 'chase') p.hall = 2
  if (id === 'hide') {
    p.reel = true
    bag.add('spool')
  }
  return { state, bag }
}
export const JOURNAL = [
  '11 月 17 日　星期三　阴',
  '在' + PIN + '号磁带上重录了开门的校准音。收音机的指针不准，记得对着 ' + HZ.toFixed(1) + ' 那道红线。',
  '烧坏的熔芯就放在桌上，铜帽留在西边的抽屉里。修好以后别忘了，配电箱只认磁带 B 面的刻号。',
  '凌晨两点，我朝墙敲了三下。隔壁回了四下。隔壁是空的。',
  '如果走廊又变长，别回头。拿下母盘，跟着南边的暖光走。',
]

// Physical placards contain the default desktop instructions. Opening the
// matching page adapts the steps to the active controls.
const TOUCH_STEPS = {
  walk: '左侧移动，右侧环顾。向前时按住「跑」，再点「蹲」和「震动」。点「换镜」切换镜头，「对照」播放两轮相同路线。',
  inspect: '对准黄壳磁带，点「操作」。单指旋转、双指缩放和扭转，点「翻面」检查 B 面，读完刻痕后收下。',
  drawer: '对准西侧抽屉把手，按住把手下拉，反向推回。也可点「操作」开合。对准铜帽后点「操作」收下。',
  case: '点「箱」打开装备箱。拖动换位，点「旋转」调整占格。选中熔芯或铜帽，再点「拼合保险管」。',
  panel: '对准配电箱点「操作」。装好保险管，点「磁带」复查 B 面刻号，返回后调好三个数字轮，再拉动红柄合闸。',
  radio:
    '对准调音台点「操作」。拖动旋钮，用 − 和 ＋ 微调到便签上的频率，点扬声器上的播放键，再按顺序点琴键。',
  door: '对准手轮点「操作」转动钥匙，按住把手向左拖开门，反向可关回。也可点「操作」自动开合。',
  light: '反复点「灯」切换手电、煤油灯、打火机、夜视和关闭。缺少燃料或电池会跳过对应光源。点「箱」可补给。',
  stress: '保持灯具关闭，观察心率、理智和画面边缘。看向人影或点灯，比较它和随后接近的脚步。到值班室可恢复。',
  sound: '对准监听台点「操作」。右半屏转身比较声道，走到隔墙背后听敲击高频的变化。',
  lore: '对准记录台的纸页，点「操作」。读完合上笔记会触发回忆。点「跳过」可结束回放，手册里可重读笔记。',
  photo: '对准红灯下的显影盘，点「操作」。按住托盘旁的白色压杆，直到照片出现。收取后点「翻面」。',
  loop: '对准窥孔，点「操作」观察门牌。退出后转向左边，沿隔音廊前进，留意两次经过同一块门牌时的变化。',
  hide: '对准衣柜，点「操作」躲入，按住「屏息」至少两秒。留意气息，等脚步远去后再点「操作」离开。',
  chase: '按住「操作」取下母盘。右半屏滑动转身，向前移动并按住「跑」，穿过主室进入南边暖光值班室。',
  save: '对准归档机点「操作」后选择保存。点右上角暂停键可读取。演示试存只在当前项目有效。',
  film: '对准设备点「操作」。留意镜头、声音和字幕同步，轻触「跳过」可提前结束，也可以重复回放。',
  prefs: '点右上角暂停键，打开设置。试试调整镜头动态幅度、感光度或声音与字幕，再逐层返回。',
}
export const instructions = (s, touch) => (touch ? TOUCH_STEPS[s.id] || s.text : s.text)
export const goalText = (s, touch) => (touch && s.id === 'walk' ? '按住跑再点蹲，点震动试镜头' : s.goal)
