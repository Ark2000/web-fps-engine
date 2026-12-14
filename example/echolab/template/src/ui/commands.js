import { clamp } from 'web-fps-engine'
import { actionNames, allowedKey } from '../controls.js'
import { nextStation, station, STATIONS } from '../guide.js'
import { DEFAULT_SETTINGS, nextLight } from '../state.js'

export function activate(ui, command) {
  const { g, stage } = ui
  const [a, id] = command.split(':')
  if (stage.contact?.kind === 'item' && !['rotate', 'back'].includes(a)) return
  ui.binding = a === 'bind' ? id : null
  switch (a) {
    case 'guide':
      if (!id) return g.open('guide')
      if (station(id)) {
        ui.showAnswer = false
        ui.guideID = id
      }
      break
    case 'directory':
    case 'plan':
      ui.cancel()
      ui.showPlan = a === 'plan' && !ui.showPlan
      break
    case 'answer':
      ui.showAnswer = !ui.showAnswer
      break
    case 'turn-page':
      ui.memoPage = !ui.memoPage
      break
    case 'go':
      return g.rehearse(id)
    case 'next':
      if (g.demo && g.demoVerified) g.rehearse(nextStation(g.demo).id)
      return
    case 'comparison':
      return g.beginComparison()
    case 'stopCompare':
      return g.endComparison()
    case 'back':
      return g.back()
    case 'start':
      return g.store.save.load() ? g.open('overwrite') : g.start()
    case 'new':
      return g.start()
    case 'title':
      return g.title()
    case 'story':
      return g.returnStory()
    case 'save':
      g.checkpoint(true)
      break
    case 'export-file':
      return g.exportFile()
    case 'import-file': {
      if (g.demo) return
      if (g.o.native) return g.importFile(g.o.native.importSave())
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.json,application/json'
      input.onchange = () => g.importFile(input.files[0])
      input.click()
      return
    }
    case 'accept-import':
      return g.acceptImport()
    case 'load':
    case 'manualLoad':
      if (!g.started && g.top === 'saves') {
        ui.loadManual = a === 'manualLoad'
        return g.open('confirm')
      }
      return g.load(a === 'manualLoad')
    case 'accept-load':
      return g.load(ui.loadManual)
    case 'retry':
      return g.retry()
    case 'bag':
      if (!g.hidden && !g.view.actionLocked) g.open(a)
      return
    case 'saves':
    case 'memo':
    case 'controls':
    case 'settings':
    case 'pause':
      return g.open(a)
    case 'pack':
      g.bag.pack()
      stage.updateSlots = true
      g.sound.play('ui_interact')
      break
    case 'examine':
      return ui.inspect(ui.selected)
    case 'rotate':
      return ui.rotate()
    case 'flip':
      stage.flip()
      break
    case 'minus':
    case 'plus':
      stage.zoom = clamp(stage.zoom * (a === 'plus' ? 1.2 : 1 / 1.2), 0.43, 2.8)
      stage.scalePreview()
      break
    case 'center':
      stage.setView(-0.146, -0.208)
      stage.zoom = 1
      stage.scalePreview()
      break
    case 'use-item':
      return g.useItem(ui.selected)
    case 'cycle':
      if (!g.hidden && !g.view.actionLocked) g.equip(nextLight(g.s.kit))
      return
    case 'insert':
      return g.panelInstall()
    case 'test':
      return g.s.progress.power ? g.back() : g.panelTest()
    case 'listen':
      return g.tapePlay()
    case 'up':
    case 'down':
      return g.tune(g.s.frequency + (a === 'up' ? 0.1 : -0.1))
    case 'view-photo':
      return ui.inspect('photo')
    case 'review-tape':
      if (g.bag.has('tape')) {
        ui.inspect('tape')
        stage.flip()
      }
      return
    case 'finish':
      return g.finish()
    case 'resupply':
      g.resupply()
      g.checkpoint()
      break
    case 'tab':
      ui.cancel()
      ui.panelTab = id
      break
    case 'bind':
      break
    case 'resetPicture':
      g.settings.graphics = {}
      g.applySettings()
      break
    case 'defaults':
      Object.assign(g.settings, DEFAULT_SETTINGS, {
        quality: g.o?.mobile ? 'medium' : 'high',
        graphics: {},
        bindings: {},
      })
      g.applySettings()
      g.say('已恢复默认设置')
      break
  }
  ui.refresh()
}

function bind(ui, e) {
  const { g, binding } = ui
  if (e.code !== 'Escape') {
    const map = { ...g.settings.bindings }
    if (e.code === 'Backspace' || e.code === 'Delete') delete map[binding]
    else {
      if (!allowedKey(e.code) || e.ctrlKey || e.altKey || e.metaKey) {
        g.say('请选择未占用的字母或数字键')
        return
      }
      const existing = Object.keys(map).find((k) => map[k] === e.code && k !== binding)
      if (existing) {
        g.say('该按键已用于「' + actionNames[existing] + '」')
        return
      }
      map[binding] = e.code
    }
    g.settings.bindings = map
    g.applySettings()
    g.alertTime = 0
    ui.notice('')
  }
  ui.binding = null
  ui.refresh()
}

// Keep game-specific shortcuts ahead of generic list/slider navigation.
// Only physical panels claim number keys regardless of user aliases.
export function shortcut(ui, e) {
  const { g, stage, surface } = ui,
    top = g.top
  if (ui.binding && top === 'settings') {
    bind(ui, e)
    return true
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return false
  const k =
    ['radio', 'panel'].includes(top) && /^(Digit|Numpad)\d$/.test(e.code) ? e.code : g.input.canonical(e.code)
  const enter = k === 'Enter' || k === 'NumpadEnter'
  if (
    k === 'Escape' ||
    (k === 'KeyG' && top === 'guide') ||
    (top === 'bag' && ['KeyI', 'Tab'].includes(k)) ||
    (k === 'KeyP' && top === 'pause') ||
    (top === 'inspect' && ['KeyE', 'Tab'].includes(k))
  ) {
    g.back()
    return true
  }
  if (
    k === 'KeyN' &&
    g.demo &&
    g.demoVerified &&
    ['bag', 'inspect', 'photo', 'archive', 'guide', 'pause', 'panel', 'radio'].includes(top)
  ) {
    ui.action('next')
    return true
  }
  if (
    k === 'KeyG' &&
    [
      'pause',
      'title',
      'caught',
      'ending',
      'bag',
      'inspect',
      'panel',
      'photo',
      'peek',
      'radio',
      'archive',
      'memo',
    ].includes(top)
  ) {
    g.open('guide')
    return true
  }
  if (
    k === 'KeyP' &&
    ['panel', 'radio', 'photo', 'peek', 'bag', 'inspect', 'memo', 'archive'].includes(top)
  ) {
    g.open('pause')
    return true
  }
  if (k === 'KeyT' && (top === 'title' || (top === 'guide' && ui.guideID === 'walk'))) {
    g.beginComparison()
    return true
  }
  if (top === 'guide') {
    if (k === 'KeyM') ui.action('plan')
    else if (enter && (!surface.focusId || surface.focusId.startsWith('act:guide:'))) g.rehearse(ui.guideID)
    else if (
      ['ArrowRight', 'ArrowLeft'].includes(k) &&
      surface.focusId.startsWith('act:guide:') &&
      !ui.showPlan
    ) {
      const i = STATIONS.indexOf(station(ui.guideID))
      const s = STATIONS[(i + (k === 'ArrowRight' ? 9 : -9) + STATIONS.length) % STATIONS.length]
      surface.focus('act:guide:' + s.id)
      ui.action('guide:' + s.id)
    } else return false
  } else if (top === 'bag') {
    if ((k === 'KeyA' || k === 'KeyD') && !stage.contact) {
      const slots = g.bag.slots
      const ids = Object.keys(slots).sort((a, b) => slots[a].y - slots[b].y || slots[a].x - slots[b].x)
      ui.pickSelection(ids[(ids.indexOf(ui.selected) + (k === 'KeyA' ? -1 : 1) + ids.length) % ids.length])
      g.sound.play('ui_interact', 0.092)
    } else if (enter && !stage.contact) ui.action('use-item')
    else if (k === 'KeyR') ui.rotate()
    else if (k === 'KeyE' && !stage.contact) ui.inspect(ui.selected)
    else if (k.startsWith('Arrow') && !stage.contact) {
      const p = g.bag.slots[ui.selected]
      const x = p.x + Number(k === 'ArrowRight') - Number(k === 'ArrowLeft')
      const y = p.y + Number(k === 'ArrowDown') - Number(k === 'ArrowUp')
      if (g.bag.move(ui.selected, x, y, p.rot)) {
        stage.layout()
        ui.refresh()
      }
    } else return false
  } else if (top === 'inspect') {
    if (k === 'KeyB') stage.flip()
    else if (['Equal', 'NumpadAdd'].includes(e.code)) ui.action('plus')
    else if (['Minus', 'NumpadSubtract'].includes(e.code)) ui.action('minus')
    else if (['Digit0', 'Numpad0'].includes(e.code)) ui.action('center')
    else if (k.startsWith('Arrow')) {
      stage.turning = false
      stage.velocity.set(0, 0, 0)
      stage.orbit(
        (Number(k === 'ArrowRight') - Number(k === 'ArrowLeft')) * 0.2618,
        (Number(k === 'ArrowDown') - Number(k === 'ArrowUp')) * 0.2618,
      )
    } else return false
  } else if (top === 'archive' && k === 'KeyS') ui.action('save')
  else if ((top === 'panel' || top === 'radio') && k === 'KeyB') ui.action('review-tape')
  else if (top === 'panel') {
    if (/^(Digit|Numpad)\d$/.test(k)) g.setDigit(g.codeCursor, Number(k.slice(-1)))
    else if (enter) ui.action('test')
    else if (k === 'KeyE') ui.action('insert')
    else return false
  } else if (top === 'radio') {
    if (/^(Digit|Numpad)[1-4]$/.test(k)) g.strike(Number(k.slice(-1)))
    else if (k === 'Space') g.tapePlay()
    else if (k === 'ArrowLeft' || k === 'ArrowRight')
      g.tune(g.s.frequency + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1))
    else return false
  } else if (top === 'photo' && ['KeyE', 'Space'].includes(k)) {
    ui.pressKeys.add(e.code)
    g.developHeld = true
  } else return false
  return true
}
