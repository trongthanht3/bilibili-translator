import { describe, expect, it, vi } from 'vitest'
import { CHAT_TIMEOUT_MS } from '../src/background/groq'
import { AFTER_CUES, CONTEXT_CUES, Session, TRANSLATE_BATCH, type SessionDeps } from '../src/content/session'
import { DEFAULT_SETTINGS } from '../src/shared/settings'
import type { SttResult, TranslateReq } from '../src/shared/messages'
import type { Cue, Fragment, PublicSettings } from '../src/shared/types'

const { apiKey: _k, ...pub } = DEFAULT_SETTINGS
const info = { bvid: 'BV1', cid: 7, p: 1, duration: 300, title: 't' }
const frags: Fragment[] = Array.from({ length: 60 }, (_, i) => ({ index: i, start: 5 * i, dur: 5, offset: i * 10, size: 10 }))
const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

function mkDeps(over: { settings?: Partial<PublicSettings>; sub?: Cue[] | null; cache?: { cues: Cue[]; covered: [number, number][]; translations?: Record<string, string> }; stt?: () => Promise<SttResult> } = {}) {
  let clock = 0
  const video = { currentTime: 0, paused: false }
  let visible = true
  const status: (string | null)[] = []
  const deps = {
    main: {
      getAudioTrack: vi.fn(async () => ({ url: 'u', backupUrls: [], initRange: [0, 1] as [number, number], indexRange: [2, 3] as [number, number], bandwidth: 1 })),
      getFragments: vi.fn(async () => ({ frags, init: new ArrayBuffer(2) })),
      fetchChunk: vi.fn(async () => new Uint8Array([1, 2, 3]).buffer),
      getSubtitle: vi.fn(async () => over.sub ?? null),
    },
    sw: {
      getSettings: vi.fn(async () => ({ ...pub, ...over.settings })),
      loadCache: vi.fn(async () => ({ translations: {}, ...(over.cache ?? { cues: [], covered: [] }) })),
      stt: vi.fn(over.stt ?? (async () => ({ cues: [{ id: '100', start: 1, end: 2, zh: '你好' }] }) as SttResult)),
      translate: vi.fn(async (req: { cues: { id: string }[] }, onLine: (id: string, vi: string) => void, _signal?: AbortSignal) => {
        req.cues.forEach((c) => onLine(c.id, `vi-${c.id}`))
      }),
    },
    video: () => video,
    overlay: { render: vi.fn(), setStatus: vi.fn((s: string | null) => void status.push(s)), destroy: vi.fn() },
    isVisible: () => visible,
    now: () => clock,
  } satisfies SessionDeps
  const play = async (sec: number) => {
    for (let t = 0; t < sec * 2; t++) {
      clock += 500
      s.tick()
      await flush()
    }
  }
  const s = new Session(info, deps)
  return { s, deps, video, status, play, setVisible: (v: boolean) => (visible = v), advance: (ms: number) => (clock += ms) }
}

describe('Session', () => {
  it('uses Bilibili subtitles and never calls STT (acceptance #3)', async () => {
    const { s, deps, play } = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }] })
    await s.start()
    await play(5)
    expect(deps.sw.stt).not.toHaveBeenCalled()
    expect(deps.main.getAudioTrack).not.toHaveBeenCalled()
    expect(deps.sw.translate).toHaveBeenCalledWith(expect.objectContaining({ key: 'BV1:7', cues: [{ id: '0', zh: '你好' }] }), expect.any(Function), expect.any(AbortSignal))
    s.renderNow()
    expect(deps.overlay.render).toHaveBeenLastCalledWith(expect.objectContaining({ id: '0', vi: 'vi-0' }), 'bilingual', 22)
  })

  it('asks for a Bilibili track in the target language', async () => {
    const a = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }] })
    await a.s.start()
    expect(a.deps.main.getSubtitle).toHaveBeenCalledWith('BV1', 7, 'vi')
    const b = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }], settings: { targetLang: 'English' } })
    await b.s.start()
    expect(b.deps.main.getSubtitle).toHaveBeenCalledWith('BV1', 7, 'en')
    const c = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }], settings: { targetLang: 'Italiano' } })
    await c.s.start()
    expect(c.deps.main.getSubtitle).toHaveBeenCalledWith('BV1', 7, undefined)
  })

  it('reuses cached translations for Bilibili subtitle cues (final review C2)', async () => {
    const { s, deps, play } = mkDeps({
      sub: [{ id: '0', start: 0, end: 2, zh: '你好' }, { id: '200', start: 2, end: 4, zh: '再见' }],
      cache: { cues: [], covered: [], translations: { '0': 'Xin chào', '200': 'Tạm biệt' } },
    })
    await s.start()
    await play(3)
    expect(deps.sw.translate).not.toHaveBeenCalled()
    s.renderNow()
    expect(deps.overlay.render).toHaveBeenLastCalledWith(expect.objectContaining({ id: '0', vi: 'Xin chào' }), 'bilingual', 22)
  })

  it('starts listening after 2 s of visible playback with an urgent first chunk', async () => {
    const { s, deps, play } = mkDeps()
    await s.start()
    await play(1)
    expect(deps.sw.stt).not.toHaveBeenCalled()
    await play(1.5)
    expect(deps.main.fetchChunk).toHaveBeenCalledWith(expect.anything(), expect.anything(), frags, 0, 2)
    expect(deps.sw.stt).toHaveBeenCalledWith(expect.objectContaining({ key: 'BV1:7', offset: 0, audioB64: btoa('\x01\x02\x03') }))
    expect(deps.sw.translate).toHaveBeenCalled()
  })

  it('sends one fragment of audio before the owned range (final review I1)', async () => {
    const { s, deps, play, video } = mkDeps()
    await s.start()
    video.currentTime = 100
    await play(2.5)
    // Plan khẩn cấp ở t=100: sở hữu fragment 20, audio từ fragment 19 tới 21.
    expect(deps.main.fetchChunk).toHaveBeenCalledWith(expect.anything(), expect.anything(), frags, 19, 22)
    expect(deps.sw.stt).toHaveBeenCalledWith(expect.objectContaining({ offset: 95, plan: expect.objectContaining({ ownFrom: 20, ownStart: 100 }) }))
  })

  it('does not listen while the tab is hidden or the video is paused', async () => {
    const { s, deps, play, setVisible, video } = mkDeps()
    await s.start()
    setVisible(false)
    await play(4)
    expect(deps.sw.stt).not.toHaveBeenCalled()
    setVisible(true)
    video.paused = true
    await play(4)
    expect(deps.sw.stt).not.toHaveBeenCalled()
  })

  it('uses the cache without STT when the whole video is covered (acceptance #5, #8)', async () => {
    const { s, deps, play } = mkDeps({ cache: { cues: [{ id: '100', start: 1, end: 2, zh: '你好' }], covered: [[0, 300]] } })
    await s.start()
    await play(4)
    expect(deps.sw.stt).not.toHaveBeenCalled()
    expect(deps.sw.translate).toHaveBeenCalledWith(expect.objectContaining({ cues: [{ id: '100', zh: '你好' }] }), expect.any(Function), expect.any(AbortSignal))
  })

  it('stops listening after a quota error', async () => {
    const { s, deps, play, status } = mkDeps({ stt: async () => ({ error: 'quota', retryAt: 9e15 }) })
    await s.start()
    await play(3)
    const calls = deps.sw.stt.mock.calls.length
    expect(calls).toBeGreaterThan(0)
    expect(status).toContain('Speech-to-text quota used up for today')
    await play(3)
    expect(deps.sw.stt.mock.calls.length).toBe(calls)
  })

  it('stops and tells the user on a fatal STT error (final review I2)', async () => {
    const { s, deps, play, status } = mkDeps({ stt: async () => ({ error: 'http', status: 401, message: 'HTTP 401: invalid key' }) })
    await s.start()
    await play(3)
    const calls = deps.sw.stt.mock.calls.length
    expect(status).toContain('Speech-to-text: API key rejected (HTTP 401). Check the key in Settings.')
    await play(10)
    expect(deps.sw.stt.mock.calls.length).toBe(calls)
  }, 15000)

  it('backs off exponentially on transient STT errors and shows them (final review I2)', async () => {
    const { s, deps, play, status } = mkDeps({ stt: async () => ({ error: 'http', status: 500, message: 'HTTP 500: boom' }) })
    await s.start()
    await play(40)
    // 3 s → 6 s → 12 s → 24 s: tối đa vài lượt (mỗi lượt ≤ 2 request) trong 40 s, thay vì ~26 lượt.
    expect(deps.sw.stt.mock.calls.length).toBeLessThanOrEqual(10)
    expect(status.some((x) => x === 'Speech-to-text: provider error (HTTP 500), retrying')).toBe(true)
  }, 30000)

  it('skips a chunk after 3 failures (final review I2)', async () => {
    const { s, deps, play } = mkDeps()
    const stt = vi.fn(async (r: { plan: { ownFrom: number } }): Promise<SttResult> =>
      r.plan.ownFrom === 0 ? { error: 'http', status: 400, message: 'HTTP 400: bad audio' } : { cues: [] },
    )
    ;(deps.sw as { stt: unknown }).stt = stt
    await s.start()
    await play(40)
    const owned = stt.mock.calls.map(([r]) => r.plan.ownFrom)
    expect(owned.filter((o: number) => o === 0)).toHaveLength(3)
    expect(owned.some((o: number) => o > 0)).toBe(true)
  }, 30000)

  it('stops translating and tells the user on a fatal translation error (final review I2)', async () => {
    const { s, deps, play, status } = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }, { id: '300', start: 3, end: 4, zh: '再见' }] })
    deps.sw.translate.mockImplementation(async () => {
      throw new Error('HTTP 401: invalid key')
    })
    await s.start()
    await play(10)
    expect(deps.sw.translate).toHaveBeenCalledTimes(1)
    expect(status.some((x) => x?.startsWith('Translation: API key rejected'))).toBe(true)
  }, 15000)

  it('names the model when it is no longer available, and stops', async () => {
    const { s, deps, play, status } = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }, { id: '300', start: 3, end: 4, zh: '再见' }] })
    deps.sw.translate.mockImplementation(async () => {
      throw Object.assign(new Error('HTTP 404: No endpoints found'), { status: 404, model: 'old/model' })
    })
    await s.start()
    await play(10)
    expect(deps.sw.translate).toHaveBeenCalledTimes(1)
    expect(status).toContain('Translation: model old/model is no longer available. Pick another model in Settings.')
  }, 15000)

  it('applies display changes without restarting (final review I3)', async () => {
    const { s, deps } = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好', vi: 'Xin chào' }] })
    await s.start()
    s.applyDisplay('vi', 30)
    s.renderNow()
    expect(deps.overlay.render).toHaveBeenLastCalledWith(expect.objectContaining({ id: '0' }), 'vi', 30)
  })

  it('aborts the in-flight translation on destroy (final review I3)', async () => {
    const { s, deps, play } = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }] })
    deps.sw.translate.mockImplementation(() => new Promise(() => {}))
    await s.start()
    await play(1)
    const signal = deps.sw.translate.mock.calls[0][2] as AbortSignal
    expect(signal.aborted).toBe(false)
    s.destroy()
    expect(signal.aborted).toBe(true)
  })

  it('waits longer than the service worker\'s own timeout before calling a stream stalled (slow reasoning models)', async () => {
    const { s, deps, play } = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }] })
    deps.sw.translate.mockImplementation(() => new Promise(() => {}))
    await s.start()
    await play(CHAT_TIMEOUT_MS / 1000 + 1)
    expect(deps.sw.translate).toHaveBeenCalledTimes(1)
    expect((deps.sw.translate.mock.calls[0][2] as AbortSignal).aborted).toBe(false)
  }, 30000)

  it('gives up on a stalled translation stream and retries (final review I4)', async () => {
    const { s, deps, play } = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }] })
    deps.sw.translate.mockImplementation(() => new Promise(() => {}))
    await s.start()
    await play(CHAT_TIMEOUT_MS / 1000 + 20)
    expect(deps.sw.translate.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect((deps.sw.translate.mock.calls[0][2] as AbortSignal).aborted).toBe(true)
  }, 30000)

  it('pads each batch with the title, earlier translations and the lines that follow', async () => {
    const sub = Array.from({ length: 60 }, (_, i) => ({ id: String(i), start: i, end: i + 1, zh: `zh${i}` }))
    const { s, deps, play } = mkDeps({ sub })
    await s.start()
    await play(3)
    const [first, second] = deps.sw.translate.mock.calls.map((c) => c[0] as unknown as TranslateReq)
    expect(first.title).toBe('t')
    expect(first.cues).toHaveLength(TRANSLATE_BATCH)
    expect(first.context).toEqual([])
    expect(first.after).toEqual(sub.slice(TRANSLATE_BATCH, TRANSLATE_BATCH + AFTER_CUES).map((c) => c.zh))
    expect(second.context).toHaveLength(CONTEXT_CUES)
    expect(second.context.at(-1)).toEqual({ zh: `zh${TRANSLATE_BATCH - 1}`, vi: `vi-${TRANSLATE_BATCH - 1}` })
  })

  it('does nothing when disabled for this video', async () => {
    const { s, deps, play } = mkDeps({ settings: { disabledVideos: ['BV1'] } })
    await s.start()
    await play(4)
    expect(deps.sw.loadCache).not.toHaveBeenCalled()
    expect(deps.sw.stt).not.toHaveBeenCalled()
  })

  it('stops retranslating cues the model keeps skipping (Review Focus #4)', async () => {
    const { s, deps, play } = mkDeps({ sub: [{ id: '0', start: 0, end: 2, zh: '你好' }] })
    deps.sw.translate.mockImplementation(async () => {})
    await s.start()
    await play(10)
    expect(deps.sw.translate.mock.calls.length).toBe(2)
    s.renderNow()
    const last = deps.overlay.render.mock.calls.at(-1) as unknown as [Cue, string, number]
    expect(last[0]).toMatchObject({ zh: '你好' })
    expect(last[0].vi).toBeUndefined()
  })

  it('only translates cues inside the lookahead window, and not while hidden (final review C1)', async () => {
    const long: Cue[] = Array.from({ length: 1200 }, (_, i) => ({ id: String(i * 300), start: i * 3, end: i * 3 + 3, zh: `句${i}` }))
    const { s, deps, play, video, setVisible } = mkDeps({ sub: long })
    await s.start()
    setVisible(false)
    await play(3)
    expect(deps.sw.translate).not.toHaveBeenCalled()
    setVisible(true)
    video.currentTime = 10
    video.paused = true
    await play(6)
    const starts = deps.sw.translate.mock.calls.flatMap(([req]) => req.cues.map((c: { id: string }) => Number(c.id) / 100))
    expect(starts.length).toBeGreaterThan(0)
    expect(Math.max(...starts)).toBeLessThan(10 + 90 + 30)
  }, 15000)

  it('ignores late results after destroy (Review Focus #1)', async () => {
    let resolveStt!: (r: SttResult) => void
    const { s, deps, play } = mkDeps({ stt: () => new Promise<SttResult>((r) => (resolveStt = r)) })
    await s.start()
    await play(2.5)
    expect(deps.sw.stt).toHaveBeenCalled()
    s.destroy()
    const renders = deps.overlay.render.mock.calls.length
    resolveStt({ cues: [{ id: '100', start: 1, end: 2, zh: '你好' }] })
    await flush()
    s.renderNow()
    s.tick()
    expect(s.cueCount()).toBe(0)
    expect(deps.overlay.render.mock.calls.length).toBe(renders)
    expect(deps.sw.translate).not.toHaveBeenCalled()
  })
})
