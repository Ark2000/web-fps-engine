// Dawn's Node binding polls pending maps on a 1 ms timeout after its first
// immediate callback. A hidden, silent Win11 process can otherwise be batched
// at 15.6 ms even after timeBeginPeriod. Only claim the timer policy bit.
// https://learn.microsoft.com/windows/win32/api/processthreadsapi/nf-processthreadsapi-setprocessinformation
const POWER_THROTTLING = 4
const IGNORE_TIMER_RESOLUTION = 0x4
const PERIOD_MS = 1

export function windowsTimerApi(ffi) {
  const kernel = ffi.load('kernel32.dll')
  const timers = ffi.load('winmm.dll')
  const self = kernel.func('__stdcall', 'GetCurrentProcess', 'void *', [])()
  const signature = ['void *', 'int', 'void *', 'uint32']
  const get = kernel.func('__stdcall', 'GetProcessInformation', 'int', signature)
  const set = kernel.func('__stdcall', 'SetProcessInformation', 'int', signature)
  const begin = timers.func('__stdcall', 'timeBeginPeriod', 'uint32', ['uint32'])
  const end = timers.func('__stdcall', 'timeEndPeriod', 'uint32', ['uint32'])
  return {
    read() {
      const state = new Uint32Array([1, 0, 0])
      return get(self, POWER_THROTTLING, state, state.byteLength) ? state : null
    },
    write(state) {
      return !!set(self, POWER_THROTTLING, state, state.byteLength)
    },
    begin: () => begin(PERIOD_MS) === 0,
    end: () => end(PERIOD_MS) === 0,
  }
}

// Share one matched WinMM request between overlapping sessions in this host.
// Preserve any unrelated power policy (including EcoQoS) at both transitions.
export function timerLeases(api) {
  let users = 0, original = null, info
  const bit = IGNORE_TIMER_RESOLUTION
  const withPolicy = (current, source) => new Uint32Array([
    current[0],
    (current[1] & ~bit) | (source[1] & bit),
    (current[2] & ~bit) | (source[2] & bit),
  ])
  return () => {
    if (!users) {
      if (!api.begin()) throw new Error('Windows rejected timeBeginPeriod(1)')
      try {
        const state = api.read()
        let policy = 'system'
        // Older Windows versions support the period request but not this policy.
        if (state) {
          const honored = (state[1] & bit) && !(state[2] & bit)
          if (honored) policy = 'honor'
          else if (api.write(withPolicy(state, [1, bit, 0]))) {
            original = state
            policy = 'honor'
          }
        }
        info = Object.freeze({ requestedMs: PERIOD_MS, resolutionPolicy: policy })
      } catch (error) {
        api.end()
        throw error
      }
    }
    users++
    let used = false
    return {
      info,
      release() {
        if (used) return
        used = true
        if (--users) return
        const saved = original
        original = null
        try {
          if (saved && !api.write(withPolicy(api.read() ?? saved, saved)))
            throw new Error('Could not restore the Windows timer resolution policy')
        } finally {
          if (!api.end()) throw new Error('Windows rejected timeEndPeriod(1)')
        }
      },
    }
  }
}

let leases
export async function acquireFrameTimer() {
  if (process.platform !== 'win32') return { release() {} }
  const { default: ffi } = await import('koffi')
  leases ??= timerLeases(windowsTimerApi(ffi))
  return leases()
}
