import { HttpError, ModelPool, QuotaError, isModelGone, withModelPool } from '../core/model-pool'
import { segmentsToCues } from '../core/segments'
import { NumberedLineParser, buildTranslateBody } from '../core/translate'
import type { CacheResult, SttResult, TranslateMsg, TranslateReq } from '../shared/messages'
import { HALLUCINATION_PATTERNS, endpointFor, promptHash, reasoningLadder, sourceKey, withVideoStyle, type StyleInput } from '../shared/settings'
import type { ChunkPlan, Cue, OcrSheets, PublicSettings, Settings, Videoshot } from '../shared/types'
import { describeVideo, labelSpeakers, readSubtitles, type Character } from './advanced'
import type { VideoCache } from './cache'
import { streamChat, transcribe } from './groq'

export const STYLE_SAMPLE = '兄弟们，今天我们来测评一下这款新出的游戏，真的太离谱了！'

const bvidOf = (key: string) => key.split(':')[0]

export interface HandlerDeps {
  fetchImpl: typeof fetch
  getSettings: () => Promise<Settings>
  cache: VideoCache
  now?: () => number
}

function poolCache(now: () => number) {
  let models = ''
  let pool: ModelPool | null = null
  return (list: string[]) => {
    const k = list.join('\n')
    if (!pool || k !== models) {
      models = k
      pool = new ModelPool(list, now)
    }
    return pool
  }
}

function decodeB64(b: string): Uint8Array {
  return Uint8Array.from(atob(b), (c) => c.charCodeAt(0))
}

export function createHandlers(deps: HandlerDeps) {
  const now = deps.now ?? (() => Date.now())
  const sttPool = poolCache(now)
  const trPool = poolCache(now)
  /** Mức reasoning thấp nhất mà từng (baseUrl, model) chấp nhận; nhớ trong lúc SW còn sống. */
  const reasoningLevel = new Map<string, number>()

  async function translateLines(
    s: Settings & StyleInput,
    zh: string[],
    ctx: Pick<TranslateReq, 'context' | 'after' | 'title' | 'videoContext'>,
    onLine: (n: number, text: string) => void,
    signal?: AbortSignal,
    /** Nhãn người nói theo dòng (tính năng nhận diện người nói). */
    spk: (string | undefined)[] = [],
  ): Promise<void> {
    const ep = endpointFor(s, 'translate')
    const ladder = reasoningLadder(ep.baseUrl)
    await withModelPool(trPool(s.translateModels), async (model) => {
      const k = `${ep.baseUrl}|${model}`
      for (let lv = reasoningLevel.get(k) ?? 0; ; lv++) {
        const parser = new NumberedLineParser(zh.length)
        const body = buildTranslateBody(
          model,
          zh.map((z, i) => ({ zh: z, spk: spk[i] })),
          ctx,
          s,
          ladder[lv],
        )
        try {
          // 400/422 đến từ ensureOk, trước khi có dòng nào được stream, nên thử lại không bị trùng dòng.
          for await (const d of streamChat({ fetchImpl: deps.fetchImpl, ...ep, body, signal })) {
            for (const l of parser.push(d)) onLine(l.n, l.text)
          }
        } catch (e) {
          const rejected = e instanceof HttpError && (e.status === 400 || e.status === 422) && !isModelGone(e.status, e.message)
          if (!rejected || lv + 1 >= ladder.length) throw e
          console.info('[BLT] model không nhận mức reasoning này, thử mức kế', model, JSON.stringify(ladder[lv]), e.message)
          continue
        }
        reasoningLevel.set(k, lv)
        for (const l of parser.end()) onLine(l.n, l.text)
        return
      }
    })
  }

  /** Gọi model nâng cao với reasoning thấp; endpoint không nhận tham số reasoning (400) thì gọi lại không có nó. */
  async function advanced<T>(
    s: Settings,
    run: (ep: { baseUrl: string; apiKey: string }, model: string, reasoning: object) => Promise<T>,
    model = s.advancedModel,
    level = 2,
  ): Promise<T> {
    const ep = endpointFor(s, 'translate')
    try {
      return await run(ep, model, reasoningLadder(ep.baseUrl)[level])
    } catch (e) {
      if (e instanceof HttpError && e.status === 400 && !isModelGone(e.status, e.message)) return run(ep, model, {})
      throw e
    }
  }

  /** Nhãn người nói cho cue của một đoạn. Lỗi thì trả cue không nhãn: tính năng phụ không được chặn phụ đề. */
  async function withSpeakers(s: Settings, key: string, cues: Cue[], wavB64: string, offset: number): Promise<Cue[]> {
    try {
      const known = (await deps.cache.getMeta<Character[]>(key, 'chars')) ?? []
      const r = await advanced(s, (ep, model, reasoning) => labelSpeakers(deps.fetchImpl, ep, model, reasoning, wavB64, cues, offset, known))
      await deps.cache.putMeta(key, 'chars', r.characters)
      return r.cues
    } catch (e) {
      console.warn('[BLT] speaker labels failed', e)
      return cues
    }
  }

  return {
    async getSettings(): Promise<PublicSettings> {
      const { apiKey: _k, translateApiKey: _tk, sttApiKey: _sk, ...pub } = await deps.getSettings()
      return pub
    },

    async loadCache(key: string): Promise<CacheResult> {
      const s = withVideoStyle(await deps.getSettings(), bvidOf(key))
      return deps.cache.load(key, promptHash(s))
    },

    /** Bỏ bản dịch đã lưu của video theo văn phong hiện tại để dịch lại (model/văn phong mới). */
    async clearVideo(key: string): Promise<void> {
      const s = withVideoStyle(await deps.getSettings(), bvidOf(key))
      for (const k of [sourceKey(key, 'stt'), sourceKey(key, 'ocr'), sourceKey(key, 'bilibili')]) await deps.cache.clearVideo(k, promptHash(s))
    },

    async stt(req: { key: string; plan: ChunkPlan; offset: number; audioB64: string; wavB64?: string; ocr?: OcrSheets }): Promise<SttResult> {
      const s = await deps.getSettings()
      try {
        // Nguồn OCR: đọc phụ đề in trên hình, không nghe. Lỗi thì báo như lỗi nghe để session thử lại.
        let cues: Cue[]
        let end = req.plan.ownEnd
        const ocr = req.ocr
        if (ocr) {
          cues = ocr.sheets.length ? await advanced(s, (ep, model, reasoning) => readSubtitles(deps.fetchImpl, ep, model, reasoning, ocr), s.ocrModel, 1) : []
          if (!Number.isFinite(end)) end = ocr.from + ocr.n * ocr.step
        } else {
          const audio = decodeB64(req.audioB64)
          const segs = await withModelPool(sttPool(s.sttModels), (model) =>
            transcribe({
              fetchImpl: deps.fetchImpl,
              ...endpointFor(s, 'stt'),
              model,
              audio,
              language: s.languageMode === 'zh' ? 'zh' : null,
            }),
          )
          cues = segmentsToCues(segs, req.plan, req.offset, HALLUCINATION_PATTERNS)
          if (!Number.isFinite(end)) end = segs.length ? req.offset + segs[segs.length - 1].end : req.plan.ownStart
        }
        if (s.speakerLabels && req.wavB64 && cues.length) cues = await withSpeakers(s, req.key, cues, req.wavB64, req.offset)
        await deps.cache.addTranscript(req.key, cues, [req.plan.ownStart, end])
        return { cues }
      } catch (e) {
        if (e instanceof QuotaError) return { error: 'quota', retryAt: e.retryAt }
        const h = e instanceof HttpError ? e : null
        return { error: 'http', status: h?.status ?? 0, message: String((e as Error)?.message ?? e), model: h?.model }
      }
    },

    /** Mô tả bối cảnh video từ khung hình; lưu theo video. Lỗi thì trả chuỗi rỗng (dịch như bình thường). */
    async videoContext(req: { key: string; title: string; shot: Videoshot }): Promise<string> {
      const cached = await deps.cache.getMeta<string>(req.key, 'ctx')
      if (cached !== undefined) return cached
      const s = await deps.getSettings()
      try {
        const text = await advanced(s, (ep, model, reasoning) => describeVideo(deps.fetchImpl, ep, model, reasoning, req.shot, req.title))
        if (text) await deps.cache.putMeta(req.key, 'ctx', text)
        return text
      } catch (e) {
        console.warn('[BLT] video context failed', e)
        return ''
      }
    },

    async translate(req: TranslateReq, emit: (m: TranslateMsg) => void, signal: AbortSignal): Promise<void> {
      const s = withVideoStyle(await deps.getSettings(), bvidOf(req.key))
      const map: Record<string, string> = {}
      try {
        await translateLines(
          s,
          req.cues.map((c) => c.zh),
          s.videoContext ? req : { ...req, videoContext: undefined },
          (n, text) => {
            const id = req.cues[n - 1].id
            if (map[id] !== undefined) return
            map[id] = text
            emit({ id, vi: text })
          },
          signal,
          s.speakerLabels ? req.cues.map((c) => c.spk) : [],
        )
        emit({ done: true })
      } catch (e) {
        if (e instanceof QuotaError) emit({ error: 'quota' })
        else {
          const h = e instanceof HttpError ? e : null
          emit({ error: String((e as Error)?.message ?? e), status: h?.status, model: h?.model })
        }
      } finally {
        if (Object.keys(map).length) await deps.cache.addTranslations(req.key, promptHash(s), map)
      }
    },

    async testStyle(styleText: string, glossary: string): Promise<string> {
      const s = { ...(await deps.getSettings()), styleText, glossary }
      let out = ''
      await translateLines(s, [STYLE_SAMPLE], { context: [] }, (_n, text) => (out = text))
      if (!out) throw new HttpError(0, 'Model returned no translation', null)
      return out
    },
  }
}

export type Handlers = ReturnType<typeof createHandlers>
