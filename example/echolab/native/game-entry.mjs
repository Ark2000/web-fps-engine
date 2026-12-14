import * as T from 'three/webgpu'
import { AutoExposure } from 'web-fps-engine'
import { mediaReady } from '../template/src/art.js'
import { interfaceReady } from '../template/src/ui/theme.js'
import { Game } from '../template/src/game.js'
import { laboratoryExposure, laboratoryBloom } from '../template/src/exposure.js'
import { aperture } from '../template/src/room-light.js'
import { fixtures } from '../template/src/view.js'
export { drawText, PerformanceMeter } from 'web-fps-engine/ui'
export { theme } from '../template/src/ui/theme.js'
export { STATIONS } from '../template/src/guide.js'
export { aperture, fixtures, laboratoryBloom }
export { MeshoptSimplifier } from 'meshoptimizer/simplifier'
export { Vector3, Vector4, Matrix4, Matrix3, Frustum, Sphere, PerspectiveCamera, WebGPUCoordinateSystem } from 'three/webgpu'

// Feed the same simulation, asset constructors, UI, inventory, controller,
// save store, audio graph and camera as the portable edition to the GPU host.
export async function createLab(platform) {
  await Promise.all([mediaReady,interfaceReady])
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(63, innerWidth / innerHeight, .028,49)
  scene.add(camera)
  const fx = Object.fromEntries(['night','stress','memory','pulse','lens'].map(k=>[k,{value:0}]))
  const exposure = new AutoExposure(laboratoryExposure)
  const pipeline = {
    autoExposure:exposure,
    renderWidth:innerWidth,renderHeight:innerHeight,
    resize(w,h) { this.renderWidth=w; this.renderHeight=h; camera.aspect=w/h; camera.updateProjectionMatrix() },
  }
  const engine = {
    canvas:platform.scene,backend:platform.backend||'d3d12',
    renderer:{native:true},
    add(system){ this.system=system },
  }
  const o = { scene,camera,fx,quality:'high',engine,pipeline,
    native:platform,mobile:platform.backend==='vulkan',
    settings(s) { platform.stats=s.showPerformance; exposure.setEnabled(s.autoExposure); exposure.setReducedFlash(s.reducedFlash) },
  }
  const g=new Game(o)
  // Synthesis on the frame that first plays a preset can take 30 ms for
  // a single long ambience sample. Prepare just the game's presets when
  // the audio context opens, using its actual hardware sample rate.
  g.sound.preloadPresets=[
    'distant_groan','footstep_metal','footstep_wood','footstep_tile','footstep_concrete',
    'door_metal_open','door_metal_slam','door_wood_creak','spark_arc',
    'ui_interact','ui_keypad','ui_locked','ui_pickup','ui_switch',
  ]
  platform.toggleStats=()=>{
    g.settings.showPerformance=!platform.stats
    g.applySettings()
    g.ui.refresh()
  }
  // Relative mode is synchronous in SDL. Keep the shared input's event
  // state machine while allowing a fast return from local inventory.
  g.input.lock=async()=>{
    if(!o.mobile&&!platform.doc.hidden)platform.setLock(true)
    return g.input.locked
  }
  g.place(g.s.pose)
  g.lab.update(1/60,0,g)
  g.ui.resume()
  return g
}
