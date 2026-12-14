/**
 * Atmosphere — zone-blended fog + ambient/hemisphere fill, lightning flashes, and a procedural TSL sky dome.
 * Everything is node-material based (no GLSL), so it runs natively on WebGPU and on the WebGL2 fallback.
 */
import * as THREE from 'three/webgpu'
import {
  Fn,
  clamp,
  dot,
  float,
  max,
  mix,
  mx_fractal_noise_float,
  normalize,
  positionLocal,
  pow,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl'

export interface AtmosphereTargets {
  fogColor?: THREE.ColorRepresentation
  fogDensity?: number
  fogNear?: number
  fogFar?: number
  ambientColor?: THREE.ColorRepresentation
  ambientIntensity?: number
  hemiSky?: THREE.ColorRepresentation
  hemiGround?: THREE.ColorRepresentation
  hemiIntensity?: number
}

export interface AtmosphereOptions extends AtmosphereTargets {
  /** Required with the `new Atmosphere(options)` form; omitted with `new Atmosphere(scene, options)`. */
  scene?: THREE.Scene
  fog?: 'exp2' | 'linear' | 'none'
  /** Create a HemisphereLight fill (default true). */
  hemisphere?: boolean
  /** Blend rate toward targets (1/s, default 2). `blendRate` is accepted as an alias. */
  smoothing?: number
  blendRate?: number
  /** Drive `scene.background` with the fog color while no sky dome is attached (default true). */
  background?: boolean
  /** Create and attach a sky dome (`true` = defaults). */
  sky?: SkyDomeOptions | boolean
  /** Aliases for the hemisphere colors. */
  ambientSky?: THREE.ColorRepresentation
  ambientGround?: THREE.ColorRepresentation
}

/** Shape of `SceneBuilder.blend` (structural, so lighting does not depend on scene). */
export interface ZoneBlendLike {
  ambientColor: THREE.Color
  ambientIntensity: number
  fogColor: THREE.Color
  fogDensity: number
}

export class Atmosphere {
  readonly scene: THREE.Scene
  readonly fog: THREE.FogExp2 | THREE.Fog | null
  readonly ambient: THREE.AmbientLight
  readonly hemi: THREE.HemisphereLight | null
  smoothing: number
  sky: SkyDome | null = null
  /** Current lightning flash level (0..). */
  flashLevel = 0

  private readonly target = {
    fogColor: new THREE.Color(),
    fogDensity: 0,
    fogNear: 1,
    fogFar: 60,
    ambientColor: new THREE.Color(),
    ambientIntensity: 0,
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiIntensity: 0,
  }
  private readonly baseAmbient = new THREE.Color()
  private readonly flashColor = new THREE.Color(0xb8c8ff)
  private flashDecay = 6
  private currentAmbientIntensity = 0
  private readonly setBackground: boolean

  constructor(o: AtmosphereOptions)
  constructor(scene: THREE.Scene, o?: AtmosphereOptions)
  constructor(a: THREE.Scene | AtmosphereOptions, b: AtmosphereOptions = {}) {
    const isScene = (a as THREE.Scene).isScene === true
    const o: AtmosphereOptions = isScene ? b : (a as AtmosphereOptions)
    const scene = isScene ? (a as THREE.Scene) : o.scene
    if (!scene) throw new Error('wfe: Atmosphere needs a scene')
    this.scene = scene
    this.smoothing = o.smoothing ?? o.blendRate ?? 2
    const mode = o.fog ?? 'exp2'
    const fogColor = new THREE.Color(o.fogColor ?? 0x0b0d10)
    this.fog =
      mode === 'exp2'
        ? new THREE.FogExp2(fogColor.getHex(), o.fogDensity ?? 0.035)
        : mode === 'linear'
          ? new THREE.Fog(fogColor.getHex(), o.fogNear ?? 1, o.fogFar ?? 60)
          : null
    this.scene.fog = this.fog
    this.ambient = new THREE.AmbientLight(o.ambientColor ?? 0x40464f, o.ambientIntensity ?? 0.3)
    this.ambient.name = 'atmosphere:ambient'
    this.scene.add(this.ambient)
    const hemiSky = o.hemiSky ?? o.ambientSky ?? 0x6b7a8f
    const hemiGround = o.hemiGround ?? o.ambientGround ?? 0x1a1612
    this.hemi = o.hemisphere === false ? null : new THREE.HemisphereLight(hemiSky, hemiGround, o.hemiIntensity ?? 0.25)
    if (this.hemi) {
      this.hemi.name = 'atmosphere:hemi'
      this.scene.add(this.hemi)
    }
    this.setBackground = o.background ?? true
    this.setTarget({
      fogColor,
      fogDensity: o.fogDensity ?? 0.035,
      fogNear: o.fogNear ?? 1,
      fogFar: o.fogFar ?? 60,
      ambientColor: o.ambientColor ?? 0x40464f,
      ambientIntensity: o.ambientIntensity ?? 0.3,
      hemiSky,
      hemiGround,
      hemiIntensity: o.hemiIntensity ?? 0.25,
    })
    this.snap()
    if (o.sky) this.attachSky(createSkyDome(o.sky === true ? {} : o.sky))
  }

  setTarget(t: AtmosphereTargets): void {
    const g = this.target
    if (t.fogColor !== undefined) g.fogColor.set(t.fogColor)
    if (t.fogDensity !== undefined) g.fogDensity = t.fogDensity
    if (t.fogNear !== undefined) g.fogNear = t.fogNear
    if (t.fogFar !== undefined) g.fogFar = t.fogFar
    if (t.ambientColor !== undefined) g.ambientColor.set(t.ambientColor)
    if (t.ambientIntensity !== undefined) g.ambientIntensity = t.ambientIntensity
    if (t.hemiSky !== undefined) g.hemiSky.set(t.hemiSky)
    if (t.hemiGround !== undefined) g.hemiGround.set(t.hemiGround)
    if (t.hemiIntensity !== undefined) g.hemiIntensity = t.hemiIntensity
  }

  /** Jump straight to the targets (level load, teleports). */
  snap(): void {
    this.step(1)
  }

  /**
   * Copy an already-blended zone state (e.g. `sceneBuilder.blend`, smoothed by SceneBuilder) into the targets and
   * current values, so the two smoothing stages don't stack.
   */
  applyZoneBlend(z: ZoneBlendLike): void {
    const g = this.target
    g.fogColor.copy(z.fogColor)
    g.fogDensity = z.fogDensity
    g.ambientColor.copy(z.ambientColor)
    g.ambientIntensity = z.ambientIntensity
    this.step(1)
  }

  /** Lightning / explosion flash; decays exponentially. Also drives the sky dome's flash uniform. */
  flash(amount = 1, decay = 6, color?: THREE.ColorRepresentation): void {
    this.flashLevel = Math.max(this.flashLevel, amount)
    this.flashDecay = decay
    if (color !== undefined) this.flashColor.set(color)
  }

  /** Alias of `flash(strength, 7.5)`. */
  flashLightning(strength = 1): void {
    this.flash(strength, 7.5)
  }

  attachSky(sky: SkyDome): this {
    this.sky = sky
    this.scene.add(sky.mesh)
    return this
  }

  /** Per frame. Pass the camera (or its world position) so the sky dome stays centered on the viewer. */
  update(dt: number, elapsed: number, camera?: THREE.Camera | THREE.Vector3): void {
    this.step(1 - Math.exp(-this.smoothing * Math.max(0, dt)))
    if (this.flashLevel > 1e-3) this.flashLevel *= Math.exp(-this.flashDecay * dt)
    else this.flashLevel = 0
    const f = this.flashLevel
    if (f > 0) this.ambient.color.lerp(this.flashColor, Math.min(1, f * 0.8))
    this.ambient.intensity = this.currentAmbientIntensity + f * 1.5
    if (this.sky) {
      this.sky.uniforms.flash.value = f
      this.sky.update(elapsed, camera)
    }
  }

  private step(k: number): void {
    const g = this.target
    if (this.fog) {
      this.fog.color.lerp(g.fogColor, k)
      if ((this.fog as THREE.FogExp2).isFogExp2) {
        const f = this.fog as THREE.FogExp2
        f.density += (g.fogDensity - f.density) * k
      } else {
        const f = this.fog as THREE.Fog
        f.near += (g.fogNear - f.near) * k
        f.far += (g.fogFar - f.far) * k
      }
      if (this.setBackground && !this.sky) {
        const bg = this.scene.background
        if (bg && (bg as THREE.Color).isColor) (bg as THREE.Color).copy(this.fog.color)
        else this.scene.background = this.fog.color.clone()
      }
    }
    this.baseAmbient.lerp(g.ambientColor, k)
    this.ambient.color.copy(this.baseAmbient)
    this.currentAmbientIntensity += (g.ambientIntensity - this.currentAmbientIntensity) * k
    this.ambient.intensity = this.currentAmbientIntensity
    if (this.hemi) {
      this.hemi.color.lerp(g.hemiSky, k)
      this.hemi.groundColor.lerp(g.hemiGround, k)
      this.hemi.intensity += (g.hemiIntensity - this.hemi.intensity) * k
    }
  }

  dispose(): void {
    this.ambient.removeFromParent()
    this.hemi?.removeFromParent()
    if (this.scene.fog === this.fog) this.scene.fog = null
    this.sky?.dispose()
  }
}

// ================================================================================================ Sky dome

export interface SkyDomeOptions {
  radius?: number
  zenith?: THREE.ColorRepresentation
  horizon?: THREE.ColorRepresentation
  ground?: THREE.ColorRepresentation
  /** Direction toward the sun/moon (normalized internally). */
  sunDirection?: THREE.Vector3Like
  sunColor?: THREE.ColorRepresentation
  /** Angular disc radius in degrees (default 1.6 — a large night moon). */
  sunSize?: number
  /** Glow halo strength around the disc (default 0.35). */
  sunGlow?: number
  cloudColor?: THREE.ColorRepresentation
  /** 0..1 coverage (default 0.45). */
  cloudCover?: number
  /** Cloud drift speed (default 0.012). */
  cloudSpeed?: number
  /** Cloud feature scale (default 1.6). */
  cloudScale?: number
  /** 0..1 storm darkening (default 0). */
  storm?: number
}

export interface SkyUniforms {
  zenith: { value: THREE.Color }
  horizon: { value: THREE.Color }
  ground: { value: THREE.Color }
  sunDirection: { value: THREE.Vector3 }
  sunColor: { value: THREE.Color }
  sunCos: { value: number }
  sunGlow: { value: number }
  cloudColor: { value: THREE.Color }
  cloudCover: { value: number }
  cloudSpeed: { value: number }
  cloudScale: { value: number }
  storm: { value: number }
  flash: { value: number }
  time: { value: number }
}

export interface SkyDome {
  mesh: THREE.Mesh
  material: THREE.MeshBasicNodeMaterial
  uniforms: SkyUniforms
  setStorm(v: number): void
  flash(v: number): void
  /** Advance cloud time and follow the camera (call each frame). */
  update(elapsed: number, camera?: THREE.Camera | THREE.Vector3): void
  dispose(): void
}

/** Alias kept for API compatibility. */
export type SkyDomeHandle = SkyDome

/**
 * Procedural sky: zenith/horizon/ground gradient, sun/moon disc + halo, wispy fBm clouds, storm darkening and a
 * lightning flash uniform — authored entirely in TSL on a `MeshBasicNodeMaterial`.
 */
export function createSkyDome(o: SkyDomeOptions = {}): SkyDome {
  const sunDir = new THREE.Vector3(o.sunDirection?.x ?? -0.35, o.sunDirection?.y ?? 0.42, o.sunDirection?.z ?? -0.8).normalize()
  const u = {
    zenith: uniform(new THREE.Color(o.zenith ?? 0x0a1020)),
    horizon: uniform(new THREE.Color(o.horizon ?? 0x2a3242)),
    ground: uniform(new THREE.Color(o.ground ?? 0x07080a)),
    sunDirection: uniform(sunDir),
    sunColor: uniform(new THREE.Color(o.sunColor ?? 0xdfe6ff)),
    sunCos: uniform(Math.cos(((o.sunSize ?? 1.6) * Math.PI) / 180)),
    sunGlow: uniform(o.sunGlow ?? 0.35),
    cloudColor: uniform(new THREE.Color(o.cloudColor ?? 0x3a4150)),
    cloudCover: uniform(o.cloudCover ?? 0.45),
    cloudSpeed: uniform(o.cloudSpeed ?? 0.012),
    cloudScale: uniform(o.cloudScale ?? 1.6),
    storm: uniform(o.storm ?? 0),
    flash: uniform(0),
    time: uniform(0),
  }

  const skyColor = Fn(() => {
    const dir = normalize(positionLocal)
    const h = dir.y
    // Gradient: horizon→zenith above, horizon→ground below (soft seam at the horizon line).
    const up = pow(clamp(h, 0, 1), 0.45)
    const sky = mix(u.horizon, u.zenith, up)
    const down = smoothstep(0.0, 0.12, h.negate())
    const base = mix(sky, u.ground, down)

    // Sun / moon disc + halo.
    const cosA = dot(dir, u.sunDirection)
    const disc = smoothstep(u.sunCos, mix(u.sunCos, float(1), 0.35), cosA)
    const halo = pow(max(cosA, 0), 48).mul(u.sunGlow).add(pow(max(cosA, 0), 6).mul(u.sunGlow.mul(0.15)))
    const sunVis = float(1).sub(u.storm.mul(0.85))
    let col = base.add(u.sunColor.mul(disc.add(halo)).mul(sunVis))

    // Clouds: project onto a virtual plane, drift, fBm.
    const horizonFade = smoothstep(0.02, 0.25, h)
    const plane = dir.xz.div(h.add(0.18)).mul(u.cloudScale)
    const drift = u.time.mul(u.cloudSpeed)
    const p = vec3(plane.x.add(drift), plane.y.add(drift.mul(0.37)), u.time.mul(0.004))
    const n = mx_fractal_noise_float(p, 5, 2.03, 0.52, 1).mul(0.5).add(0.5)
    const cover = mix(u.cloudCover, float(1), u.storm.mul(0.6))
    const clouds = smoothstep(float(1).sub(cover), float(1).sub(cover).add(0.35), n).mul(horizonFade)
    const lit = u.cloudColor.mul(float(1).add(u.flash.mul(3.5)))
    col = mix(col, lit, clouds.mul(0.85))

    // Storm darkening + lightning wash (brighter where clouds are).
    col = mix(col, col.mul(0.35), u.storm)
    col = col.add(vec3(0.55, 0.6, 0.75).mul(u.flash).mul(clouds.mul(0.7).add(0.2)).mul(smoothstep(-0.1, 0.2, h)))
    return col
  })

  const material = new THREE.MeshBasicNodeMaterial()
  material.side = THREE.BackSide
  material.depthWrite = false
  material.fog = false
  material.colorNode = skyColor()
  material.name = 'wfe:sky'

  const geo = new THREE.SphereGeometry(o.radius ?? 400, 48, 24)
  const mesh = new THREE.Mesh(geo, material)
  mesh.name = 'sky'
  mesh.frustumCulled = false
  mesh.renderOrder = -1000

  const uniforms = u as unknown as SkyUniforms
  return {
    mesh,
    material,
    uniforms,
    setStorm(v: number) {
      uniforms.storm.value = Math.max(0, Math.min(1, v))
    },
    flash(v: number) {
      uniforms.flash.value = Math.max(uniforms.flash.value, v)
    },
    update(elapsed: number, camera?: THREE.Camera | THREE.Vector3) {
      uniforms.time.value = elapsed
      if (!camera) return
      if ((camera as THREE.Vector3).isVector3) mesh.position.copy(camera as THREE.Vector3)
      else mesh.position.setFromMatrixPosition((camera as THREE.Camera).matrixWorld)
      mesh.updateMatrixWorld()
    },
    dispose() {
      mesh.removeFromParent()
      geo.dispose()
      material.dispose()
    },
  }
}
