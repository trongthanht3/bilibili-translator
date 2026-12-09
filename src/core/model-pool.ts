export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfterSec: number | null,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export class QuotaError extends Error {
  constructor(public retryAt: number) {
    super('quota exhausted')
    this.name = 'QuotaError'
  }
}

const SHORT_WAIT_SEC = 30

export class ModelPool {
  private blockedUntil = new Map<string, number>()

  constructor(
    private models: string[],
    private now: () => number = () => Date.now(),
  ) {}

  current(): string | null {
    const t = this.now()
    return this.models.find((m) => (this.blockedUntil.get(m) ?? 0) <= t) ?? null
  }

  report429(model: string, retryAfterSec: number): 'retry' | 'switched' | 'exhausted' {
    if (retryAfterSec <= SHORT_WAIT_SEC) return 'retry'
    this.blockedUntil.set(model, this.now() + retryAfterSec * 1000)
    return this.current() ? 'switched' : 'exhausted'
  }

  earliestRetry(): number {
    const times = this.models.map((m) => this.blockedUntil.get(m) ?? 0)
    return Math.min(...times)
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export async function withModelPool<T>(
  pool: ModelPool,
  fn: (model: string) => Promise<T>,
  sleep: (ms: number) => Promise<void> = defaultSleep,
): Promise<T> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const model = pool.current()
    if (!model) throw new QuotaError(pool.earliestRetry())
    try {
      return await fn(model)
    } catch (e) {
      if (!(e instanceof HttpError) || e.status !== 429) throw e
      const action = pool.report429(model, e.retryAfterSec ?? 5)
      console.warn('[BLT] 429', model, `retry-after=${e.retryAfterSec ?? '?'}s`, action)
      if (action === 'retry') await sleep((e.retryAfterSec ?? 5) * 1000)
      else if (action === 'exhausted') throw new QuotaError(pool.earliestRetry())
    }
  }
  throw new HttpError(429, 'too many retries', null)
}
