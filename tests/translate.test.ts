import { describe, expect, it } from 'vitest'
import { streamChat } from '../src/background/groq'
import { HttpError } from '../src/core/model-pool'
import { NumberedLineParser, SYSTEM_PROMPT, buildTranslateBody, parseSse } from '../src/core/translate'

describe('buildTranslateBody', () => {
  it('adds style, glossary, context and numbered lines', () => {
    const b: any = buildTranslateBody('qwen/qwen3.8-27b', [{ zh: '你好' }, { zh: '再见' }], [{ zh: '早', vi: 'Chào buổi sáng' }], {
      styleText: 'Trẻ trung',
      glossary: 'UP主 = UP chủ',
    })
    expect(b.reasoning_effort).toBe('none')
    expect(b.stream).toBe(true)
    expect(b.model).toBe('qwen/qwen3.8-27b')
    expect(b.messages[0].content.startsWith(SYSTEM_PROMPT)).toBe(true)
    expect(b.messages[0].content).toContain('Văn phong: Trẻ trung')
    expect(b.messages[0].content).toContain('UP主 = UP chủ')
    expect(b.messages[1].content).toContain('早 → Chào buổi sáng')
    expect(b.messages[1].content.endsWith('Dịch:\n1|你好\n2|再见')).toBe(true)
  })

  it('omits empty style, glossary and context', () => {
    const b: any = buildTranslateBody('openai/gpt-oss-20b', [{ zh: 'a' }], [], { styleText: '', glossary: '' })
    expect(b.messages[0].content).toBe(SYSTEM_PROMPT)
    expect(b.messages[1].content).toBe('Dịch:\n1|a')
    expect(b.reasoning_effort).toBe('low')
  })
})

describe('NumberedLineParser (Review Focus #4)', () => {
  it('emits each in-range number once, ignoring junk', () => {
    const p = new NumberedLineParser(3)
    expect(p.push('1|Xin ')).toEqual([])
    expect(p.push('chào\n2｜Tạm biệt\n7|thừa\nrác\n')).toEqual([
      { n: 1, text: 'Xin chào' },
      { n: 2, text: 'Tạm biệt' },
    ])
    expect(p.push('2|lặp\n3|Cuối')).toEqual([])
    expect(p.end()).toEqual([{ n: 3, text: 'Cuối' }])
  })
})

describe('parseSse', () => {
  it('reassembles split events and skips [DONE]', () => {
    const carry = { buf: '' }
    expect(parseSse('data: {"choices":[{"delta":{"content":"A"}}]}\n\ndata: {"choi', carry)).toEqual(['A'])
    expect(parseSse('ces":[{"delta":{"content":"B"}}]}\n\ndata: [DONE]\n\n', carry)).toEqual(['B'])
  })
})

describe('streamChat', () => {
  it('yields content deltas from an SSE body', async () => {
    const enc = new TextEncoder()
    const body = new ReadableStream({
      start(c) {
        c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"A"}}]}\n\nda'))
        c.enqueue(enc.encode('ta: {"choices":[{"delta":{"content":"B"}}]}\n\ndata: [DONE]\n\n'))
        c.close()
      },
    })
    const fetchImpl = (async () => new Response(body, { status: 200 })) as unknown as typeof fetch
    const out: string[] = []
    for await (const d of streamChat({ fetchImpl, baseUrl: 'https://x/v1', apiKey: 'k', body: {} })) out.push(d)
    expect(out).toEqual(['A', 'B'])
  })

  it('passes a timeout signal even without a caller signal (final review I4)', async () => {
    let init: RequestInit | undefined
    const fetchImpl = (async (_u: string, i: RequestInit) => {
      init = i
      return new Response('data: [DONE]\n\n', { status: 200 })
    }) as unknown as typeof fetch
    for await (const _ of streamChat({ fetchImpl, baseUrl: 'https://x/v1', apiKey: 'k', body: {} })) void _
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('throws HttpError on 429', async () => {
    const fetchImpl = (async () => new Response('{}', { status: 429, headers: { 'retry-after': '7' } })) as unknown as typeof fetch
    const gen = streamChat({ fetchImpl, baseUrl: 'https://x/v1', apiKey: 'k', body: {} })
    await expect(gen.next()).rejects.toBeInstanceOf(HttpError)
  })
})
