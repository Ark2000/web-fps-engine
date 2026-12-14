import { clamp } from '../../core/rng'
import type { NavGraph, NavNode } from './NavGraph'

export type StalkerState = 'idle' | 'patrol' | 'investigate' | 'search' | 'chase' | 'retreat'

export interface StalkerTune {
  patrolSpeed?: number
  searchSpeed?: number
  chaseSpeed?: number
  loseSightSec?: number
  searchSec?: number
}

/**
 * Lightweight, DOM-free stalker AI skeleton & pacing director.
 * Games supply their own visual body, audio cues, and custom states on top.
 */
export class StalkerAI {
  readonly graph: NavGraph
  readonly tune: Required<StalkerTune>
  state: StalkerState = 'idle'
  readonly pos = { x: 0, y: 0, z: 0 }
  yaw = 0
  readonly memory = { x: 0, y: 0, z: 0, valid: false }
  stateTime = 0
  private readonly path: NavNode[] = []
  private pathIndex = 0

  constructor(graph: NavGraph, tune: StalkerTune = {}) {
    this.graph = graph
    this.tune = {
      patrolSpeed: tune.patrolSpeed ?? 1.6,
      searchSpeed: tune.searchSpeed ?? 2.1,
      chaseSpeed: tune.chaseSpeed ?? 3.6,
      loseSightSec: tune.loseSightSec ?? 3.5,
      searchSec: tune.searchSec ?? 12,
    }
  }

  transition(next: StalkerState): void {
    if (this.state === next) return
    this.state = next
    this.stateTime = 0
  }

  setTarget(x: number, y: number, z: number, allow?: (n: NavNode) => boolean): void {
    this.memory.x = x
    this.memory.y = y
    this.memory.z = z
    this.memory.valid = true
    this.graph.route(this.pos, this.memory, allow, this.path)
    this.pathIndex = 0
  }

  stepAlongPath(dt: number, speed: number): boolean {
    if (this.pathIndex >= this.path.length) return true
    const goal = this.path[this.pathIndex]
    const dx = goal.x - this.pos.x
    const dz = goal.z - this.pos.z
    const d = Math.hypot(dx, dz)
    if (d < 0.15) {
      this.pos.y = goal.y
      this.pathIndex++
      return this.pathIndex >= this.path.length
    }
    const step = Math.min(speed * dt, d)
    this.pos.x += (dx / d) * step
    this.pos.z += (dz / d) * step
    this.pos.y += (goal.y - this.pos.y) * clamp(dt * 8)
    const desired = Math.atan2(dx, dz)
    const diff = Math.atan2(Math.sin(desired - this.yaw), Math.cos(desired - this.yaw))
    this.yaw += diff * clamp(dt * 6)
    return false
  }
}

export class Director {
  tension = 0
  heat = 0
  truce = 0

  update(dt: number, pressure: number, coolRate = 0.08): void {
    this.truce = Math.max(0, this.truce - dt)
    this.tension = clamp(this.tension + (pressure - coolRate) * dt)
    this.heat = clamp(this.heat - dt * 0.04)
  }

  addHeat(amount: number): void {
    this.heat = clamp(this.heat + amount)
  }

  startTruce(seconds: number): void {
    this.truce = Math.max(this.truce, seconds)
    this.tension *= 0.35
  }
}
