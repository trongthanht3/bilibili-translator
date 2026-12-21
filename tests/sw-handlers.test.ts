import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { openCache } from '../src/background/cache'
import { createHandlers } from '../src/background/handlers'
import { DEFAULT_SETTINGS, promptHash, withVideoStyle } from '../src/shared/settings'
import type { Settings } from '../src/shared/types'

let n = 0
const settings: Settings = { ...DEFAULT_SETTINGS, apiKey: 'secret-key' }
const plan = { audioFrom: 0, ownFrom: 0, ownTo: 1, audioTo: 2, ownStart: 0, ownEnd: 5 }
const b64 = btoa('abc')

type Route = (url: string, init: RequestInit) => Response | Promise<Response>
const mkFetch = (route: Route) => (async (url: string, init: RequestInit) => route(url, init)) as unknown as typeof fetch

const sttOk = () =>
  new Response(JSON.stringify({ segments: [{ start: 0.5, end: 2, text: '你好', avg_logprob: -0.1 }, { start: 6, end: 8, text: '再见', avg_logprob: -0.1 }] }))
const tooMany = () => new Response('{}', { status: 429, headers: { 'retry-after': '3600' } })
const sse = (text: string) =>
  new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, { status: 200 })

async function setup(route: Route, over: Partial<Settings> = {}) {
  const cache = await openCache(`sw-${++n}`)
  const h = createHandlers({ fetchImpl: mkFetch(route), getSettings: async () => ({ ...settings, ...over }), cache })
  return { h, cache }
}

describe('stt handler', () => {
  it('falls back to turbo and caches the owned range', async () => {
    const models: string[] = []
    const { h } = await setup((_url, init) => {
      const m = String((init.body as FormData).get('model'))
      models.push(m)
      return m === 'whisper-large-v3' ? tooMany() : sttOk()
    })
    const r = await h.stt({ key: 'v:1', plan, offset: 0, audioB64: b64 })
    expect(models).toEqual(['whisper-large-v3', 'whisper-large-v3-turbo'])
    expect(r).toEqual({ cues: [{ id: '50', start: 0.5, end: 2, zh: '你好' }] })
    const c = await h.loadCache('v:1')
    expect(c.covered).toEqual([[0, 5]])
    expect(c.cues).toHaveLength(1)
  })

  it('reports quota when every model is exhausted', async () => {
    const { h } = await setup(() => tooMany())
    const r = await h.stt({ key: 'v:1', plan, offset: 0, audioB64: b64 })
    expect(r).toMatchObject({ error: 'quota' })
  })

  it('reports other http errors', async () => {
    const { h } = await setup(() => new Response('bad', { status: 401 }))
    expect(await h.stt({ key: 'v:1', plan, offset: 0, audioB64: b64 })).toMatchObject({ error: 'http', status: 401 })
  })

  it('uses the last segment end for the final open-ended chunk', async () => {
    const { h } = await setup(() => sttOk())
    await h.stt({ key: 'v:2', plan: { ...plan, ownEnd: Infinity }, offset: 100, audioB64: b64 })
    expect((await h.loadCache('v:2')).covered).toEqual([[0, 108]])
  })
})

describe('speaker labels (advanced)', () => {
  const labels = JSON.stringify({
    characters: [{ id: 'C1', gender: 'male', name: null }, { id: 'C2', gender: 'female', name: 'Vlinder' }],
    lines: [{ n: 1, speaker: 'C2', to: 'C1' }],
  })
  it('labels the chunk with the advanced model, caches the labels and reuses the characters next time', async () => {
    const asked: any[] = []
    const { h } = await setup(
      (url, init) => {
        if (!url.endsWith('/chat/completions')) return sttOk()
        asked.push(JSON.parse(String(init.body)))
        return sse(`\`\`\`json\n${labels}\n\`\`\``)
      },
      { speakerLabels: true },
    )
    const r = await h.stt({ key: 'v:1', plan, offset: 0, audioB64: b64, wavB64: 'V0FW' })
    expect(r).toEqual({ cues: [{ id: '50', start: 0.5, end: 2, zh: '你好', spk: 'C2 (female, Vlinder) → C1 (male)' }] })
    expect(asked[0].model).toBe('meta/muse-ember-1.1')
    expect(asked[0].messages[0].content[1]).toEqual({ type: 'input_audio', input_audio: { data: 'V0FW', format: 'wav' } })
    expect((await h.loadCache('v:1')).cues[0].spk).toBe('C2 (female, Vlinder) → C1 (male)')
    await h.stt({ key: 'v:1', plan, offset: 0, audioB64: b64, wavB64: 'V0FW' })
    expect(asked[1].messages[0].content[0].text).toContain('C2: female, Vlinder')
  })

  it('keeps the subtitles when labelling fails, and skips it when off or without audio', async () => {
    let chats = 0
    const route: Route = (url) => (url.endsWith('/chat/completions') ? (chats++, new Response('down', { status: 500 })) : sttOk())
    const on = await setup(route, { speakerLabels: true })
    expect(await on.h.stt({ key: 'v:1', plan, offset: 0, audioB64: b64, wavB64: 'V0FW' })).toEqual({ cues: [{ id: '50', start: 0.5, end: 2, zh: '你好' }] })
    expect(chats).toBe(1)
    await on.h.stt({ key: 'v:2', plan, offset: 0, audioB64: b64 })
    const off = await setup(route)
    await off.h.stt({ key: 'v:3', plan, offset: 0, audioB64: b64, wavB64: 'V0FW' })
    expect(chats).toBe(1)
  })

  it('gives the translator the labels only while the feature is on', async () => {
    const bodies: any[] = []
    const route: Route = (_u, init) => (bodies.push(JSON.parse(String(init.body))), sse('1|Cô nói gì thế?'))
    const req = { key: 'v:1', cues: [{ id: 'x', zh: '说啥呢你', spk: 'C1 (male) → C2 (female)' }], context: [], videoContext: 'Two players.' }
    await (await setup(route, { speakerLabels: true, videoContext: true })).h.translate(req, () => {}, new AbortController().signal)
    await (await setup(route)).h.translate(req, () => {}, new AbortController().signal)
    const [on, off] = bodies.map((b) => b.messages.map((m: any) => m.content).join('\n'))
    expect(on).toContain('1: C1 (male) → C2 (female)')
    expect(on).toContain('Two players.')
    expect(off).not.toContain('C2 (female)')
    expect(off).not.toContain('Two players.')
  })
})

describe('burned-in subtitles (advanced)', () => {
  const ocr = { from: 0, step: 0.5, n: 4, per: 2, sheets: ['AAA', 'BBB'] }
  it('reads the sheets with the OCR model and skips speech recognition when lines are found', async () => {
    const asked: any[] = []
    let stt = 0
    const { h } = await setup(
      (url, init) => {
        if (!url.endsWith('/chat/completions')) return stt++, sttOk()
        const b = JSON.parse(String(init.body))
        asked.push(b)
        return sse(b.messages[0].content[0].text.includes('from 1 to 2') ? '1|\n2|你好啊' : '3|你好啊\n4|')
      },
    )
    const r = await h.stt({ key: 'v:1', plan, offset: 0, audioB64: '', ocr })
    expect(r).toEqual({ cues: [{ id: 'o50', start: 0.5, end: 1.5, zh: '你好啊' }] })
    expect(stt).toBe(0)
    expect(asked.map((b) => b.model)).toEqual(['bytedance-seed/seed-2.0-mini', 'bytedance-seed/seed-2.0-mini'])
    expect(asked[1].messages[0].content[1].image_url.url).toBe('data:image/jpeg;base64,BBB')
    expect((await h.loadCache('v:1')).covered).toEqual([[0, 5]])
  })

  it('never falls back to speech recognition: no lines stay empty, errors are reported', async () => {
    let stt = 0
    const empty = await setup((url) => (url.endsWith('/chat/completions') ? sse('1|\n2|') : (stt++, sttOk())))
    expect(await empty.h.stt({ key: 'v:1', plan, offset: 0, audioB64: '', ocr })).toEqual({ cues: [] })
    expect((await empty.h.loadCache('v:1')).covered).toEqual([[0, 5]])
    const down = await setup((url) => (url.endsWith('/chat/completions') ? new Response('x', { status: 500 }) : (stt++, sttOk())))
    expect(await down.h.stt({ key: 'v:1', plan, offset: 0, audioB64: '', ocr })).toMatchObject({ error: 'http', status: 500 })
    expect(stt).toBe(0)
  })

  it('re-translate clears the transcripts of both sources', async () => {
    const { h, cache } = await setup(() => sttOk())
    await cache.addTranscript('v:1', [{ id: '1', start: 0, end: 1, zh: 'a' }], [0, 5])
    await cache.addTranscript('v:1#ocr', [{ id: 'o1', start: 0, end: 1, zh: 'b' }], [0, 5])
    await cache.addTranslations('v:1#bili', promptHash(withVideoStyle(settings, 'v')), { '0': 'x' })
    await h.clearVideo('v:1')
    expect((await h.loadCache('v:1#bili')).translations).toEqual({})
    expect((await h.loadCache('v:1')).cues).toEqual([])
    expect((await h.loadCache('v:1#ocr')).cues).toEqual([])
  })
})

describe('video context (advanced)', () => {
  it('returns the cached description without calling the model', async () => {
    let calls = 0
    const { h, cache } = await setup(() => (calls++, sse('x')), { videoContext: true })
    await cache.putMeta('v:1', 'ctx', 'Cached context.')
    expect(await h.videoContext({ key: 'v:1', title: 't', shot: { image: [], cols: 1, rows: 1, w: 1, h: 1, count: 0 } })).toBe('Cached context.')
    expect(calls).toBe(0)
  })
})

describe('translate handler', () => {
  it('streams lines, then caches them under the current prompt hash', async () => {
    const { h, cache } = await setup((url) => (url.endsWith('/chat/completions') ? sse('1|A\n2|B') : sttOk()))
    await cache.addTranscript('v:1', [{ id: 'x', start: 0, end: 1, zh: '甲' }, { id: 'y', start: 1, end: 2, zh: '乙' }], [0, 2])
    const msgs: unknown[] = []
    await h.translate({ key: 'v:1', cues: [{ id: 'x', zh: '甲' }, { id: 'y', zh: '乙' }], context: [] }, (m) => msgs.push(m), new AbortController().signal)
    expect(msgs).toEqual([{ id: 'x', vi: 'A' }, { id: 'y', vi: 'B' }, { done: true }])
    expect((await h.loadCache('v:1')).cues.map((c) => c.vi)).toEqual(['A', 'B'])
  })

  it('emits an error message on failure', async () => {
    const { h } = await setup(() => new Response('nope', { status: 500 }))
    const msgs: any[] = []
    await h.translate({ key: 'v:1', cues: [{ id: 'x', zh: '甲' }], context: [] }, (m) => msgs.push(m), new AbortController().signal)
    expect(msgs.at(-1)).toHaveProperty('error')
  })
})

describe('per-video profile in the service worker', () => {
  it('translates with the video style and caches under its own hash', async () => {
    const bodies: any[] = []
    const cache = await openCache(`sw-${++n}`)
    const s2: Settings = {
      ...settings,
      profiles: [
        { id: 'def', name: 'Mặc định', text: 'mặc định', glossary: '' },
        { id: 'yo', name: 'Trẻ', text: 'Trẻ trung', glossary: 'UP主 = UP chủ' },
      ],
      defaultProfileId: 'def',
      videoProfiles: { BV1: 'yo' },
    }
    const h = createHandlers({
      fetchImpl: mkFetch((_u, init) => {
        bodies.push(JSON.parse(String(init.body)))
        return sse('1|A')
      }),
      getSettings: async () => s2,
      cache,
    })
    await cache.addTranscript('BV1:7', [{ id: 'x', start: 0, end: 1, zh: '甲' }], [0, 1])
    await cache.addTranscript('BV2:7', [{ id: 'x', start: 0, end: 1, zh: '甲' }], [0, 1])
    await h.translate({ key: 'BV1:7', cues: [{ id: 'x', zh: '甲' }], context: [] }, () => {}, new AbortController().signal)
    expect(bodies[0].messages[0].content).toContain('Style: Trẻ trung')
    expect(bodies[0].messages[0].content).toContain('UP主 = UP chủ')
    expect((await h.loadCache('BV1:7')).cues[0].vi).toBe('A')
    await h.translate({ key: 'BV2:7', cues: [{ id: 'x', zh: '甲' }], context: [] }, () => {}, new AbortController().signal)
    expect(bodies[1].messages[0].content).toContain('Style: mặc định')
  })
})

describe('reasoning ladder', () => {
  const run = async (reject: (body: any) => Response | null) => {
    const cache = await openCache(`sw-${++n}`)
    const efforts: unknown[] = []
    const h = createHandlers({
      fetchImpl: mkFetch((_u, init) => {
        const body = JSON.parse(String(init.body))
        efforts.push(body.reasoning_effort ?? 'default')
        return reject(body) ?? sse('1|Xin chào')
      }),
      getSettings: async () => settings,
      cache,
    })
    return { h, efforts }
  }
  const mandatory = () => new Response('{"error":{"message":"Reasoning is mandatory for this endpoint and cannot be disabled."}}', { status: 400 })

  it('steps up only as far as the provider requires, then remembers it per model', async () => {
    const { h, efforts } = await run((b) => (b.reasoning_effort === 'none' ? mandatory() : null))
    expect(await h.testStyle('x', '')).toBe('Xin chào')
    expect(await h.testStyle('x', '')).toBe('Xin chào')
    expect(efforts).toEqual(['none', 'minimal', 'minimal'])
  })

  it('falls back to the provider default when every level is rejected', async () => {
    const { h, efforts } = await run((b) => (b.reasoning_effort ? mandatory() : null))
    expect(await h.testStyle('x', '')).toBe('Xin chào')
    expect(efforts).toEqual(['none', 'minimal', 'low', 'default'])
  })

  it('does not retry other errors', async () => {
    const { h, efforts } = await run(() => new Response('bad key', { status: 401 }))
    await expect(h.testStyle('x', '')).rejects.toThrow(/401/)
    expect(efforts).toEqual(['none'])
  })
})

describe('clearVideo', () => {
  it('drops only the current style\'s translations of that video', async () => {
    const { h, cache } = await setup(() => sse('1|A'))
    const hash = promptHash(withVideoStyle(settings, 'BV1'))
    await cache.addTranslations('BV1:7', hash, { x: 'A' })
    await cache.addTranslations('BV1:7', 'other-style', { x: 'B' })
    await h.clearVideo('BV1:7')
    expect((await cache.load('BV1:7', hash)).translations).toEqual({})
    expect((await cache.load('BV1:7', 'other-style')).translations).toEqual({ x: 'B' })
  })
})

describe('settings and style test', () => {
  it('never exposes any api key', async () => {
    const cache = await openCache(`sw-${++n}`)
    const own = { ...settings, translateApiKey: 'tr-secret', sttApiKey: 'stt-secret' }
    const s = await createHandlers({ fetchImpl: mkFetch(() => sttOk()), getSettings: async () => own, cache }).getSettings()
    expect('apiKey' in s).toBe(false)
    expect(JSON.stringify(s)).not.toMatch(/secret/)
  })

  it('routes translation and stt to their own endpoints', async () => {
    const cache = await openCache(`sw-${++n}`)
    const calls: string[] = []
    const own = { ...settings, translateBaseUrl: 'https://llm.example/v1', translateApiKey: 'tr-key' }
    const h = createHandlers({
      fetchImpl: mkFetch((url, init) => {
        calls.push(`${url} ${(init.headers as Record<string, string>).Authorization}`)
        return url.includes('/chat/') ? sse('1|Xin chào') : sttOk()
      }),
      getSettings: async () => own,
      cache,
    })
    await h.testStyle('x', '')
    await h.stt({ key: 'BV1:1', plan, offset: 0, audioB64: b64 })
    expect(calls).toEqual([
      'https://llm.example/v1/chat/completions Bearer tr-key',
      `${DEFAULT_SETTINGS.baseUrl}/audio/transcriptions Bearer secret-key`,
    ])
  })

  it('translates the fixed sample sentence', async () => {
    let body: any
    const { h } = await setup((_u, init) => {
      body = JSON.parse(String(init.body))
      return sse('1|Anh em ơi')
    })
    expect(await h.testStyle('Trẻ trung', '')).toBe('Anh em ơi')
    expect(body.messages[1].content).toContain('兄弟们，今天我们来测评一下这款新出的游戏，真的太离谱了！')
  })
})
