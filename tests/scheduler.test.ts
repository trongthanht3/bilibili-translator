import { describe, expect, it } from 'vitest'
import { Scheduler } from '../src/core/scheduler'
import { SCHED_DEFAULTS } from '../src/shared/settings'
import type { Fragment } from '../src/shared/types'

const frags: Fragment[] = Array.from({ length: 60 }, (_, i) => ({ index: i, start: 5 * i, dur: 5, offset: i * 100, size: 100 }))
const mk = () => new Scheduler(frags, SCHED_DEFAULTS)

describe('Scheduler.next', () => {
  it('starts with a short urgent chunk, then a full chunk with overlap', () => {
    const s = mk()
    expect(s.next(0)).toEqual({ audioFrom: 0, ownFrom: 0, ownTo: 1, audioTo: 2, ownStart: 0, ownEnd: 5 })
    expect(s.next(0)).toEqual({ audioFrom: 0, ownFrom: 1, ownTo: 7, audioTo: 8, ownStart: 5, ownEnd: 35 })
  })

  it('caps concurrent plans at maxInFlight', () => {
    const s = mk()
    s.next(0)
    s.next(0)
    expect(s.next(0)).toBeNull()
    expect(s.inFlight()).toBe(2)
  })

  it('never plans beyond the lookahead window', () => {
    const s = mk()
    const plans = []
    for (let i = 0; i < 40; i++) {
      const p = s.next(0)
      if (!p) break
      plans.push(p)
      s.complete(p)
    }
    expect(plans.length).toBeGreaterThan(0)
    for (const p of plans) expect(p.ownStart).toBeLessThan(90)
    expect(s.next(0)).toBeNull()
    expect(s.aheadSeconds(0)).toBeGreaterThanOrEqual(90)
    expect(s.aheadSeconds(0)).toBeLessThan(90 + 5 * SCHED_DEFAULTS.chunkFrags)
  })

  it('jumps to the playhead with an urgent chunk after a seek', () => {
    const s = mk()
    expect(s.next(100)).toMatchObject({ audioFrom: 19, ownFrom: 20, ownTo: 21, ownStart: 100, ownEnd: 105 })
  })

  it('skips cached ranges and uses a full chunk when not urgent', () => {
    const s = mk()
    s.markCovered(0, 30)
    expect(s.next(0)).toMatchObject({ ownFrom: 6, ownTo: 12, audioTo: 13, ownStart: 30, ownEnd: 60 })
  })

  it('puts a failed plan back to pending', () => {
    const s = mk()
    const p = s.next(0)!
    s.fail(p)
    expect(s.inFlight()).toBe(0)
    expect(s.next(0)!.ownFrom).toBe(p.ownFrom)
  })

  it('reports contiguous done coverage from the playhead', () => {
    const s = mk()
    const p = s.next(0)!
    expect(s.aheadSeconds(0)).toBe(0)
    s.complete(p)
    expect(s.aheadSeconds(0)).toBe(5)
    expect(s.aheadSeconds(2)).toBe(3)
  })

  it('marks the final fragment chunk with ownEnd Infinity and no overlap past the end', () => {
    const s = mk()
    expect(s.next(298)).toEqual({ audioFrom: 58, ownFrom: 59, ownTo: 60, audioTo: 60, ownStart: 295, ownEnd: Infinity })
  })

  it('never exceeds maxInFlight while seeking repeatedly (Review Focus #3)', () => {
    const s = mk()
    for (let i = 0; i < 10; i++) {
      s.next(i * 50 % 300)
      expect(s.inFlight()).toBeLessThanOrEqual(2)
    }
  })
})
