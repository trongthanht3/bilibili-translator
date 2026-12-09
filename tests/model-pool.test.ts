import { describe, expect, it } from 'vitest'
import { HttpError, ModelPool, QuotaError, withModelPool } from '../src/core/model-pool'

describe('ModelPool', () => {
  it('retries short waits, switches on long ones, recovers after expiry', () => {
    let t = 0
    const p = new ModelPool(['a', 'b'], () => t)
    expect(p.report429('a', 10)).toBe('retry')
    expect(p.current()).toBe('a')
    expect(p.report429('a', 3600)).toBe('switched')
    expect(p.current()).toBe('b')
    expect(p.report429('b', 3600)).toBe('exhausted')
    expect(p.current()).toBeNull()
    expect(p.earliestRetry()).toBe(3600_000)
    t = 3600_001
    expect(p.current()).toBe('a')
  })
})

describe('withModelPool', () => {
  const noSleep = async () => {}

  it('falls through to the next model on a long 429', async () => {
    const pool = new ModelPool(['a', 'b'], () => 0)
    const used: string[] = []
    const r = await withModelPool(
      pool,
      async (m) => {
        used.push(m)
        if (m === 'a') throw new HttpError(429, 'rate', 3600)
        return `ok:${m}`
      },
      noSleep,
    )
    expect(r).toBe('ok:b')
    expect(used).toEqual(['a', 'b'])
  })

  it('sleeps then retries the same model on a short 429', async () => {
    const pool = new ModelPool(['a'], () => 0)
    const slept: number[] = []
    let n = 0
    const r = await withModelPool(
      pool,
      async () => {
        if (n++ === 0) throw new HttpError(429, 'rate', 2)
        return 'ok'
      },
      async (ms) => void slept.push(ms),
    )
    expect(r).toBe('ok')
    expect(slept).toEqual([2000])
  })

  it('throws QuotaError when every model is exhausted', async () => {
    const pool = new ModelPool(['a', 'b'], () => 0)
    await expect(withModelPool(pool, async () => Promise.reject(new HttpError(429, 'rate', 3600)), noSleep)).rejects.toBeInstanceOf(QuotaError)
  })

  it('rethrows non-429 errors', async () => {
    const pool = new ModelPool(['a'], () => 0)
    await expect(withModelPool(pool, async () => Promise.reject(new HttpError(500, 'boom', null)), noSleep)).rejects.toMatchObject({ status: 500 })
  })
})
