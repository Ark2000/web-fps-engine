/**
 * InteractionSystem — Source `+use`: crosshair target detection over `SpatialWorld` interactables, prompt labels,
 * locked/key checks against `Inventory`, hold-to-use progress, Entity I/O outputs and feedback callbacks.
 *
 * Outputs fired on the `EntityBus` (source = interactable id, caller = 'player'):
 *   OnUse, OnUseLocked, OnHoverStart, OnHoverEnd, OnHoldStart, OnHoldCancel
 * Inputs registered: Enable, Disable, Lock, Unlock, SetPrompt
 */
import { MASK_SIGHT, type Interactable, type SpatialWorld, type Vec3Like } from '../world/SpatialWorld'
import type { EntityBus } from '../scene/EntityBus'
import type { Inventory } from './Inventory'

export type DenyReason = 'locked' | 'missing_item' | 'cooldown'

export interface InteractableSpec {
  id: string
  x: number
  y: number
  z: number
  /** Pick radius (default 0.25). */
  r?: number
  /** Max use distance (default 2). */
  range?: number
  prompt?: string
  /** Prompt while locked / missing the required item. */
  lockedPrompt?: string
  /** Seconds to hold `+use` (0 = instant, default). */
  holdTime?: number
  locked?: boolean
  /** Item id required to use (keycards, fuses…). */
  requiresItem?: string
  /** Remove the required item on successful use (default false). */
  consumeItem?: boolean
  /** Unlock permanently once used with the required item (default true). */
  unlockWithItem?: boolean
  /** Disable after first successful use. */
  once?: boolean
  enabled?: boolean
  /** Score penalty in picking (prefer other targets). */
  penalty?: number
  /** Register with the bus (default true when a bus exists). */
  entity?: boolean
  onUse?: (t: InteractionTarget) => void
  meta?: unknown
}

export interface InteractionTarget {
  id: string
  spec: InteractableSpec
  use: Interactable
  prompt: string
  lockedPrompt: string
  holdTime: number
  locked: boolean
  uses: number
}

export interface InteractionSystemOptions {
  world: SpatialWorld
  bus?: EntityBus
  inventory?: Inventory
  /** Seconds between uses (default 0.25). */
  cooldown?: number
  /** LOS mask for picking (default MASK_SIGHT; 0 disables). */
  losMask?: number
  onHover?: (t: InteractionTarget | null, prev: InteractionTarget | null) => void
  onUse?: (t: InteractionTarget) => void
  onDenied?: (t: InteractionTarget, reason: DenyReason) => void
  onProgress?: (t: InteractionTarget, progress: number) => void
}

export class InteractionSystem {
  readonly world: SpatialWorld
  readonly bus: EntityBus | null
  inventory: Inventory | null
  readonly targets = new Map<string, InteractionTarget>()
  cooldown: number
  losMask: number
  onHover: InteractionSystemOptions['onHover']
  onUse: InteractionSystemOptions['onUse']
  onDenied: InteractionSystemOptions['onDenied']
  onProgress: InteractionSystemOptions['onProgress']

  /** Target under the crosshair. */
  hovered: InteractionTarget | null = null
  /** Hold-to-use progress 0..1 (0 when idle). */
  progress = 0
  private holding: InteractionTarget | null = null
  private wasDown = false
  private cool = 0
  private readonly filter = (u: Interactable): boolean => this.targets.has(u.id)

  constructor(o: InteractionSystemOptions) {
    this.world = o.world
    this.bus = o.bus ?? null
    this.inventory = o.inventory ?? null
    this.cooldown = o.cooldown ?? 0.25
    this.losMask = o.losMask ?? MASK_SIGHT
    this.onHover = o.onHover
    this.onUse = o.onUse
    this.onDenied = o.onDenied
    this.onProgress = o.onProgress
  }

  add(spec: InteractableSpec): InteractionTarget {
    const existing = this.world.useById.get(spec.id)
    const use =
      existing ??
      this.world.addUse({
        id: spec.id,
        x: spec.x,
        y: spec.y,
        z: spec.z,
        r: spec.r ?? 0.25,
        range: spec.range ?? 2,
        enabled: spec.enabled ?? true,
        penalty: spec.penalty,
        meta: spec.meta,
      })
    if (existing) {
      existing.x = spec.x
      existing.y = spec.y
      existing.z = spec.z
      existing.enabled = spec.enabled ?? true
    }
    const t: InteractionTarget = {
      id: spec.id,
      spec,
      use,
      prompt: spec.prompt ?? 'Use',
      lockedPrompt: spec.lockedPrompt ?? 'Locked',
      holdTime: spec.holdTime ?? 0,
      locked: !!spec.locked,
      uses: 0,
    }
    this.targets.set(t.id, t)
    if (this.bus && spec.entity !== false) {
      this.bus.register({
        id: t.id,
        tags: ['interactable'],
        actions: {
          Enable: () => this.setEnabled(t.id, true),
          Disable: () => this.setEnabled(t.id, false),
          Lock: () => (t.locked = true),
          Unlock: () => (t.locked = false),
          SetPrompt: (arg) => {
            if (typeof arg === 'string') t.prompt = arg
          },
        },
      })
    }
    return t
  }

  get(id: string): InteractionTarget | undefined {
    return this.targets.get(id)
  }

  remove(id: string): void {
    const t = this.targets.get(id)
    if (!t) return
    t.use.enabled = false
    this.targets.delete(id)
    if (this.hovered === t) this.hovered = null
    if (this.holding === t) this.cancelHold()
  }

  setEnabled(id: string, on: boolean): void {
    const t = this.targets.get(id)
    if (!t) return
    t.use.enabled = on
    if (!on && this.holding === t) this.cancelHold()
  }

  setLocked(id: string, locked: boolean): void {
    const t = this.targets.get(id)
    if (t) t.locked = locked
  }

  /** Move an interactable (e.g. attached to a moving door). */
  setPosition(id: string, p: Vec3Like): void {
    const t = this.targets.get(id)
    if (!t) return
    t.use.x = p.x
    t.use.y = p.y
    t.use.z = p.z
  }

  /** Prompt for the hovered target (locked prompt when it would be denied), or '' when nothing is hovered. */
  get prompt(): string {
    const t = this.hovered
    if (!t) return ''
    return this.check(t) ? t.lockedPrompt : t.prompt
  }

  /**
   * Per frame. `useDown` is the current `+use` button state (edges are detected internally).
   * Zero allocations.
   */
  update(dt: number, eye: Vec3Like, dir: Vec3Like, useDown: boolean): void {
    if (this.cool > 0) this.cool -= dt
    const picked = this.world.pick(eye, dir, this.filter, this.losMask)
    const t = picked ? (this.targets.get(picked.id) ?? null) : null
    if (t !== this.hovered) {
      const prev = this.hovered
      this.hovered = t
      if (prev) this.bus?.fire(prev.id, 'OnHoverEnd', undefined, 'player')
      if (t) this.bus?.fire(t.id, 'OnHoverStart', undefined, 'player')
      this.onHover?.(t, prev)
      if (this.holding && this.holding !== t) this.cancelHold()
    }

    const pressed = useDown && !this.wasDown
    this.wasDown = useDown
    if (pressed) this.press()
    if (this.holding) {
      if (!useDown) this.cancelHold()
      else {
        const h = this.holding
        this.progress = Math.min(1, this.progress + dt / Math.max(1e-3, h.holdTime))
        this.onProgress?.(h, this.progress)
        if (this.progress >= 1) {
          this.holding = null
          this.progress = 0
          this.complete(h)
        }
      }
    }
  }

  /** Programmatic `+use` press on the hovered target (instant targets fire; hold targets start progress). */
  press(): boolean {
    const t = this.hovered
    if (!t) return false
    if (this.cool > 0) {
      this.onDenied?.(t, 'cooldown')
      return false
    }
    const deny = this.check(t)
    if (deny) {
      this.cool = this.cooldown
      this.bus?.fire(t.id, 'OnUseLocked', deny, 'player')
      this.onDenied?.(t, deny)
      return false
    }
    if (t.holdTime > 0) {
      this.holding = t
      this.progress = 0
      this.bus?.fire(t.id, 'OnHoldStart', undefined, 'player')
      this.onProgress?.(t, 0)
      return true
    }
    this.complete(t)
    return true
  }

  /** Why a target would be denied right now (null = usable). */
  check(t: InteractionTarget): Exclude<DenyReason, 'cooldown'> | null {
    const need = t.spec.requiresItem
    if (need) {
      if (this.inventory?.has(need)) return null
      return 'missing_item'
    }
    return t.locked ? 'locked' : null
  }

  private complete(t: InteractionTarget): void {
    const need = t.spec.requiresItem
    if (need && this.inventory) {
      if (t.spec.consumeItem) this.inventory.remove(need, 1)
      if (t.spec.unlockWithItem !== false) {
        t.locked = false
        t.spec.requiresItem = undefined
      }
    }
    t.uses++
    this.cool = this.cooldown
    t.spec.onUse?.(t)
    this.onUse?.(t)
    this.bus?.fire(t.id, 'OnUse', undefined, 'player')
    if (t.spec.once) this.setEnabled(t.id, false)
  }

  private cancelHold(): void {
    const h = this.holding
    this.holding = null
    this.progress = 0
    if (h) {
      this.bus?.fire(h.id, 'OnHoldCancel', undefined, 'player')
      this.onProgress?.(h, 0)
    }
  }
}
