import { CanvasSurface, SystemUI } from 'web-fps-engine/ui'
import { quickPerf, formatPerf } from 'web-fps-engine/qa'
import { createOptics } from './optics.js'
import { mediaReady } from './art.js'
import { MobilePass } from './mobile-pass.js'
import { Game } from './game.js'
import { overlays } from './ui/hud.js'
import { station } from './guide.js'
import { theme, resizeSurface, ambient, interfaceReady } from './ui/theme.js'

const canvas = document.getElementById('scene')
const hud = document.getElementById('hud')
const params = new URLSearchParams(location.search)
const startup = new CanvasSurface(hud, (e) => loader.handle(e))
const loader = new SystemUI(
  startup,
  ({ id }) => {
    if (id !== 'retry') return
    const next = new URL(location.href)
    next.searchParams.set('backend', 'gl')
    location.replace(next.href)
  },
  theme,
)
let boot, game

function paintBoot() {
  resizeSurface(startup)
  startup.begin()
  loader.draw(boot)
  startup.end()
}
function loading(subtitle, progress) {
  if (game) game.ui.suspend()
  boot = {
    kind: 'loading',
    eyebrow: 'ECHO LAB   /   07',
    title: '回声实验室',
    subtitle,
    progress,
    background: ambient,
  }
  paintBoot()
}
function ready() {
  startup.cancel()
  boot = null
  game.ui.resume()
  document.body.dataset.ready = 'true'
}

// Use the real translucent, shadowed notification on a detached surface.
// The first HUD draw can otherwise stall the same GPU queue as the scene.
function prepareNotice(game) {
  if (typeof OffscreenCanvas === 'undefined') return
  try {
    const buffer = new OffscreenCanvas(512, 256)
    const ctx = buffer.getContext('2d')
    if (!ctx || !buffer.transferToImageBitmap) return
    const surface = { ctx, safeArea: { left: 0, top: 0, width: buffer.width, height: buffer.height } }
    overlays({ g: game, surface, noticeText: boot.subtitle })
    buffer.transferToImageBitmap().close()
  } catch {
    // Some browsers expose OffscreenCanvas without a usable bitmap transfer.
    // The normal HUD remains on its original canvas.
  }
}

// Reuse the loading frame for the annex and equipment material variants.
// Submit hidden groups beyond the far plane so GPU clipping keeps their
// pixels out of both the image and the exposure meter.
function firstFrame(o, lab, equipment) {
  const saved = []
  const moved = []
  function prepare(group, all = false) {
    if (!group.visible || all) {
      moved.push([group, group.position.z])
      group.position.z -= 2 * o.camera.far
    }
    group.traverse((part) => {
      if (!all && part !== group && !part.isMesh) return
      saved.push([part, part.visible, part.frustumCulled])
      if (all || part === group) part.visible = true
      part.frustumCulled = false
    })
  }
  try {
    prepare(lab.northWing)
    prepare(lab.northLive)
    lab.floor.render(o)
    prepare(equipment, true)
    // The reflection and the main view use distinct clipped door shadows.
    lab.flash.spot.shadow.needsUpdate = true
    lab.flame.shadow.needsUpdate = true
    o.pipeline.render(0.017, 0)
  } finally {
    for (const [part, visible, cull] of saved) {
      part.visible = visible
      part.frustumCulled = cull
    }
    for (const [group, z] of moved) {
      group.position.z = z
      group.updateMatrixWorld(true)
    }
  }
}

// A failed graphics initialisation can leave the Three engine unavailable.
// The retry action is therefore on the same 2D canvas, independent of Game.
window.addEventListener('resize', () => {
  if (boot) paintBoot()
})
window.addEventListener(
  'keydown',
  (e) => {
    if (!boot) return
    if (loader.key(e) || startup.key(e)) e.preventDefault()
    e.stopImmediatePropagation()
  },
  true,
)
for (const phase of ['down', 'move', 'up', 'cancel']) {
  window.addEventListener(
    'pointer' + phase,
    (e) => {
      if (!boot) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (phase === 'down') canvas.setPointerCapture(e.pointerId)
      if (startup.pointer(phase, e) && boot) paintBoot()
    },
    { capture: true, passive: false },
  )
}
async function start() {
  loading('正在校正磁带', 0.12)
  const [o] = await Promise.all([
    createOptics(canvas, params.get('backend') === 'gl'),
    mediaReady,
    interfaceReady,
  ])
  if (o.mobile && document.fullscreenEnabled) {
    // The menu consumes pointer events during window capture. Request fullscreen
    // on the first gesture before the menu gets it, including a title selection.
    window.addEventListener(
      'pointerup',
      () => {
        document.documentElement
          .requestFullscreen({ navigationUI: 'hide' })
          .then(() => screen.orientation.lock('landscape'))
          .catch(() => {})
      },
      { once: true, capture: true },
    )
  }
  loading('正在接通监听设备', 0.56)
  await new Promise(requestAnimationFrame)
  game = new Game(o)
  if (__QA__) {
    window.qa = game
    window.wfePerf = { quickPerf, formatPerf }
  }
  game.place(game.s.pose)
  game.lab.update(0.017, 0, game)
  // Compile the reflection and grade passes before accepting input. Only
  // the diagnostic build has a mode for driving the simulation by hand.
  const simulation = __QA__ && params.get('logic') === '1'
  if (!simulation) {
    loading('正在冲印第一帧', 0.84)
    await new Promise(requestAnimationFrame)
    prepareNotice(game)
    if (o.engine.backend === 'webgpu') {
      o.prepareFast = async () => {
        if (o.fast || o.preparing) return
        o.preparing = true
        const device = o.engine.renderer.backend.device
        device.pushErrorScope('validation')
        let pass
        try {
          pass = new MobilePass(game)
          if (game.profile.direct) pass.render()
        } catch (error) {
          console.warn('Mobile renderer unavailable', error)
          pass?.dispose()
          pass = null
        }
        const issue = await device.popErrorScope()
        if (issue) {
          console.warn('Mobile renderer validation failed', issue.message)
          pass?.dispose()
        } else if (pass) {
          o.fast = pass
          o.engine.add({ dispose: () => pass.dispose() })
        }
      }
    }
    if (game.profile.direct) await o.prepareFast?.()
    if (!o.fast || !game.profile.direct) firstFrame(o, game.lab, game.body.root)
    const queue = o.engine.renderer.backend.device?.queue
    if (queue?.onSubmittedWorkDone) await queue.onSubmittedWorkDone()
  }
  const requested = station(new URLSearchParams(location.hash.slice(1)).get('demo'))
  if (requested) {
    game.ui.guideID = requested.id
    game.open('guide')
  }
  document.body.dataset.backend = o.engine.backend
  o.engine.onContext({
    lost: () => {
      game.checkpoint()
      loading('正在重新连接图形设备…')
      if (game.started && !game.top) game.open('pause')
    },
    restored: () => {
      game.ui.resize()
      ready()
    },
  })
  if (!simulation) o.engine.start()
  ready()
}
start().catch((e) => {
  console.error(e.stack || e)
  game?.ui.suspend()
  document.body.dataset.ready = 'error'
  boot = {
    kind: 'error',
    eyebrow: 'ECHO LAB   /   07',
    title: '启动中断',
    subtitle: '请使用支持 WebGL 2 的浏览器。\n' + e.message,
    items: [{ id: 'retry', label: '使用 WebGL 2 重试', icon: 'replay' }],
  }
  paintBoot()
})
