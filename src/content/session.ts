import { CueStore } from '../core/cue-store'
import { Scheduler } from '../core/scheduler'
import type { CacheResult, SttResult, TranslateReq } from '../shared/messages'
import { AUTOSTART_PLAYED_SEC, SCHED_DEFAULTS, videoKey } from '../shared/settings'
import type { AudioTrack, ChunkPlan, Cue, Fragment, PublicSettings, VideoInfo } from '../shared/types'
import type { Overlay } from './overlay'

export interface SessionDeps {
  main: {
    getAudioTrack(b: string, c: number): Promise<AudioTrack>
    getFragments(t: AudioTrack): Promise<{ frags: Fragment[]; init: ArrayBuffer }>
    fetchChunk(t: AudioTrack, init: ArrayBuffer, f: Fragment[], from: number, to: number): Promise<ArrayBuffer>
    getSubtitle(b: string, c: number): Promise<Cue[] | null>
  }
  sw: {
    getSettings(): Promise<PublicSettings>
    loadCache(key: string): Promise<CacheResult>
    stt(r: { key: string; plan: ChunkPlan; offset: number; audioB64: string }): Promise<SttResult>
    /** Reject khi lỗi (message 'quota' nếu hết quota dịch). */
    translate(r: TranslateReq, onLine: (id: string, vi: string) => void): Promise<void>
  }
  /** Bilibili có thể thay thẻ <video>, nên đọc qua getter. */
  video(): { currentTime: number; paused: boolean } | null
  overlay: Pick<Overlay, 'render' | 'setStatus' | 'destroy'>
  isVisible(): boolean
  now(): number
}

const MAX_TICK_PLAY_SEC = 1
const ERROR_BACKOFF_MS = 3000
const TRANSLATE_BATCH = 40
const MAX_TRANSLATE_ATTEMPTS = 2
const CONTEXT_CUES = 4
/** Chỉ dịch trong cửa sổ chạy trước (cộng một đoạn dư), để không đốt quota dịch cả video. */
const TRANSLATE_AHEAD_SEC = SCHED_DEFAULTS.lookaheadSec + 5 * SCHED_DEFAULTS.chunkFrags

export function toBase64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000)))
  return btoa(s)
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

  private played = 0
  private lastTick: number | null = null
  private sttActive = 0
  private sttBlockedUntil = 0
  private quotaStopped = false
  private translating = false
  private translateBlockedUntil = 0
  private attempts = new Map<string, number>()
  private lastStatus: string | null | undefined = undefined
  private errorStatus: string | null = null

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
      if (!s.enabled || s.disabledVideos.includes(this.info.bvid)) return
      this.setStatus('Đang chuẩn bị…')

      const cache = await this.deps.sw.loadCache(this.key)
      if (this.dead) return
      this.store.upsert(cache.cues)

      let sub: Cue[] | null = null
      try {
        sub = await this.deps.main.getSubtitle(this.info.bvid, this.info.cid)
      } catch (e) {
        console.debug('[BLT] getSubtitle failed', e)
      }
      if (this.dead) return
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
      this.scheduler = new Scheduler(frags, SCHED_DEFAULTS)
      for (const [a, b] of cache.covered) this.scheduler.markCovered(a, b)
      this.mode = 'audio'
      this.ready = true
    } catch (e) {
      if (this.dead) return
      console.warn('[BLT] session start failed', e)
      this.errorStatus = `Lỗi: ${(e as Error)?.message ?? e}`
      this.setStatus(this.errorStatus)
    }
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

    if (visible) this.translateMissing(v.currentTime)

    if (this.mode === 'audio' && this.scheduler && visible && this.played >= AUTOSTART_PLAYED_SEC) {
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

  cueCount(): number {
    return this.store.size()
  }

  destroy(): void {
    if (this.dead) return
    this.dead = true
    this.store.clear()
    this.deps.overlay.destroy()
  }

  private async runJob(plan: ChunkPlan): Promise<void> {
    const sched = this.scheduler!
    this.sttActive++
    try {
      const buf = await this.deps.main.fetchChunk(this.track!, this.init!, this.frags, plan.audioFrom, plan.audioTo)
      if (this.dead) return
      const r = await this.deps.sw.stt({ key: this.key, plan, offset: this.frags[plan.audioFrom].start, audioB64: toBase64(buf) })
      if (this.dead) return
      if ('error' in r) {
        sched.fail(plan)
        if (r.error === 'quota') {
          this.quotaStopped = true
          this.sttBlockedUntil = r.retryAt
        } else {
          console.warn('[BLT] stt error', r.message)
          this.sttBlockedUntil = this.deps.now() + ERROR_BACKOFF_MS
        }
        return
      }
      this.store.upsert(r.cues)
      sched.complete(plan)
      const v = this.deps.video()
      if (v && this.deps.isVisible()) this.translateMissing(v.currentTime)
    } catch (e) {
      if (this.dead) return
      console.warn('[BLT] chunk failed', e)
      sched.fail(plan)
      this.sttBlockedUntil = this.deps.now() + ERROR_BACKOFF_MS
    } finally {
      this.sttActive--
      if (!this.dead) {
        const v = this.deps.video()
        if (v) this.updateStatus(v.currentTime)
      }
    }
  }

  private translateMissing(t: number): void {
    if (this.dead || this.translating || this.deps.now() < this.translateBlockedUntil) return
    const cues = this.store
      .missingVi(t - 5, 1000, t + TRANSLATE_AHEAD_SEC)
      .filter((c) => (this.attempts.get(c.id) ?? 0) < MAX_TRANSLATE_ATTEMPTS)
      .slice(0, TRANSLATE_BATCH)
    if (!cues.length) return
    for (const c of cues) this.attempts.set(c.id, (this.attempts.get(c.id) ?? 0) + 1)
    this.translating = true
    const req: TranslateReq = {
      key: this.key,
      cues: cues.map((c) => ({ id: c.id, zh: c.zh })),
      context: this.store.contextBefore(cues[0].start, CONTEXT_CUES),
    }
    this.deps.sw
      .translate(req, (id, vi) => {
        if (!this.dead) this.store.setVi(id, vi)
      })
      .catch((e) => {
        if (this.dead) return
        for (const c of cues) this.attempts.set(c.id, (this.attempts.get(c.id) ?? 1) - 1)
        const quota = String((e as Error)?.message ?? e) === 'quota'
        this.translateBlockedUntil = this.deps.now() + (quota ? 60_000 : ERROR_BACKOFF_MS)
        this.errorStatus = quota ? 'Hết quota dịch, thử lại sau' : null
      })
      .finally(() => {
        this.translating = false
      })
  }

  private updateStatus(t: number): void {
    let s: string | null = null
    if (this.quotaStopped) s = 'Hết quota nghe hôm nay'
    else if (this.errorStatus && this.deps.now() < this.translateBlockedUntil) s = this.errorStatus
    else if (this.sttActive > 0) s = 'Đang nghe…'
    else if (this.translating) s = 'Đang dịch…'
    else if (this.mode === 'audio' && this.scheduler) {
      const ahead = Math.round(this.scheduler.aheadSeconds(t))
      s = ahead > 0 ? `Trước ${ahead}s` : null
    }
    this.setStatus(s)
  }

  private setStatus(s: string | null): void {
    if (s === this.lastStatus) return
    this.lastStatus = s
    this.deps.overlay.setStatus(s)
  }
}
