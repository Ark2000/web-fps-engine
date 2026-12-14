const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { unzipSync } = require('../template/node_modules/fflate')
const apk = unzipSync(fs.readFileSync(path.join(__dirname, '../../../tmp/EchoLab-Native.apk')))

test('APK starts the standalone Activity without browser components or networking', () => {
  const manifest = Buffer.from(apk['AndroidManifest.xml']).toString('utf16le')
  assert.match(manifest, /dev\.wfe\.LabActivity/)
  assert.doesNotMatch(manifest, /android\.permission\.INTERNET|ChromeActivity|GameActivity/)
  const dex = Buffer.from(apk['classes.dex']).toString('latin1')
  assert.doesNotMatch(dex, /Landroid\/webkit\/WebView|android.intent.action.VIEW|com.android.chrome/)
  assert.match(dex, /Landroid\/view\/SurfaceView/)
  assert.ok(!Object.keys(apk).some((file) => /\.html?$/.test(file)))
})

test('arm64 runtime, shared game, Vulkan shaders and audio are packaged', () => {
  for (const name of ['echo', 'canvas', 'node', 'c++_shared']) {
    const elf = Buffer.from(apk['lib/arm64-v8a/lib' + name + '.so'])
    assert.equal(elf.readUInt16LE(18), 183)
    if (name === 'echo') {
      for (const symbol of ['vkCreateAndroidSurfaceKHR', 'vkQueuePresentKHR', 'AAudioStream_requestStart'])
        assert.ok(elf.includes(symbol))
    }
  }
  for (const shader of [
    'quad.vert',
    'quad.frag',
    'world.vert',
    'world.frag',
    'opaque.frag',
    'fast-quad.frag',
    'fast-world.frag',
  ])
    assert.equal(Buffer.from(apk['assets/app/' + shader + '.spv']).readUInt32LE(), 0x07230203)
  for (const file of ['lab.mjs', 'game.cjs', 'canvas.cjs'])
    assert.ok(apk['assets/app/' + file].length > 10000)
})

test('touches keep their pointer identities across Android capture and release', () => {
  const { Endpoint, route } = require('../native/events.mjs')
  const root = new Endpoint(),
    scene = new Endpoint(),
    chain = [root, scene],
    ids = []
  root.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerId === 2) e.stopImmediatePropagation()
    },
    true,
  )
  scene.addEventListener('pointerdown', (e) => ids.push(e.pointerId))
  for (const pointerId of [1, 2, 3]) route(chain, 'pointerdown', { pointerId, pointerType: 'touch' })
  assert.deepEqual(ids, [1, 3])
})
