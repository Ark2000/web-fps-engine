// Optional integration check. Run after npm run build with CHROME_PATH
// set to a local Chromium executable. Requires no server or game assets.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p))

async function host(t, mobile = false) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: import.meta.dirname,
      contents: `
      import { Input, bodyCameraInput, CanvasSurface, GripInput, RailStroke, LinearTravel } from 'web-fps-engine'
      const canvas=document.querySelector('canvas')
      const input=new Input({
        target:canvas,touch:navigator.maxTouchPoints?{visual:false}:false,
        actions:{
          use:{keys:['KeyE'],pad:[0]},gripTrigger:{pad:[7]},
          grab:{mouse:[0],mouseUnlocked:true},walk:{keys:['KeyW']},
        }
      })
      const axis=new LinearTravel({metres:1,pixels:200,coast:0,follow:24})
      let stroke,release
      const grip=new GripInput(input,{
        start(source,e,centered) {
          if(!centered&&(e.clientX<250||e.clientX>550||e.clientY<110||e.clientY>270))return false
          stroke=new RailStroke(axis,{axisX:1,axisY:0},{source,stamp:e?.timeStamp})
          return true
        },
        move(x,y) { stroke.move(x,y) },
        end(cancel,stamp) {
          release=stroke.finish(cancel,stamp)
          stroke=null
        }
      })
      const surface=new CanvasSurface(canvas,e=>{
        if(['down','move','up','cancel'].includes(e.type)){
          grip.canvasButton(e.id,e.type,e.original)
          surface.suppressActivation(e.original.pointerId)
        }
      })
      surface.resize(800,400)
      surface.begin()
      surface.add({id:'use',label:'Use',left:590,top:285,width:70,height:80})
      surface.end()
      for(const phase of ['down','move','up','cancel']) {
        window.addEventListener('pointer'+phase,e=>{
          if(input.locked||!surface.pointer(phase,e))return
          if(phase==='down')canvas.setPointerCapture(e.pointerId)
          e.preventDefault()
          e.stopImmediatePropagation()
        },true)
      }
      canvas.addEventListener('click',e=>{if(e.clientY<70)input.lock()})
      const rates=bodyCameraInput(innerWidth,innerHeight)
      const look={dx:0,dy:0}, pan={dx:0,dy:0}, move={x:0,y:0}
      window.frame=({dt=1/60,gain=1,invert=false}={})=>{
        input.invertY=invert
        input.update(dt)
        input.move(move)
        input.lookRadians(look,rates,gain,undefined,pan)
        grip.padGrip(pan,rates.stick*gain)
        stroke?.advance(dt)
        const assist=input.pressed('use')||grip.pressed('use')
        if(assist&&!stroke)axis.toggle()
        axis.step(dt)
        const result={value:axis.value,target:axis.target,source:grip.source,
          dx:look.dx+pan.dx,dy:look.dy+pan.dy,walking:move.y,locked:input.locked,
          release,assist,duplicate:input.pressed('grab')}
        input.endFrame()
        grip.endFrame()
        return result
      }
      `,
    },
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'chrome113',
  })
  const browser = await chromium.launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 800, height: 400 }, hasTouch: mobile })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  t.after(() => assert.deepEqual(errors, []))
  await page.setContent(
    '<!doctype html><style>body{margin:0}canvas{width:800px;height:400px;touch-action:none}</style><canvas></canvas>',
  )
  await page.addScriptTag({ content: outputFiles[0].text })
  const frame = (options) => page.evaluate((o) => frame(o), options)
  return { page, frame }
}

function still(s) {
  assert.equal(Math.abs(s.dx) + Math.abs(s.dy), 0, 'physical input must not turn the camera')
  assert.equal(s.duplicate, false, 'a grip must not reach the compatibility mouse binding')
  assert.equal(s.assist, false, 'a drag must never activate assisted use')
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' vs ' + b)

test('trusted mouse and keyboard preserve the first and last samples and unclaimed drag look', async (t) => {
  const { page, frame } = await host(t)
  const m = page.mouse
  await m.move(300, 180)
  await m.down()
  await m.move(395, 180, { steps: 4 })
  await m.up()
  let s = await frame({ dt: 0.4 })
  still(s)
  assert.equal(s.release, 'drag')
  near(s.value, 0.475)
  await m.down()
  await frame({ dt: 0.65 })
  await m.up()
  s = await frame({ dt: 0.4 })
  still(s)
  assert.equal(s.release, 'hold')
  near(s.value, 0.475)
  await m.down()
  await m.move(345, 180)
  await frame({ dt: 0.08 })
  await m.move(326, 180)
  await m.up()
  s = await frame({ dt: 0.4 })
  still(s)
  near(s.value, 0.13)
  await page.keyboard.press('e')
  assert.equal((await frame({ dt: 2 })).value, 1)
  await m.move(75, 200)
  await m.down()
  await m.move(155, 210)
  await m.up()
  s = await frame()
  assert.ok(s.dx > 0 && s.dy > 0)
  assert.equal(s.source, null)
})

test('locked mouse keeps raw motion through an inverted high-sensitivity drag, then resumes aim', async (t) => {
  const { page, frame } = await host(t)
  const m = page.mouse
  await m.click(310, 50)
  await page.waitForFunction(() => document.pointerLockElement?.tagName === 'CANVAS', null, { timeout: 4000 })
  await m.move(400, 200)
  assert.equal((await frame()).locked, true)
  await m.down()
  await m.move(470, 160)
  let s = await frame({ gain: 3, invert: true })
  still(s)
  assert.equal(s.source, 'mouse')
  near(s.target, 0.35)
  await m.move(510, 205)
  await m.up()
  s = await frame({ dt: 0.4, gain: 3, invert: true })
  still(s)
  near(s.value, 0.55)
  await m.move(530, 215)
  assert.ok((await frame()).dx > 0)
  await m.down()
  await page.evaluate(() => document.exitPointerLock())
  await page.waitForFunction(() => !document.pointerLockElement)
  await m.up()
  assert.equal((await frame()).release, 'cancel')
})

test('native touch across a canvas button, moving thumbstick, cancellation and direct scene contact', async (t) => {
  const { page, frame } = await host(t, true)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, points = []) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1, radiusX: 4, radiusY: 4, force: 1 })),
    })
  await touch('touchStart', [
    [155, 225],
    [615, 319],
  ])
  await touch('touchMove', [
    [155, 140],
    [715, 310],
  ])
  let s = await frame({ dt: 0.4 })
  still(s)
  assert.equal(s.source, 'touch')
  assert.ok(s.walking > 0.7)
  near(s.value, 0.5)
  await touch('touchCancel')
  s = await frame()
  still(s)
  assert.equal(s.release, 'cancel')
  assert.equal(s.walking, 0)
  await touch('touchStart', [[410, 162]])
  await touch('touchMove', [[330, 158]])
  await touch('touchEnd')
  s = await frame({ dt: 0.4 })
  still(s)
  near(s.value, 0.1)
  assert.equal(s.release, 'drag')
  assert.equal(await page.locator('button,input,div').count(), 0)
})

test('simulated standard gamepad uses RT and stick independently of look gain, then awaits neutral', async (t) => {
  const { page, frame } = await host(t)
  await page.evaluate(() => {
    window.pad = {
      connected: true,
      axes: [0, 0, 1, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }
    pad.buttons[7].pressed = true
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  })
  const s = await frame({ dt: 0.1, gain: 2.8, invert: true })
  still(s)
  assert.equal(s.source, 'pad')
  near(s.target, 42.5 / 200)
  await page.evaluate(() => (pad.buttons[7].pressed = false))
  still(await frame())
  still(await frame())
  await page.evaluate(() => (pad.axes[2] = 0))
  still(await frame())
  await page.evaluate(() => (pad.axes[2] = 0.85))
  assert.ok((await frame()).dx > 0)
})
