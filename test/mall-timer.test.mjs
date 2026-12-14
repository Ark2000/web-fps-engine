import test from 'node:test'
import assert from 'node:assert/strict'
import { timerLeases } from '../example/mall/native/timer.mjs'
import { checkWebAdapter } from '../example/mall/browser.mjs'

function fakeTimer(initial) {
  const api = {
    calls: [],
    state: initial,
    begin: () => !!api.calls.push('begin'),
    end: () => !!api.calls.push('end'),
    read: () => (api.state ? new Uint32Array(api.state) : null),
    write: (s) => {
      api.state = [...s]
      api.calls.push(api.state)
      return true
    },
  }
  return api
}

test('Overlapping Windows hosts own one timer request and restore only their bit', () => {
  const api = fakeTimer([1, 5, 5])
  const acquire = timerLeases(api)
  const first = acquire()
  const second = acquire()
  assert.deepEqual(first.info, { requestedMs: 1, resolutionPolicy: 'honor' })
  assert.deepEqual(api.calls, ['begin', [1, 5, 1]])
  first.release()
  first.release()
  assert.deepEqual(api.calls, ['begin', [1, 5, 1]])
  api.state = [1, 4, 0] // An unrelated QoS override was cleared during the session.
  second.release()
  assert.deepEqual(api.calls, ['begin', [1, 5, 1], [1, 4, 4], 'end'])
  api.state = [1, 0, 0]
  acquire().release()
  assert.deepEqual(api.calls.slice(-4), ['begin', [1, 4, 0], [1, 0, 0], 'end'])
})

test('Older Windows and existing timer overrides require no policy writes', () => {
  for (const state of [null, [1, 4, 0]]) {
    const api = fakeTimer(state)
    const lease = timerLeases(api)()
    assert.equal(lease.info.resolutionPolicy, state ? 'honor' : 'system')
    lease.release()
    assert.deepEqual(api.calls, ['begin', 'end'])
  }
})

test('Timer ownership is balanced when a host API fails', () => {
  const api = fakeTimer([1, 0, 0])
  const acquire = timerLeases(api)
  const read = api.read
  api.read = () => { throw new Error('unavailable') }
  assert.throws(acquire, /unavailable/)
  api.read = read
  const lease = acquire()
  api.write = () => false
  assert.throws(lease.release, /restore/)
  assert.deepEqual(api.calls, ['begin', 'end', 'begin', [1, 4, 0], 'end'])
  const fallback = acquire()
  fallback.release()
  api.begin = () => false
  assert.throws(acquire, /timeBeginPeriod/)
})

test('Parity and benchmark reject an unexpected browser GPU on hybrid laptops', () => {
  const caps = { vendor: 'nvidia', device: '', architecture: 'blackwell' }
  checkWebAdapter(caps, 'NVIDIA')
  assert.throws(() => checkWebAdapter({ vendor: 'intel' }, 'nvidia'), /selected intel/)
})
