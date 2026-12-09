import type { ChunkPlan, Fragment } from '../shared/types'

export interface SchedConfig {
  lookaheadSec: number
  firstChunkFrags: number
  chunkFrags: number
  overlapFrags: number
  maxInFlight: number
  urgentWindowSec: number
}

type FragState = 'pending' | 'inflight' | 'done'

const EPS = 0.05

export class Scheduler {
  private state: FragState[]
  private plans = new Set<string>()

  constructor(
    private frags: Fragment[],
    private cfg: SchedConfig,
  ) {
    this.state = frags.map(() => 'pending')
  }

  markCovered(start: number, end: number): void {
    for (const f of this.frags) {
      if (f.start >= start - EPS && f.start + f.dur <= end + EPS && this.state[f.index] === 'pending') {
        this.state[f.index] = 'done'
      }
    }
  }

  private indexAt(t: number): number {
    const n = this.frags.length
    if (n === 0) return -1
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.frags[mid].start <= t) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  next(currentTime: number): ChunkPlan | null {
    if (this.inFlight() >= this.cfg.maxInFlight) return null
    const n = this.frags.length
    const f = this.indexAt(currentTime)
    if (f < 0) return null

    let g = -1
    for (let i = f; i < n && this.frags[i].start < currentTime + this.cfg.lookaheadSec; i++) {
      if (this.state[i] === 'pending') {
        g = i
        break
      }
    }
    if (g < 0) return null

    const urgent = this.frags[g].start <= currentTime + this.cfg.urgentWindowSec
    const size = urgent ? this.cfg.firstChunkFrags : this.cfg.chunkFrags
    let ownTo = g
    while (ownTo < n && ownTo - g < size && this.state[ownTo] === 'pending') ownTo++

    for (let i = g; i < ownTo; i++) this.state[i] = 'inflight'
    const plan: ChunkPlan = {
      audioFrom: Math.max(0, g - this.cfg.overlapFrags),
      ownFrom: g,
      ownTo,
      audioTo: Math.min(ownTo + this.cfg.overlapFrags, n),
      ownStart: this.frags[g].start,
      ownEnd: ownTo === n ? Infinity : this.frags[ownTo].start,
    }
    this.plans.add(planKey(plan))
    return plan
  }

  complete(plan: ChunkPlan): void {
    this.settle(plan, 'done')
  }

  fail(plan: ChunkPlan): void {
    this.settle(plan, 'pending')
  }

  private settle(plan: ChunkPlan, to: FragState): void {
    if (!this.plans.delete(planKey(plan))) return
    for (let i = plan.ownFrom; i < plan.ownTo; i++) {
      if (this.state[i] === 'inflight') this.state[i] = to
    }
  }

  inFlight(): number {
    return this.plans.size
  }

  aheadSeconds(currentTime: number): number {
    const f = this.indexAt(currentTime)
    if (f < 0) return 0
    let end = currentTime
    for (let i = f; i < this.frags.length && this.state[i] === 'done'; i++) {
      end = this.frags[i].start + this.frags[i].dur
    }
    return Math.max(0, end - currentTime)
  }
}

function planKey(p: ChunkPlan): string {
  return `${p.ownFrom}-${p.ownTo}`
}
