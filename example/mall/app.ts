import { unzlibSync } from 'fflate'
import { SceneRenderer } from '../../src/runtime/renderer'
import type { Mall } from './layout'
import { renderOptions, THRESHOLDS, type Profile } from './reference'
import { initSimulation } from './simulation'
import { compileMall } from './mall'
import print from './art/print.z'
import stock from './art/goods.z'

export { openDevice } from '../../src/runtime/device'
export { compileMall } from './mall'
export { PageWorker } from './streaming'
export { Replay, initSimulation, cameraInput } from './simulation'
export { Game, STILL } from './game'
export { Client, stepAgent } from './client'
export { Dashboard } from './dashboard'
export { SAMPLE_RATE, RouteAudio } from './audio'
export * from './reference'
export * from './benchmark'
export * from './thermal'

export async function prepare(device: GPUDevice, profile: Profile, format: GPUTextureFormat, occlusion = true) {
  const { tier } = THRESHOLDS[profile]
  const physics = initSimulation()
  const mall: Mall = compileMall(tier)
  const renderer = await SceneRenderer.create(device, mall.scene, renderOptions(profile, format, occlusion), {
    signs: unzlibSync(print),
    products: unzlibSync(stock),
  })
  await physics
  return { mall, renderer }
}
