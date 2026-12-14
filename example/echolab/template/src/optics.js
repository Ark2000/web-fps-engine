import { integrateBeam } from './beam-air.js'
import * as T from 'three/webgpu'
import { Fn, vec3, vec4, float, uniform, dot, length, mix, clamp, sin, smoothstep, max, pow } from 'three/tsl'
import {
  DEFAULT_TIERS,
  Engine,
  RenderPipeline,
  acesFilm,
  wfeOpticalGrade,
  linearToSrgb,
  filmGrain,
} from 'web-fps-engine'
import { attachExposure, laboratoryBloom, laboratoryExposure } from './exposure.js'

export async function createOptics(canvas, forcedGL = false) {
  const mobile = /Android/i.test(navigator.userAgent)
  const tiers = mobile
    ? {
        low: { ...DEFAULT_TIERS.low, dpr: 4, maxPixels: 2592000 },
        high: { ...DEFAULT_TIERS.high, dpr: 4, maxPixels: 2592000 },
      }
    : undefined
  const engine = await Engine.create({
    canvas,
    tiers,
    tier: mobile ? 'low' : undefined,
    forceWebGL: forcedGL,
    maxDt: 0.1,
    pauseOnHidden: true,
  })
  const renderer = engine.renderer
  // Construct the reflection and shadow resources at full quality once. The
  // direct pass skips those resources, so changing profiles never strips maps.
  const quality = mobile ? 'high' : engine.tier.name
  renderer.shadowMap.enabled = true
  if (quality === 'low') renderer.shadowMap.type = T.BasicShadowMap
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(63, innerWidth / innerHeight, 0.028, 49)
  scene.add(camera)
  const fx = {
    night: uniform(0),
    stress: uniform(0),
    memory: uniform(0),
    pulse: uniform(0),
    film: uniform(0.88),
    lens: uniform(0),
    radial: uniform(new T.Vector2(1, 1)),
    beam: uniform(0),
    aberration: uniform(1),
    origin: uniform(new T.Vector3()),
    axis: uniform(new T.Vector3(0, 0, -1)),
    extent: uniform(new T.Vector2(1, 1)),
  }
  function cameraLight(rig) {
    adaptation.sync()
    const spot = rig.spot
    fx.radial.value.set(camera.aspect, 1).normalize().multiplyScalar(2)
    fx.beam.value = beamEnabled ? spot.intensity / rig.intensity : 0
    if (fx.beam.value <= 0.001) return
    spot.getWorldPosition(fx.origin.value)
    camera.worldToLocal(fx.origin.value)
    spot.target.getWorldPosition(fx.axis.value)
    camera.worldToLocal(fx.axis.value)
    fx.axis.value.sub(fx.origin.value).normalize()
    const height = 2 * Math.tan((camera.fov * Math.PI) / 360)
    fx.extent.value.set(camera.aspect * height, height)
  }
  // Post curve is applied to the HDR signal before display conversion. Grain
  // is added in display space so a dark wall never turns into bright dust.
  const gradeNode = (ctx) =>
    Fn(() => {
      const { color, bloomStrength, aoStrength, exposure, time, uv } = ctx
      const sensorXY = uv.sub(0.5)
      const radius = sensorXY.mul(fx.radial)
      // Keep the middle and corners fixed. Sample every world-space layer
      // at the same coordinate. Sensor grain and recording marks stay flat.
      const scale = float(1).sub(float(1).sub(dot(radius, radius)).mul(fx.lens).mul(0.048))
      const center = sensorXY.mul(scale)
      const source = center.add(0.5)
      const sample = ctx.sampleAt(source)
      const dist = length(sensorXY)
      const edge = smoothstep(0.25, 0.7, dist)
      const aberration = edge.mul(fx.stress.mul(0.0038).add(fx.film.mul(0.00112)))
      const shift = center.mul(aberration).mul(fx.aberration)
      const rgb = vec3(color.sample(source.add(shift)).r, sample.color.g, color.sample(source.sub(shift)).b)
      const scatter = integrateBeam(center, sample.viewDistance, fx, camera, time)
      const lit = rgb
        .mul(mix(float(1), sample.ao, aoStrength))
        .add(sample.bloom.rgb.mul(bloomStrength))
        .add(vec3(1, 0.856, 0.63).mul(scatter))
        .mul(exposure)
      const mapped = acesFilm(lit)
      const vig = float(1).sub(
        edge.mul(ctx.vignetteStrength.add(fx.stress.mul(0.39)).add(fx.pulse.mul(0.14))),
      )
      const cool = wfeOpticalGrade(mapped, ctx.warmth, ctx.contrast)
      const l = dot(cool, vec3(0.24, 0.68, 0.08))
      const warm = mix(cool, vec3(1.11, 0.862, 0.557).mul(l).add(0.033), fx.memory)
      const sensor = pow(max(dot(lit, vec3(0.226, 0.692, 0.082)), float(0.0001)), float(0.465)).mul(1.38)
      const green = vec3(0.397, 1, 0.493)
        .mul(sensor)
        .add(vec3(0.002, 0.021, 0.004))
      const image = mix(warm, green, fx.night).mul(vig)
      const grain = filmGrain(uv, time, ctx.grainStrength.add(fx.night.mul(0.096)).add(fx.stress.mul(0.061)))
      const bands = sin(uv.y.mul(1734).add(time.mul(7))).mul(fx.film.mul(0.005).add(fx.night.mul(0.011)))
      const out = linearToSrgb(image).add(grain).add(bands)
      return vec4(clamp(out, 0, 1), 1)
    })()
  const pipeline = new RenderPipeline(engine, {
    scene,
    camera,
    gradeNode,
    bloom: laboratoryBloom,
    autoExposure: laboratoryExposure,
    ao: engine.caps.software
      ? false
      : { radius: 0.52, thickness: 0.458, samples: 8, scale: 1.05, resolutionScale: 0.5 },
    exposure: 1.14,
    grain: 0.032,
    vignette: 0.43,
    contrast: 0.104,
    warmth: 0.25,
    dynamicResolution: false,
  })
  const adaptation = attachExposure(engine, pipeline)
  let beamEnabled = true
  const bumps = new Map()
  let shadowState = true
  function settings(s) {
    const tier = s.direct ? 'low' : 'high'
    if (mobile && engine.tier.name !== tier) {
      engine.setTier(tier)
      pipeline.onTier(engine.tier)
    }
    pipeline.setUserScale(s.scale)
    beamEnabled = s.beam
    fx.aberration.value = Number(s.aberration)
    pipeline.uniforms.aoStrength.value = s.ao && !engine.caps.software && engine.tier.ao !== 'off' ? 1 : 0
    if (shadowState !== s.shadows || (!s.bump && !bumps.size) || (s.bump && bumps.size)) {
      renderer.shadowMap.enabled = s.shadows
      scene.traverse((node) => {
        const mat = node.material
        if (!mat || Array.isArray(mat)) return
        if (shadowState !== s.shadows) mat.needsUpdate = true
        if (mat.bumpMap && !s.bump && !bumps.has(mat)) {
          bumps.set(mat, mat.bumpScale)
          mat.bumpScale = 0
        }
      })
      shadowState = s.shadows
      if (s.bump) {
        for (const [mat, gain] of bumps) mat.bumpScale = gain
        bumps.clear()
      }
    }
    pipeline.uniforms.grainStrength.value = s.grain * 0.062
    adaptation.settings(s)
    pipeline.uniforms.vignetteStrength.value = s.vignette
    fx.film.value = s.film ? 1 : 0
  }
  return { mobile, engine, pipeline, scene, camera, fx, quality, settings, cameraLight }
}
