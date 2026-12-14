import { fixtures } from './view.js'

// Keep the laboratory dark even after adaptation. These gains multiply the
// player's calibrated exposure independently of the chosen lighting tool.
export const laboratoryExposure = {
  key: 0.03,
  response: 0.48,
  centerWeight: 0.22,
  minMultiplier: 0.62,
  maxMultiplier: 3.45,
  darkHalfLife: 1.45,
  brightHalfLife: 0.27,
  highlightLimit: 0.46,
  deadBand: 0.055,
  foregroundDistance: 0.82,
  meterHz: 10,
}

export const laboratoryBloom = {
  mode: 'fast',
  exposureAware: true,
  threshold: 0.72,
  smoothWidth: 0.4,
  strength: 0.195,
  radius: 0.6,
  levels: 3,
  resolutionScale: 0.25,
}

export function attachExposure(engine, pipeline) {
  const ae = pipeline.autoExposure
  let blurred = false
  let lost = false
  let suspended
  function sync() {
    const state = document.body.dataset.state
    const overlay = state && state !== 'play' && !fixtures.has(state)
    const paused = !!(overlay || blurred || lost || document.hidden || engine.canvas.hasAttribute('aria-busy'))
    if (suspended === paused) return
    suspended = paused
    ae.setPaused(paused)
  }
  const blur = () => {
    blurred = true
    sync()
  }
  const focus = () => {
    blurred = false
    sync()
  }
  const unbind = engine.onContext({
    lost() {
      lost = true
      sync()
    },
    restored() {
      lost = false
      sync()
    },
  })
  // The existing menu and camera surfaces publish state changes even on frames
  // where the world is not drawn. Invalidate queued measurements immediately.
  const observer = new MutationObserver(sync)
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-state'] })
  observer.observe(engine.canvas, { attributes: true, attributeFilter: ['aria-busy'] })
  window.addEventListener('blur', blur)
  window.addEventListener('focus', focus)
  document.addEventListener('visibilitychange', sync)
  engine.add({
    dispose() {
      observer.disconnect()
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', focus)
      document.removeEventListener('visibilitychange', sync)
      unbind()
      pipeline.dispose()
    },
  })
  sync()
  return {
    sync,
    settings(s) {
      ae.setEnabled(s.autoExposure !== false)
      ae.setReducedFlash(!!s.reducedFlash)
      pipeline.uniforms.exposure.value = 1.14 * s.brightness
      pipeline.uniforms.bloomStrength.value =
        s.bloom === false ? 0 : laboratoryBloom.strength * (s.reducedFlash ? 0.56 : 1)
    },
  }
}
