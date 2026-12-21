import { CHAT_TIMEOUT_MS } from '../background/groq'
import { CueStore } from '../core/cue-store'
import { isModelGone } from '../core/model-pool'
import { Scheduler } from '../core/scheduler'
import type { CacheResult, SttResult, TranslateReq } from '../shared/messages'
import { AUTOSTART_PLAYED_SEC, SCHED_DEFAULTS, sourceKey, targetLangInfo, videoKey } from '../shared/settings'
import type { AudioTrack, ChunkPlan, Cue, Fragment, OcrSheets, PublicSettings, VideoInfo, Videoshot } from '../shared/types'
import { setUiLang, t as tx } from '../shared/i18n'
import type { Overlay } from './overlay'

export interface SessionDeps {
  main: {
    getAudioTrack(b: string, c: number): Promise<AudioTrack>
    getVideoTrack(b: string, c: number): Promise<AudioTrack>
    getFragments(t: AudioTrack): Promise<{ frags: Fragment[]; init: ArrayBuffer }>
    fetchChunk(t: AudioTrack, init: ArrayBuffer, f: Fragment[], from: number, to: number): Promise<ArrayBuffer>
    getSubtitle(b: string, c: number, targetCode?: string): Promise<Cue[] | null>
    getVideoshot(b: string, c: number): Promise<Videoshot | null>
  }
  sw: {
    getSettings(): Promise<PublicSettings>
    loadCache(key: string): Promise<CacheResult>
    stt(r: { key: string; plan: ChunkPlan; offset: number; audioB64: string; wavB64?: string; ocr?: OcrSheets }): Promise<SttResult>
    /** Mô tả bối cảnh video ('' khi lỗi). */
    videoContext(r: { key: string; title: string; shot: Videoshot }): Promise<string>
    /** Reject khi lỗi (message 'quota' nếu hết quota dịch). */
    translate(r: TranslateReq, onLine: (id: string, vi: string) => void, signal: AbortSignal): Promise<void>
  }
  /** Đổi audio đoạn (m4a) sang WAV cho tính năng nhận diện người nói. Thiếu thì tính năng bị bỏ qua. */
  toWav?(buf: ArrayBuffer): Promise<ArrayBuffer>
  /** Cắt dải phụ đề in cứng từ đoạn luồng hình [from, to) (nguồn phụ đề OCR). */
  ocrSheets(buf: ArrayBuffer, from: number, to: number): Promise<OcrSheets>
  /** Bilibili có thể thay thẻ <video>, nên đọc qua getter. */
  video(): { currentTime: number; paused: boolean } | null
  overlay: Pick<Overlay, 'render' | 'setStatus' | 'destroy'>
  isVisible(): boolean
  now(): number
}

const MAX_TICK_PLAY_SEC = 1
const ERROR_BACKOFF_MS = 3000
const MAX_BACKOFF_MS = 300_000
const MAX_CHUNK_FAILURES = 3
/** Lỗi không tự hết: key sai, hết tiền, không có quyền, model không còn. */
const isFatal = (status: number, message: string) => [401, 402, 403].includes(status) || isModelGone(status, message)
const backoffMs = (n: number) => Math.min(MAX_BACKOFF_MS, ERROR_BACKOFF_MS * 2 ** Math.max(0, n - 1))
const shortMsg = (m: string) => m.split(/\r?\n/)[0].slice(0, 60)
/** Câu báo lỗi trên player: nói rõ phần nào (nghe / dịch), lỗi gì, model nào. */
function errorText(task: 'stt' | 'ocr' | 'tr', status: number, message: string, model?: string): string {
  const key = isModelGone(status, message)
    ? 'errModel'
    : status === 401
      ? 'errKey'
      : status === 402
        ? 'errCredit'
        : status === 403
          ? 'errDenied'
          : status >= 500
            ? 'errServer'
            : null
  if (!key) return tx(task === 'stt' ? 'sttError' : task === 'ocr' ? 'ocrError' : 'trError', { err: shortMsg(message) })
  return tx(key, { task: tx(task === 'stt' ? 'taskStt' : task === 'ocr' ? 'taskOcr' : 'taskTr'), status, model: model ?? '?' })
}
export const TRANSLATE_BATCH = 40
/**
 * Stream dịch không xong sau ngần này thì coi như treo: hủy và thử lại. Phải dài hơn timeout của SW
 * (model có reasoning có thể im lặng lâu), để lỗi thật của SW kịp báo về trước.
 */
const TRANSLATE_STALL_MS = CHAT_TIMEOUT_MS + 10_000
const MAX_TRANSLATE_ATTEMPTS = 2
export const CONTEXT_CUES = 10
/** Số câu gốc phía sau lô gửi kèm, để câu bị Whisper cắt ở cuối lô không bị dịch cụt. */
export const AFTER_CUES = 6
/** Chỉ dịch trong cửa sổ chạy trước (cộng một đoạn dư), để không đốt quota dịch cả video. */
const TRANSLATE_AHEAD_SEC = SCHED_DEFAULTS.lookaheadSec + 5 * SCHED_DEFAULTS.chunkFrags

export function toBase64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000)))
  return btoa(s)
}

/** WAV 16 kHz mono 16-bit (model nghe giọng không nhận m4a). decodeAudioData tự lấy mẫu lại theo sampleRate của context. */
export async function toWav16k(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const rate = 16000
  const a = await new OfflineAudioContext(1, 1, rate).decodeAudioData(buf.slice(0))
  const n = a.length
  const out = new DataView(new ArrayBuffer(44 + n * 2))
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'), out.setUint32(4, 36 + n * 2, true), str(8, 'WAVEfmt '), out.setUint32(16, 16, true)
  out.setUint16(20, 1, true), out.setUint16(22, 1, true), out.setUint32(24, rate, true), out.setUint32(28, rate * 2, true)
  out.setUint16(32, 2, true), out.setUint16(34, 16, true), str(36, 'data'), out.setUint32(40, n * 2, true)
  const chans = Array.from({ length: a.numberOfChannels }, (_, c) => a.getChannelData(c))
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, chans.reduce((s, ch) => s + ch[i], 0) / chans.length))
    out.setInt16(44 + i * 2, v * 0x7fff, true)
  }
  return out.buffer
}

export class Session {
  private store = new CueStore()
  private key: string
  private dead = false
  private ready = false
  private mode: 'idle' | 'subtitle' | 'audio' = 'idle'
  private settings: PublicSettings | null = null
  private scheduler: Scheduler | null = null
  private track: AudioTrack | null = null
  private init: ArrayBuffer | null = null
  private frags: Fragment[] = []
  /** Luồng hình khi nguồn phụ đề là OCR; null = nghe giọng nói. */
  private vtrack: { track: AudioTrack; init: ArrayBuffer; frags: Fragment[] } | null = null

  private played = 0
  private lastTick: number | null = null
  private sttActive = 0
  private sttBlockedUntil = 0
  private quotaStopped = false
  private translating = false
  private trAbort: AbortController | null = null
  private trStartedAt = 0
  private trSeq = 0
  private translateBlockedUntil = 0
  private attempts = new Map<string, number>()
  private lastStatus: string | null | undefined = undefined
  private fatalStatus: string | null = null
  private sttFatal = false
  private sttErrors = 0
  private sttErrorStatus: string | null = null
  private chunkFailures = new Map<number, number>()
  private translateFatal = false
  private trErrors = 0
  private trErrorStatus: string | null = null
  /** Bối cảnh video: undefined = đang lấy (chưa dịch để lô đầu có bối cảnh). */
  private videoCtx: string | undefined = ''

  constructor(
    private info: VideoInfo,
    private deps: SessionDeps,
  ) {
    this.key = videoKey(info)
  }

  async start(): Promise<void> {
    try {
      const s = await this.deps.sw.getSettings()
      if (this.dead) return
      this.settings = s
      setUiLang(s.uiLang)
      if (!s.enabled || s.disabledVideos.includes(this.info.bvid)) return
      this.setStatus(tx('preparing'))
      // Chỉ nguồn Bilibili lấy phụ đề Bilibili (sub AI cũng là nghe giọng, không phải chữ trên hình).
      let sub: Cue[] | null = null
      if (s.source === 'bilibili') {
        try {
          sub = await this.deps.main.getSubtitle(this.info.bvid, this.info.cid, targetLangInfo(s.targetLang).code)
        } catch (e) {
          console.debug('[BLT] getSubtitle failed', e)
        }
        if (this.dead) return
      }
      // Video không có phụ đề Bilibili: nghe giọng nói, dùng chung bản chép với nguồn Nghe.
      this.key = sourceKey(this.key, sub?.length ? 'bilibili' : s.source === 'ocr' ? 'ocr' : 'stt')
      if (s.videoContext) this.loadVideoContext()

      const cache = await this.deps.sw.loadCache(this.key)
      if (this.dead) return
      this.store.upsert(cache.cues)
      if (sub && sub.length) {
        this.store.upsert(sub)
        for (const [id, vi] of Object.entries(cache.translations ?? {})) this.store.setVi(id, vi)
        this.mode = 'subtitle'
        this.ready = true
        this.setStatus(null)
        return
      }

      const track = await this.deps.main.getAudioTrack(this.info.bvid, this.info.cid)
      const { frags, init } = await this.deps.main.getFragments(track)
      if (this.dead) return
      this.track = track
      this.init = init
      this.frags = frags
      if (s.source === 'ocr') {
        const vt = await this.deps.main.getVideoTrack(this.info.bvid, this.info.cid)
        const v = await this.deps.main.getFragments(vt)
        if (this.dead) return
        this.vtrack = { track: vt, ...v }
      }
      this.scheduler = new Scheduler(frags, SCHED_DEFAULTS)
      for (const [a, b] of cache.covered) this.scheduler.markCovered(a, b)
      this.mode = 'audio'
      this.ready = true
    } catch (e) {
      if (this.dead) return
      console.warn('[BLT] session start failed', e)
      this.setStatus(tx('error', { err: shortMsg(String((e as Error)?.message ?? e)) }))
    }
  }

  private loadVideoContext(): void {
    this.videoCtx = undefined
    const done = (text: string) => {
      if (this.dead) return
      this.videoCtx = text
      const v = this.deps.video()
      if (v && this.deps.isVisible()) this.translateMissing(v.currentTime)
    }
    this.deps.main
      .getVideoshot(this.info.bvid, this.info.cid)
      .then((shot) => (shot ? this.deps.sw.videoContext({ key: this.key, title: this.info.title, shot }) : ''))
      .then(done, (e) => {
        console.warn('[BLT] video context failed', e)
        done('')
      })
  }

  tick(): void {
    if (this.dead || !this.ready) return
    const v = this.deps.video()
    if (!v) return
    const now = this.deps.now()
    const visible = this.deps.isVisible()
    if (this.lastTick !== null && !v.paused && visible) {
      this.played += Math.min(MAX_TICK_PLAY_SEC, Math.max(0, (now - this.lastTick) / 1000))
    }
    this.lastTick = now

    if (this.translating && now - this.trStartedAt > TRANSLATE_STALL_MS) {
      console.warn('[BLT] translate stalled, aborting')
      this.trAbort?.abort()
      this.translating = false
      this.trSeq++ // bỏ qua kết quả muộn của request treo
      this.trErrors++
      this.translateBlockedUntil = now + backoffMs(this.trErrors)
      this.trErrorStatus = tx('trTimeout')
    }
    if (visible) this.translateMissing(v.currentTime)

    if (this.mode === 'audio' && this.scheduler && !this.sttFatal && visible && this.played >= AUTOSTART_PLAYED_SEC) {
      if (this.quotaStopped && now >= this.sttBlockedUntil) this.quotaStopped = false
      if (now >= this.sttBlockedUntil) {
        let job: ChunkPlan | null
        while ((job = this.scheduler.next(v.currentTime))) void this.runJob(job)
      }
    }
    this.updateStatus(v.currentTime)
  }

  renderNow(): void {
    if (this.dead || !this.settings) return
    const v = this.deps.video()
    if (!v) return
    this.deps.overlay.render(this.store.at(v.currentTime), this.settings.displayMode, this.settings.fontSize)
  }

  applyDisplay(displayMode: PublicSettings['displayMode'], fontSize: number): void {
    if (this.settings) this.settings = { ...this.settings, displayMode, fontSize }
  }

  cueCount(): number {
    return this.store.size()
  }

  destroy(): void {
    if (this.dead) return
    this.dead = true
    this.trAbort?.abort()
    this.store.clear()
    this.deps.overlay.destroy()
  }

  private async runJob(plan: ChunkPlan): Promise<void> {
    const sched = this.scheduler!
    this.sttActive++
    try {
      // OCR không cần tiếng, trừ khi nhận diện người nói cần nghe giọng.
      const needAudio = !this.vtrack || !!this.settings?.speakerLabels
      const buf = needAudio ? await this.deps.main.fetchChunk(this.track!, this.init!, this.frags, plan.audioFrom, plan.audioTo) : null
      if (this.dead) return
      let wavB64: string | undefined
      if (buf && this.settings?.speakerLabels && this.deps.toWav) {
        try {
          wavB64 = toBase64(await this.deps.toWav(buf))
        } catch (e) {
          console.warn('[BLT] wav decode failed', e)
        }
      }
      const ocr = this.vtrack ? await this.ocrSheets(this.vtrack, plan) : undefined
      if (this.dead) return
      const r = await this.deps.sw.stt({ key: this.key, plan, offset: this.frags[plan.audioFrom].start, audioB64: buf ? toBase64(buf) : '', wavB64, ocr })
      if (this.dead) return
      if ('error' in r) {
        if (r.error === 'quota') {
          sched.fail(plan)
          this.quotaStopped = true
          this.sttBlockedUntil = r.retryAt
        } else this.sttFailed(plan, r.status, r.message, r.model)
        return
      }
      this.store.upsert(r.cues)
      sched.complete(plan)
      this.sttErrors = 0
      this.sttErrorStatus = null
      const v = this.deps.video()
      if (v && this.deps.isVisible()) this.translateMissing(v.currentTime)
    } catch (e) {
      if (this.dead) return
      this.sttFailed(plan, 0, String((e as Error)?.message ?? e))
    } finally {
      this.sttActive--
      if (!this.dead) {
        const v = this.deps.video()
        if (v) this.updateStatus(v.currentTime)
      }
    }
  }

  /** Ảnh dải phụ đề cho phần sở hữu của đoạn. Lỗi thì ném ra để đoạn được thử lại như lỗi nghe. */
  private async ocrSheets(vt: NonNullable<Session['vtrack']>, plan: ChunkPlan): Promise<OcrSheets> {
    const last = this.frags[this.frags.length - 1]
    const from = this.frags[plan.ownFrom].start
    const to = plan.ownTo < this.frags.length ? this.frags[plan.ownTo].start : last.start + last.dur
    // Fragment hình có ranh giới khác fragment tiếng: lấy mọi fragment hình chạm vào [from, to).
    const a = vt.frags.findIndex((f) => f.start + f.dur > from)
    let b = vt.frags.findIndex((f) => f.start >= to)
    if (a < 0) return { from, step: 0.5, n: 0, per: 1, sheets: [] }
    if (b < 0) b = vt.frags.length
    return this.deps.ocrSheets(await this.deps.main.fetchChunk(vt.track, vt.init, vt.frags, a, b), from, to)
  }

  private sttFailed(plan: ChunkPlan, status: number, message: string, model?: string): void {
    console.warn('[BLT] stt error', status, model, message)
    const sched = this.scheduler!
    if (isFatal(status, message)) {
      sched.fail(plan)
      this.sttFatal = true
      this.fatalStatus = errorText(this.vtrack ? 'ocr' : 'stt', status, message, model)
      return
    }
    const n = (this.chunkFailures.get(plan.ownFrom) ?? 0) + 1
    this.chunkFailures.set(plan.ownFrom, n)
    // Đoạn hỏng mãi (ví dụ Groq từ chối dữ liệu) thì bỏ qua, không thử lại vô hạn.
    if (n >= MAX_CHUNK_FAILURES) sched.complete(plan)
    else sched.fail(plan)
    this.sttErrors++
    this.sttBlockedUntil = this.deps.now() + backoffMs(this.sttErrors)
    this.sttErrorStatus = errorText(this.vtrack ? 'ocr' : 'stt', status, message, model)
  }

  private translateMissing(t: number): void {
    if (this.dead || this.translateFatal || this.translating || this.videoCtx === undefined || this.deps.now() < this.translateBlockedUntil) return
    const cues = this.store
      .missingVi(t - 5, 1000, t + TRANSLATE_AHEAD_SEC)
      .filter((c) => (this.attempts.get(c.id) ?? 0) < MAX_TRANSLATE_ATTEMPTS)
      .slice(0, TRANSLATE_BATCH)
    if (!cues.length) return
    for (const c of cues) this.attempts.set(c.id, (this.attempts.get(c.id) ?? 0) + 1)
    this.translating = true
    this.trStartedAt = this.deps.now()
    const seq = ++this.trSeq
    const ac = new AbortController()
    this.trAbort = ac
    const req: TranslateReq = {
      key: this.key,
      cues: cues.map((c) => (c.spk ? { id: c.id, zh: c.zh, spk: c.spk } : { id: c.id, zh: c.zh })),
      context: this.store.contextBefore(cues[0].start, CONTEXT_CUES),
      after: this.store.zhAfter(cues[cues.length - 1].start, AFTER_CUES),
      title: this.info.title,
      ...(this.videoCtx ? { videoContext: this.videoCtx } : {}),
    }
    this.deps.sw
      .translate(
        req,
        (id, vi) => {
          if (!this.dead) this.store.setVi(id, vi)
        },
        ac.signal,
      )
      .then(() => {
        if (seq !== this.trSeq) return
        this.trErrors = 0
        this.trErrorStatus = null
      })
      .catch((e) => {
        if (this.dead || seq !== this.trSeq) return
        for (const c of cues) this.attempts.set(c.id, (this.attempts.get(c.id) ?? 1) - 1)
        const msg = String((e as Error)?.message ?? e)
        const { status = Number(msg.match(/HTTP (\d+)/)?.[1] ?? 0), model } = e as { status?: number; model?: string }
        console.warn('[BLT] translate error', msg)
        if (msg === 'quota') {
          this.translateBlockedUntil = this.deps.now() + 60_000
          this.trErrorStatus = tx('trQuota')
        } else if (isFatal(status, msg)) {
          this.translateFatal = true
          this.fatalStatus = errorText('tr', status, msg, model)
        } else {
          this.trErrors++
          this.translateBlockedUntil = this.deps.now() + backoffMs(this.trErrors)
          this.trErrorStatus = errorText('tr', status, msg, model)
        }
      })
      .finally(() => {
        if (seq === this.trSeq) this.translating = false
      })
  }

  private updateStatus(t: number): void {
    let s: string | null = null
    const now = this.deps.now()
    if (this.fatalStatus) s = this.fatalStatus
    else if (this.quotaStopped) s = tx('sttQuota')
    else if (this.sttErrorStatus && now < this.sttBlockedUntil) s = this.sttErrorStatus
    else if (this.trErrorStatus && now < this.translateBlockedUntil) s = this.trErrorStatus
    else if (this.sttActive > 0) s = tx(this.vtrack ? 'reading' : 'listening')
    else if (this.translating) s = tx('translating')
    else if (this.mode === 'audio' && this.scheduler) {
      const ahead = Math.round(this.scheduler.aheadSeconds(t))
      s = ahead > 0 ? tx('ahead', { s: ahead }) : null
    }
    this.setStatus(s)
  }

  private setStatus(s: string | null): void {
    if (s === this.lastStatus) return
    this.lastStatus = s
    this.deps.overlay.setStatus(s)
  }
}
