import { HttpError } from '../core/model-pool'
import type { WhisperSegment } from '../core/segments'
import { parseSse } from '../core/translate'

export const STT_TIMEOUT_MS = 60_000
export const CHAT_TIMEOUT_MS = 60_000

function withTimeout(ms: number, signal?: AbortSignal): AbortSignal {
  const t = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([signal, t]) : t
}

async function ensureOk(r: Response): Promise<void> {
  if (r.ok) return
  const ra = r.headers.get('retry-after')
  const retryAfterSec = ra != null && ra !== '' && !Number.isNaN(Number(ra)) ? Number(ra) : null
  let text = ''
  try {
    text = await r.text()
  } catch {
    // bỏ qua
  }
  throw new HttpError(r.status, `HTTP ${r.status}: ${text.slice(0, 300)}`, retryAfterSec)
}

export async function* streamChat(opts: {
  fetchImpl: typeof fetch
  baseUrl: string
  apiKey: string
  body: object
  signal?: AbortSignal
}): AsyncGenerator<string> {
  const r = await opts.fetchImpl(`${opts.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(opts.body),
    signal: withTimeout(CHAT_TIMEOUT_MS, opts.signal),
  })
  await ensureOk(r)
  if (!r.body) return
  const reader = r.body.getReader()
  const dec = new TextDecoder()
  const carry = { buf: '' }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    for (const d of parseSse(dec.decode(value, { stream: true }), carry)) yield d
  }
  for (const d of parseSse('\n', carry)) yield d
}

export async function transcribe(opts: {
  fetchImpl: typeof fetch
  baseUrl: string
  apiKey: string
  model: string
  audio: Uint8Array
  language: 'zh' | null
  signal?: AbortSignal
}): Promise<WhisperSegment[]> {
  const fd = new FormData()
  fd.append('model', opts.model)
  if (opts.language) fd.append('language', opts.language)
  fd.append('response_format', 'verbose_json')
  fd.append('file', new File([opts.audio as BlobPart], 'chunk.m4a', { type: 'audio/mp4' }))
  const r = await opts.fetchImpl(`${opts.baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${opts.apiKey}` },
    body: fd,
    signal: withTimeout(STT_TIMEOUT_MS, opts.signal),
  })
  await ensureOk(r)
  const j = await r.json()
  return (j.segments ?? []).map((s: any) => ({ start: s.start, end: s.end, text: s.text, avg_logprob: s.avg_logprob ?? 0 }))
}
