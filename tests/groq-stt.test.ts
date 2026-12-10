import { describe, expect, it } from 'vitest'
import { isSttModel, listModels, transcribe } from '../src/background/groq'
import { HttpError } from '../src/core/model-pool'

function capture(response: Response) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return response
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

const ok = () => new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: '你好', avg_logprob: -0.1, no_speech_prob: 0.9 }] }), { status: 200 })

describe('transcribe', () => {
  it('posts multipart verbose_json without prompt', async () => {
    const { calls, fetchImpl } = capture(ok())
    const segs = await transcribe({ fetchImpl, baseUrl: 'https://x/v1', apiKey: 'k', model: 'whisper-large-v3', audio: new Uint8Array([1]), language: 'zh' })
    expect(segs).toEqual([{ start: 0, end: 1, text: '你好', avg_logprob: -0.1 }])
    expect(calls[0].url).toBe('https://x/v1/audio/transcriptions')
    expect(new Headers(calls[0].init.headers).get('Authorization')).toBe('Bearer k')
    const fd = calls[0].init.body as FormData
    expect(fd.get('model')).toBe('whisper-large-v3')
    expect(fd.get('language')).toBe('zh')
    expect(fd.get('response_format')).toBe('verbose_json')
    expect(fd.has('prompt')).toBe(false)
    const file = fd.get('file') as File
    expect(file.name).toBe('chunk.m4a')
    expect(file.type).toBe('audio/mp4')
  })

  it('passes a timeout signal to fetch (final review I4)', async () => {
    const { calls, fetchImpl } = capture(ok())
    await transcribe({ fetchImpl, baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', audio: new Uint8Array([1]), language: 'zh' })
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal)
  })

  it('omits language in auto mode', async () => {
    const { calls, fetchImpl } = capture(ok())
    await transcribe({ fetchImpl, baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', audio: new Uint8Array([1]), language: null })
    expect((calls[0].init.body as FormData).has('language')).toBe(false)
  })

  it('throws HttpError with retry-after on 429', async () => {
    const { fetchImpl } = capture(new Response('{}', { status: 429, headers: { 'retry-after': '120' } }))
    const err = await transcribe({ fetchImpl, baseUrl: 'https://x/v1', apiKey: 'k', model: 'm', audio: new Uint8Array([1]), language: 'zh' }).catch((e) => e)
    expect(err).toBeInstanceOf(HttpError)
    expect(err).toMatchObject({ status: 429, retryAfterSec: 120 })
  })
})

describe('listModels', () => {
  it('returns sorted unique ids and sends the key', async () => {
    const { calls, fetchImpl } = capture(new Response(JSON.stringify({ data: [{ id: 'b' }, { id: 'a' }, { id: 'b' }, {}] })))
    expect(await listModels({ fetchImpl, baseUrl: 'https://x/v1', apiKey: 'k' })).toEqual(['a', 'b'])
    expect(calls[0].url).toBe('https://x/v1/models')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer k')
  })
  it('throws HttpError on a bad key', async () => {
    const { fetchImpl } = capture(new Response('{}', { status: 401 }))
    await expect(listModels({ fetchImpl, baseUrl: 'https://x/v1', apiKey: 'bad' })).rejects.toBeInstanceOf(HttpError)
  })
  it('tells speech models from chat models by name', () => {
    expect(['whisper-large-v3', 'gpt-4o-mini-transcribe', 'qwen/qwen3-32b', 'openai/gpt-oss-20b'].map(isSttModel)).toEqual([true, true, false, false])
  })
})
