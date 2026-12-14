import { performanceSetting } from 'web-fps-engine/ui'
import { effects, ranges, qualityLabels } from '../quality.js'
import { PRESET } from '../camera.js'
import { actions, actionNames, keyName } from '../controls.js'
import { act, back, percent } from './theme.js'

const tabs = [
  ['optics', '画面', 'display'],
  ['body', '镜头', 'camera'],
  ['audio', '声音', 'sound'],
  ['keys', '操作', 'controls'],
  ['access', '辅助', 'access'],
]
const crouch = { auto: '跟随镜头', hold: '按住', toggle: '点按' }
const degrees = (n) => n + '°'

/** @returns {import('web-fps-engine/ui').UISettings} */
export function settings(ui) {
  const { g, panelTab, binding } = ui
  const s = g.settings
  const row = (name, label, detail) => {
    const graphic = name === 'finePost' || effects.includes(name) || Object.hasOwn(ranges, name)
    return {
      id: (graphic ? 'graphics:' : 'setting:') + name,
      label,
      value: graphic ? g.profile[name] : s[name],
      detail,
    }
  }
  const range = (name, label, min, max, step, detail, format = percent) => ({
    ...row(name, label, detail),
    type: 'range',
    min,
    max,
    step,
    format,
  })
  const choice = (name, label, values, detail) => ({
    ...row(name, label, detail),
    type: 'choice',
    options: Object.entries(values).map(([id, label]) => ({ id, label })),
  })
  const toggle = (name, label, detail) => ({
    ...row(name, label, detail),
    type: 'toggle',
    labels: ['关闭', '开启'],
  })
  const body = s.camera === 'body'
  const groups = {
    optics: () => [
      choice('quality', '画质预设', qualityLabels, '切换预设会重置下方自定义效果。单项调整会自动保存。'),
      range('scale', '渲染比例', 0.5, 1.5, 0.01, '仅调节场景分辨率，界面保持清晰。'),
      ...(!g.o.native
        ? [
            range('hudDpr', '界面像素比', 1, 3, 0.25, '限制界面像素比，最高为设备像素比。', (v) =>
              v.toFixed(2),
            ),
          ]
        : []),
      toggle('shadows', '动态阴影', '光源照射物体时投射阴影。'),
      toggle('mirror', '地面反射', '在潮湿地面显示场景镜像。'),
      ...(g.o.native
        ? [
            range('mirrorScale', '反射分辨率', 0.125, 1, 0.0625, '单独调节地面反射的清晰度。'),
            toggle('finePost', '精细后期', '提高遮蔽和泛光的采样分辨率。'),
          ]
        : []),
      toggle('bump', '凹凸贴图', '显示表面细微起伏。'),
      toggle('ao', '环境光遮蔽', '加深物体接触处的阴影。'),
      toggle('beam', '体积光', '显示光束穿过空气的效果。'),
      toggle('aberration', '色差', '模拟镜头边缘的颜色分离。'),
      performanceSetting(s.showPerformance),
      range('brightness', '感光度', 0.55, 1.85, 0.05, '调节曝光补偿，数值越高，画面越亮。'),
      toggle('autoExposure', '自动曝光', '暗处逐渐提亮，回到亮处时曝光回落。'),
      toggle('bloom', '高光泛光', '让高亮处泛起柔和光晕。'),
      range('grain', '胶片颗粒', 0, 1, 0.05, '调整画面中的颗粒感。'),
      range('lens', '广角畸变', 0, 1, 0.05, '调节随身镜头边缘的弯曲幅度。'),
      range('vignette', '暗角', 0, 1, 0.01, '调节画面边缘的暗化程度。'),
      toggle('film', '录像取景框', '显示录制标记与时间码。'),
      { ...act('resetPicture', '重置当前预设', 'rotate'), type: 'action', detail: '撤销本预设的单项调整。' },
    ],
    body: () => [
      choice('camera', '镜头模式', PRESET, '原版镜头更稳定。随身记录镜头会随步态与转身摆动，现场按 V 切换。'),
      range(
        body ? 'bodyFov' : 'fov',
        '垂直视野',
        52,
        90,
        1,
        body
          ? '随身镜头会根据屏幕方向补偿视野。两个镜头分别记忆角度。'
          : '调节原版镜头可见的范围，角度越大，周围景物越多。',
        degrees,
      ),
      range('motion', '镜头动态', 0, 1.5, 0.05, '调节走路、转身和受到冲击时的晃动。容易晕动时可降到零。'),
      choice('crouchKey', '键盘蹲伏', crouch, '跟随镜头时，原版点按 C 切换蹲伏，随身记录按住 C 蹲伏。'),
      toggle('invert', '垂直反转', '反转纵向视角。向上移动鼠标时，镜头向下看。'),
      range('sensitivity', '灵敏度', 0.15, 2.35, 0.05, '同步调整鼠标、触屏和手柄的转向速度。'),
    ],
    audio: () => [
      range('volume', '总音量', 0, 1, 0.025, '控制实验室内的所有声音。戴上耳机可听清脚步的方位。'),
      range('ambient', '环境音', 0, 1, 0.05, '调节风扇、电流和房间底噪的音量。'),
      toggle('subtitles', '对白字幕', '在回放和过场中显示对白。'),
      toggle('soundHints', '声音提示', '将关键声响和调音台的音序显示为文字。'),
      range('subtitlesSize', '字幕大小', 0.75, 1.5, 0.05, '调整对话和声音提示的字号。'),
    ],
    keys: () =>
      Object.entries(actionNames).map(([name, label]) => ({
        ...act('bind:' + name, label),
        type: 'binding',
        hint: keyName(actions[name].keys[0]),
        value: binding === name ? '请按键…' : keyName(s.bindings[name]),
        listening: binding === name,
        detail: binding
          ? '输入备用键。退格清除，Esc 取消。'
          : '选择操作可添加备用键，默认键保留。退格清除，Esc 取消。',
      })),
    access: () => [
      toggle('pointer', '锁定鼠标', '关闭后按住鼠标拖动，或使用方向键环顾。触屏左侧移动，右侧转向。'),
      toggle('reducedFlash', '减少闪烁', '减弱接通电路、灯光故障和回忆中的闪光。'),
      toggle('hints', '操作提示', '显示当前目标、握持方向和可互动的物件。'),
    ],
  }
  const renderer = g.o.native ? g.o.engine.backend.toUpperCase() : g.o.engine.backend === 'webgpu' ? 'WebGPU' : 'WebGL 2'
  const { renderWidth, renderHeight } = g.o.pipeline
  return {
    kind: 'settings',
    page: panelTab,
    title: '设置',
    eyebrow: 'OPTIONS',
    status:
      panelTab === 'optics'
        ? renderer + (ui.surface.width > 970 ? '   ' + renderWidth + ' × ' + renderHeight : '')
        : undefined,
    tabs: tabs.map(([key, label, icon]) => ({ ...act('tab:' + key, label, icon), active: key === panelTab })),
    rows: groups[panelTab](),
    footer: [act('defaults', '恢复默认', 'rotate'), act('controls', '操作说明', 'journal')],
    back: back(g.touch),
  }
}

export function controls(g) {
  const tips = g.touch
    ? [
        '左侧拖动移动，右侧拖动环顾。点右下角「操作」互动，长按可持续操作。',
        '箱子打开装备，手电轮换光源。手册可选择演示，暂停键可存读进度。',
        '拖动抽屉和门上的把手。检查时单指旋转，双指缩放、扭转。',
      ]
    : [
        'WASD 移动，Shift 跑，C 蹲伏。右键或 Z 凝视，Q 屏息。',
        'E 操作，按住左键拖动把手。1 – 4 选择光源，F 开关。Tab 或 I 打开装备箱。',
        'V 切换镜头，G 查阅手册，Esc 或 P 暂停。演示 01 中 X 试震，T 对照。',
        '手柄双摇杆移动和环顾。A 操作，B 蹲伏，X 切换光源，Y 打开装备箱。',
      ]
  return {
    kind: 'journal',
    page: 'controls',
    title: '操作说明',
    eyebrow: 'CONTROLS',
    heading: g.touch ? '触屏' : '键盘与手柄',
    body: tips.join('\n'),
    back: back(g.touch),
  }
}
