import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import { FlashlightRig, ViewModel } from 'web-fps-engine'
import { LampMix, STOW, frameTool } from '../src/carry.js'

test('lamp changes preserve light across frame rates and reach the selected source', () => {
  for (const hz of [30, 60, 120]) {
    const mix = new LampMix()
    mix.update(0, 'torch')
    for (const [index, id] of [
      [1, 'lantern'],
      [2, 'lighter'],
      [0, 'torch'],
    ]) {
      let previous = 0
      for (let frame = 0; frame < hz * 0.5; frame++) {
        const v = mix.update(1 / hz, id)
        assert.ok(Math.abs(v.x + v.y + v.z - 1) < 1e-6)
        const current = v.getComponent(index)
        assert.ok(current > 0 && current >= previous && current - previous < 0.2)
        previous = current
      }
      assert.equal(previous, 1)
    }
  }
})

test('rapid reselect, scope, stow and reset discard the previous destination', () => {
  const mix = new LampMix()
  mix.update(0, 'torch')
  for (const id of ['lantern', 'lighter', 'torch']) {
    const before = mix.level.clone()
    assert.deepEqual(mix.update(0, id), before)
    mix.update(0.05, id)
  }
  assert.deepEqual(mix.update(0.3, 'torch').toArray(), [1, 0, 0])
  for (const off of ['scope', 'none']) {
    mix.update(0.08, 'lantern')
    assert.equal(mix.update(0.15, off).lengthSq(), 0)
  }
  mix.update(0.05, 'lighter')
  mix.reset()
  assert.equal(mix.level.lengthSq(), 0)
  assert.deepEqual(mix.update(0, 'lantern').toArray(), [0, 1, 0])
})

test('at 41 degrees the converged torch rim clears the edge before a swap in either direction', () => {
  for (const aspect of [9 / 21, 16 / 9]) {
    const camera = new PerspectiveCamera(41, aspect, 0.028, 49)
    const lamp = new FlashlightRig({ camera, sway: 0 })
    const held = new ViewModel({ offset: new Vector3() })
    const space = { beam: 1.3, scale: 1 }
    function height(low) {
      held.lower.reset(low)
      held.update(0)
      frameTool(held.pivot, 'torch', camera, 0, 0, low, space)
      const origin = held.pivot.position
      lamp.update(1 / 60, 0, 0, origin, space.beam)
      let top = -Infinity
      for (let i = 0; i < 32; i++) {
        const a = (i * Math.PI) / 16
        const p = new Vector3(0.045 * Math.sin(a), 0.045 * Math.cos(a), -0.162)
        p.applyQuaternion(lamp.object.quaternion).add(origin).project(camera)
        top = Math.max(top, (1 + p.y) / 2)
      }
      return top
    }
    assert.ok(height(0) > 0.2)
    assert.ok(height(STOW) <= 0)
    assert.ok(height(STOW - 0.12) > 0 && height(STOW - 0.12) < 0.07)
    lamp.dispose()
  }
})
