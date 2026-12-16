export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfterSec: number | null,
    /** Model đang gọi khi lỗi; withModelPool điền vào. */
    public model?: string,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

/**
 * Model không còn / sai tên. OpenRouter: 404 khi model bị gỡ, 400 "is not a valid model ID" (chat) hoặc
 * "Model x does not exist" (audio) khi sai tên. Groq: model_not_found, model_decommissioned (400).
 */
export const isModelGone = (status: number, message = '') =>
  status === 404 ||
  /not a valid model|model\S* (`[^`]*`|\S+) does not exist|model_not_found|model_decommissioned/i.test(message)

export class QuotaError extends Error {
  constructor(public retryAt: number) {
    super('quota exhausted')
    this.name = 'QuotaError'
  }
}

const SHORT_WAIT_SEC = 30
/** Model không còn: bỏ qua trong ngần này rồi thử lại (có khi chỉ là nhà cung cấp tạm gỡ). */
const GONE_MS = 10 * 60_000

export class ModelPool {
  private blockedUntil = new Map<string, number>()
  private goneUntil = new Map<string, number>()

  constructor(
    private models: string[],
    private now: () => number = () => Date.now(),
  ) {}

  /** Ưu tiên model còn sống; nếu mọi model chưa bị 429 đều đã mất thì vẫn trả một cái, để người dùng thấy lỗi thật. */
  current(): string | null {
    const t = this.now()
    const open = this.models.filter((m) => (this.blockedUntil.get(m) ?? 0) <= t)
    return open.find((m) => (this.goneUntil.get(m) ?? 0) <= t) ?? open[0] ?? null
  }

  /** Đánh dấu model đã mất. Trả về true nếu còn model khác để chuyển sang. */
  reportGone(model: string): boolean {
    this.goneUntil.set(model, this.now() + GONE_MS)
    const next = this.current()
    return next !== null && next !== model && (this.goneUntil.get(next) ?? 0) <= this.now()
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
      if (!(e instanceof HttpError)) throw e
      e.model ??= model
      if (isModelGone(e.status, e.message)) {
        const switched = pool.reportGone(model)
        console.warn('[BLT] model unavailable', model, e.status, switched ? 'switching to fallback' : 'no fallback left')
        if (switched) continue
        throw e
      }
      if (e.status !== 429) throw e
      const action = pool.report429(model, e.retryAfterSec ?? 5)
      console.warn('[BLT] 429', model, `retry-after=${e.retryAfterSec ?? '?'}s`, action)
      if (action === 'retry') await sleep((e.retryAfterSec ?? 5) * 1000)
      else if (action === 'exhausted') throw new QuotaError(pool.earliestRetry())
    }
  }
  throw new HttpError(429, 'too many retries', null)
}
