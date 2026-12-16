import { HttpError, ModelPool, QuotaError, isModelGone, withModelPool } from '../core/model-pool'
import { segmentsToCues } from '../core/segments'
import { NumberedLineParser, buildTranslateBody } from '../core/translate'
import type { CacheResult, SttResult, TranslateMsg, TranslateReq } from '../shared/messages'
import { HALLUCINATION_PATTERNS, endpointFor, promptHash, reasoningLadder, withVideoStyle, type StyleInput } from '../shared/settings'
import type { ChunkPlan, PublicSettings, Settings } from '../shared/types'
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
    ctx: Pick<TranslateReq, 'context' | 'after' | 'title'>,
    onLine: (n: number, text: string) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const ep = endpointFor(s, 'translate')
    const ladder = reasoningLadder(ep.baseUrl)
    await withModelPool(trPool(s.translateModels), async (model) => {
      const k = `${ep.baseUrl}|${model}`
      for (let lv = reasoningLevel.get(k) ?? 0; ; lv++) {
        const parser = new NumberedLineParser(zh.length)
        const body = buildTranslateBody(
          model,
          zh.map((z) => ({ zh: z })),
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
      await deps.cache.clearVideo(key, promptHash(s))
    },

    async stt(req: { key: string; plan: ChunkPlan; offset: number; audioB64: string }): Promise<SttResult> {
      const s = await deps.getSettings()
      try {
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
        const cues = segmentsToCues(segs, req.plan, req.offset, HALLUCINATION_PATTERNS)
        const end = Number.isFinite(req.plan.ownEnd)
          ? req.plan.ownEnd
          : segs.length
            ? req.offset + segs[segs.length - 1].end
            : req.plan.ownStart
        await deps.cache.addTranscript(req.key, cues, [req.plan.ownStart, end])
        return { cues }
      } catch (e) {
        if (e instanceof QuotaError) return { error: 'quota', retryAt: e.retryAt }
        const h = e instanceof HttpError ? e : null
        return { error: 'http', status: h?.status ?? 0, message: String((e as Error)?.message ?? e), model: h?.model }
      }
    },

    async translate(req: TranslateReq, emit: (m: TranslateMsg) => void, signal: AbortSignal): Promise<void> {
      const s = withVideoStyle(await deps.getSettings(), bvidOf(req.key))
      const map: Record<string, string> = {}
      try {
        await translateLines(
          s,
          req.cues.map((c) => c.zh),
          req,
          (n, text) => {
            const id = req.cues[n - 1].id
            if (map[id] !== undefined) return
            map[id] = text
            emit({ id, vi: text })
          },
          signal,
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
