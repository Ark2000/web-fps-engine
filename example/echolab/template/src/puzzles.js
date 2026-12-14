// Puzzle primitives. No DOM, render loop, audio device or laboratory IDs.
// A rule may require flags/items, consume pieces, give rewards and set flags.
// A failed rule never leaves half-applied changes in the player's case.
export class PuzzleRules {
  constructor(flags, bag, specs) {
    this.flags = flags
    this.bag = bag
    this.rules = specs
  }
  check(id, value) {
    const rule = this.rules[id]
    if (!rule) throw new Error('Unknown puzzle rule ' + id)
    if (rule.once && this.flags[rule.once]) return 'done'
    if (rule.requires?.some((k) => !this.flags[k])) return 'locked'
    if ([...(rule.items || []), ...(rule.take || [])].some((k) => !this.bag.has(k))) return 'missing'
    if (rule.code !== undefined && rule.code !== value) return 'wrong'
    if (rule.test && !rule.test(value, this.flags)) return 'wrong'
    if (rule.give?.some((k) => this.bag.has(k))) return 'duplicate'
    return 'ready'
  }
  resolve(id, value) {
    const status = this.check(id, value)
    if (status !== 'ready') return status
    const rule = this.rules[id]
    if (rule.take?.length || rule.give?.length) {
      const prev = this.bag.serialize()
      for (const k of rule.take || []) {
        if (!this.bag.remove(k)) {
          this.bag.restore(prev)
          return 'missing'
        }
      }
      for (const k of rule.give || []) {
        if (!this.bag.add(k) && !this.bag.pack(k)) {
          this.bag.restore(prev)
          return 'full'
        }
      }
    }
    if (rule.once) this.flags[rule.once] = true
    if (rule.set) Object.assign(this.flags, rule.set)
    return 'solved'
  }
}

// Feed physical button presses, sound notes or rune IDs. A finite maxGap
// enables timed patterns. The caller owns the clock so a pause costs no time.
export class SequenceLock {
  constructor(pattern, { maxGap = Infinity } = {}) {
    if (!Array.isArray(pattern) || !pattern.length) throw new Error('Empty sequence')
    this.pattern = [...pattern]
    this.maxGap = maxGap
    this.reset()
  }
  reset() {
    this.entered = []
    this.last = -Infinity
  }
  push(token, time = 0) {
    if (time - this.last > this.maxGap) this.reset()
    if (token !== this.pattern[this.entered.length]) {
      this.reset()
      return 'wrong'
    }
    this.last = time
    this.entered.push(token)
    if (this.entered.length === this.pattern.length) {
      this.reset()
      return 'solved'
    }
    return 'partial'
  }
}

// A lever, contact switch or developing bath can release progressively.
export class HoldProgress {
  constructor(duration, decay = duration) {
    if (!(duration > 0 && decay > 0)) throw new Error('Expected positive times')
    this.duration = duration
    this.decay = decay
    this.value = 0
  }
  update(dt, down) {
    this.value = Math.min(1, Math.max(0, this.value + dt * (down ? 1 / this.duration : -1 / this.decay)))
    return this.value
  }
}
