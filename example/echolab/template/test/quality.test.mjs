import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanSettings } from '../src/state.js'
import { effects, qualityLabels, resolveQuality } from '../src/quality.js'

test('the four presets have the same effect switches on each platform', () => {
  assert.deepEqual(Object.keys(qualityLabels), ['low', 'medium', 'high', 'ultra'])
  for (const quality of Object.keys(qualityLabels)) {
    const s = cleanSettings({ quality })
    assert.equal(s.quality, quality)
    for (const platform of [{}, { mobile: true }, { native: true }]) {
      const p = resolveQuality(s, platform)
      for (const key of effects) assert.equal(p[key], ['high', 'ultra'].includes(quality))
    }
  }
})

test('individual changes survive a save and leave other effects untouched', () => {
  for (const key of effects) {
    const s = cleanSettings({ quality: 'medium', graphics: { [key]: true, scale: 0.85 } })
    const restored = cleanSettings(JSON.parse(JSON.stringify(s)))
    const p = resolveQuality(restored, { mobile: true })
    assert.equal(p.direct, false)
    assert.equal(p.scale, 0.85)
    assert.deepEqual(effects.filter((name) => p[name]), [key])
  }
  const s = cleanSettings({ graphics: { scale: 7, grain: -1, shadows: 1, beam: false } })
  assert.deepEqual(s.graphics, { beam: false })
})
