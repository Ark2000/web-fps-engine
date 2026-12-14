import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanSettings, DEFAULT_SETTINGS, stores } from '../src/state.js'
import { activate } from '../src/ui/commands.js'

test('legacy preferences gain both optics switches and keep compensation and reduced flash', () => {
  const legacy = { brightness: 1.35, reducedFlash: true, film: false }
  assert.deepEqual(cleanSettings(legacy), { ...DEFAULT_SETTINGS, ...legacy, autoExposure: true, bloom: true })
  for (const value of [undefined, null, 0, 1, 'false', 'true', {}, []]) {
    assert.equal(cleanSettings({ autoExposure: value, bloom: false }).autoExposure, true)
    assert.equal(cleanSettings({ autoExposure: false, bloom: value }).bloom, true)
  }
})

test('preferences keep each optics combination on reopen and reset through the menu command', () => {
  const data = new Map()
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  }
  const preferences = () => stores('test.optics', storage).settings
  const reopen = () => cleanSettings(preferences().load())
  assert.deepEqual(reopen(), DEFAULT_SETTINGS)
  for (const autoExposure of [true, false]) {
    for (const bloom of [true, false]) {
      const settings = { ...DEFAULT_SETTINGS, autoExposure, bloom, brightness: 0.85, reducedFlash: true }
      preferences().save(settings)
      assert.deepEqual(reopen(), settings)
    }
  }
  const g = {
    settings: reopen(),
    applySettings() {
      preferences().save(this.settings)
    },
    say() {},
  }
  activate({ g, stage: {}, refresh() {} }, 'defaults')
  assert.deepEqual(reopen(), DEFAULT_SETTINGS)
  assert.equal(g.settings.autoExposure, true)
  assert.equal(g.settings.bloom, true)
})
