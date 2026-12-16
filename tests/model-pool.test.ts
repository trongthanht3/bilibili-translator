import { describe, expect, it } from 'vitest'
import { HttpError, ModelPool, QuotaError, isModelGone, withModelPool } from '../src/core/model-pool'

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

describe('isModelGone', () => {
  it('nhận ra lỗi model của OpenRouter và Groq, không nhầm lỗi 400 khác', () => {
    expect(isModelGone(404, 'HTTP 404: qwen/x is no longer available on OpenRouter')).toBe(true)
    expect(isModelGone(400, 'HTTP 400: {"error":{"message":"foo/bar is not a valid model ID","code":400}}')).toBe(true)
    expect(isModelGone(400, 'HTTP 400: {"error":{"message":"Model foo/stt does not exist","code":400}}')).toBe(true)
    expect(isModelGone(404, 'The model `x` does not exist or you do not have access to it.')).toBe(true)
    expect(isModelGone(400, 'HTTP 400: {"code":"model_decommissioned"}')).toBe(true)
    expect(isModelGone(400, 'HTTP 400: reasoning_effort is not supported')).toBe(false)
    expect(isModelGone(400, 'HTTP 400: file does not exist')).toBe(false)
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

  it('switches to the fallback when a model is gone, and remembers it', async () => {
    const pool = new ModelPool(['a', 'b'], () => 0)
    const used: string[] = []
    const call = (m: string) => {
      used.push(m)
      if (m === 'a') throw new HttpError(404, 'HTTP 404: No endpoints found', null)
      return Promise.resolve(`ok:${m}`)
    }
    expect(await withModelPool(pool, call, noSleep)).toBe('ok:b')
    expect(await withModelPool(pool, call, noSleep)).toBe('ok:b')
    expect(used).toEqual(['a', 'b', 'b'])
  })

  it('rethrows with the model name when every model is gone', async () => {
    const pool = new ModelPool(['a', 'b'], () => 0)
    const gone = (m: string) => Promise.reject(new HttpError(400, 'HTTP 400: {"code":"model_decommissioned"}', null))
    const e = await withModelPool(pool, gone, noSleep).catch((x) => x)
    expect(e).toBeInstanceOf(HttpError)
    expect(e.model).toBe('b')
    // lần sau vẫn ra lỗi thật, không thành "hết quota"
    expect(await withModelPool(pool, gone, noSleep).catch((x) => x)).toBeInstanceOf(HttpError)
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
