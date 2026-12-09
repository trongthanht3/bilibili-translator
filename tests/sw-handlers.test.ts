import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { openCache } from '../src/background/cache'
import { createHandlers } from '../src/background/handlers'
import { DEFAULT_SETTINGS } from '../src/shared/settings'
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

async function setup(route: Route) {
  const cache = await openCache(`sw-${++n}`)
  const h = createHandlers({ fetchImpl: mkFetch(route), getSettings: async () => settings, cache })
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
    expect(bodies[0].messages[0].content).toContain('Văn phong: Trẻ trung')
    expect(bodies[0].messages[0].content).toContain('UP主 = UP chủ')
    expect((await h.loadCache('BV1:7')).cues[0].vi).toBe('A')
    await h.translate({ key: 'BV2:7', cues: [{ id: 'x', zh: '甲' }], context: [] }, () => {}, new AbortController().signal)
    expect(bodies[1].messages[0].content).toContain('Văn phong: mặc định')
  })
})

describe('settings and style test', () => {
  it('never exposes the api key', async () => {
    const { h } = await setup(() => sttOk())
    const s = await h.getSettings()
    expect('apiKey' in s).toBe(false)
    expect(JSON.stringify(s)).not.toContain('secret-key')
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
