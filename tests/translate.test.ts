import { describe, expect, it } from 'vitest'
import { streamChat } from '../src/background/groq'
import { HttpError } from '../src/core/model-pool'
import { NumberedLineParser, buildTranslateBody, parseSse, systemPrompt } from '../src/core/translate'

describe('buildTranslateBody', () => {
  it('adds style, glossary, context and numbered lines', () => {
    const b: any = buildTranslateBody('qwen/qwen3.8-27b', [{ zh: '你好' }, { zh: '再见' }], { context: [{ zh: '早', vi: 'Chào buổi sáng' }] }, {
      styleText: 'Trẻ trung',
      glossary: 'UP主 = UP chủ',
    }, { reasoning_effort: 'none' })
    expect(b.reasoning_effort).toBe('none')
    expect(b.stream).toBe(true)
    expect(b.model).toBe('qwen/qwen3.8-27b')
    expect(b.messages[0].content.startsWith(systemPrompt())).toBe(true)
    expect(b.messages[0].content).toContain('Style: Trẻ trung')
    expect(b.messages[0].content).toContain('UP主 = UP chủ')
    expect(b.messages[1].content).toContain('早 → Chào buổi sáng')
    expect(b.messages[1].content.endsWith('Translate lines 1–2 into Vietnamese (Tiếng Việt):\n1|你好\n2|再见')).toBe(true)
  })

  it('omits empty style, glossary and context', () => {
    const b: any = buildTranslateBody('openai/gpt-oss-20b', [{ zh: 'a' }], { context: [] }, { styleText: '', glossary: '' })
    expect(b.messages[0].content).toBe(systemPrompt())
    expect(b.messages[1].content).toBe('Translate lines 1–1 into Vietnamese (Tiếng Việt):\n1|a')
    expect('reasoning_effort' in b).toBe(false)
  })
})

describe('buildTranslateBody context padding', () => {
  it('adds the title and lines before, and numbers the lines after on so translations cannot shift', () => {
    const b: any = buildTranslateBody(
      'm',
      [{ zh: '乙' }],
      { title: '威龙的女儿', context: [{ zh: '甲', vi: 'A' }], after: ['丙', '丁'] },
      { styleText: '', glossary: '' },
    )
    const u: string = b.messages[1].content
    expect(u).toContain('Video: 威龙的女儿')
    expect(u).toContain('甲 → A')
    expect(u).toContain('Translate only lines 1–1. Lines 2–3 are the lines that follow')
    expect(u.indexOf('Video:')).toBeLessThan(u.indexOf('甲 → A'))
    expect(u.endsWith('Translate lines 1–1 into Vietnamese (Tiếng Việt):\n1|乙\n2|丙\n3|丁')).toBe(true)
  })
})

describe('target language', () => {
  it('defaults to Vietnamese and names known or custom languages in the system prompt', () => {
    expect(systemPrompt()).toContain('into Vietnamese (Tiếng Việt).')
    expect(systemPrompt('English')).toContain('into English.')
    expect(systemPrompt('ja')).toContain('into Japanese (日本語).')
    expect(systemPrompt('Italiano')).toContain('into Italiano.')
    const b: any = buildTranslateBody('m', [{ zh: 'a' }], { context: [] }, { styleText: '', glossary: '', targetLang: '한국어' })
    expect(b.messages[0].content).toContain('into Korean (한국어).')
    expect(b.messages[1].content).toContain('Translate lines 1–1 into Korean (한국어):')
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
