// Điểm vào isolated world: quản lý vòng đời Session theo video đang mở.
import { TRANSLATE_PORT, type SttResult, type SwRequest, type TranslateMsg, type TranslateReq } from '../shared/messages'
import { DEFAULT_SETTINGS, needsRestart, videoKey } from '../shared/settings'
import type { AudioTrack, Cue, Fragment, PublicSettings, Settings, VideoInfo, Videoshot } from '../shared/types'
import { setUiLang } from '../shared/i18n'
import { callMain, onMainEvent } from './bridge'
import { Overlay, findPlayerHost } from './overlay'
import { subtitleSheets } from './frames'
import { Session, toWav16k, type SessionDeps } from './session'

const TICK_MS = 250
const HOST_WAIT_MS = 15_000

function send<T>(msg: SwRequest): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>
}

function translateViaPort(req: TranslateReq, onLine: (id: string, vi: string) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('aborted'))
    const port = chrome.runtime.connect({ name: TRANSLATE_PORT })
    let settled = false
    const finish = (err?: string, extra?: { status?: number; model?: string }) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      port.disconnect() // SW nhận onDisconnect → hủy stream tới Groq
      err ? reject(Object.assign(new Error(err), extra)) : resolve()
    }
    const onAbort = () => finish('aborted')
    signal.addEventListener('abort', onAbort)
    port.onMessage.addListener((m: TranslateMsg) => {
      if ('id' in m) onLine(m.id, m.vi)
      else if ('done' in m) finish()
      else finish(m.error, { status: m.status, model: m.model })
    })
    port.onDisconnect.addListener(() => finish('port closed'))
    port.postMessage(req)
  })
}

const main: SessionDeps['main'] = {
  getAudioTrack: (b, c) => callMain<AudioTrack>('getAudioTrack', b, c),
  getVideoTrack: (b, c) => callMain<AudioTrack>('getVideoTrack', b, c),
  getFragments: (t) => callMain<{ frags: Fragment[]; init: ArrayBuffer }>('getFragments', t),
  fetchChunk: (t, init, f, from, to) => callMain<ArrayBuffer>('fetchChunk', t, init, f, from, to),
  getSubtitle: (b, c, lang) => callMain<Cue[] | null>('getSubtitle', b, c, lang),
  getVideoshot: (b, c) => callMain<Videoshot | null>('getVideoshot', b, c),
}

const sw: SessionDeps['sw'] = {
  getSettings: () => send<PublicSettings>({ type: 'getSettings' }),
  loadCache: (key) => send({ type: 'loadCache', key }),
  stt: (r) => send<SttResult>({ type: 'stt', ...r }),
  videoContext: (r) => send<string>({ type: 'videoContext', ...r }),
  translate: translateViaPort,
}

const findVideo = () => document.querySelector<HTMLVideoElement>('.bpx-player-container video, #bilibili-player video, video')

let session: Session | null = null
let overlay: Overlay | null = null
let current: VideoInfo | null = null
let generation = 0

async function waitForHost(gen: number): Promise<HTMLElement | null> {
  const t0 = Date.now()
  while (gen === generation && Date.now() - t0 < HOST_WAIT_MS) {
    const host = findPlayerHost(document)
    if (host && findVideo()) return host
    await new Promise((r) => setTimeout(r, 300))
  }
  return null
}

async function switchTo(video: VideoInfo | null) {
  const gen = ++generation
  session?.destroy()
  session = null
  overlay = null
  current = video
  if (!video) return
  const host = await waitForHost(gen)
  if (!host || gen !== generation) return
  const ov = new Overlay(
    host,
    () => void retranslate(video),
    (lang) => void send({ type: 'setTargetLang', lang }),
    (source) => void send({ type: 'setSource', source }),
    (layout) => void send({ type: 'setSubLayout', layout }),
  )
  overlay = ov
  void send<PublicSettings>({ type: 'getSettings' }).then((s) => {
    setUiLang(s.uiLang)
    ov.relabel()
    ov.setLanguage(s.targetLang)
    ov.setSource(s.source)
    ov.setLayout(s)
  }, () => {})
  session = new Session(video, {
    main,
    sw,
    video: findVideo,
    overlay,
    isVisible: () => document.visibilityState === 'visible',
    now: () => Date.now(),
    toWav: toWav16k,
    ocrSheets: subtitleSheets,
  })
  console.debug('[BLT] session start', video.bvid, video.cid, video.title)
  await session.start()
}

/** Nút "Dịch lại": dừng session cũ trước (để nó không ghi bản dịch cũ vào cache), xóa bản dịch, chạy lại. */
async function retranslate(video: VideoInfo) {
  if (!sameVideo(video, current)) return
  ++generation
  session?.destroy()
  session = null
  await send({ type: 'clearVideo', key: videoKey(video) })
  if (sameVideo(video, current)) void switchTo(video)
}

function sameVideo(a: VideoInfo | null, b: VideoInfo | null) {
  return a?.bvid === b?.bvid && a?.cid === b?.cid
}

onMainEvent((video) => {
  if (sameVideo(video, current) && session) return
  void switchTo(video)
})

setInterval(() => session?.tick(), TICK_MS)
document.addEventListener('seeked', () => session?.tick(), true)

const frame = () => {
  if (session && overlay) {
    const host = findPlayerHost(document)
    if (host) overlay.ensureAttached(host)
    session.renderNow()
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

// Đổi cài đặt: hiển thị thì áp dụng ngay; văn phong, model, bật/tắt video này thì khởi động lại session.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings || !current) return
  const oldS = changes.settings.oldValue as Partial<Settings> | undefined
  const newS = changes.settings.newValue as Settings
  if (newS?.uiLang !== oldS?.uiLang) {
    setUiLang(newS?.uiLang)
    overlay?.relabel()
  }
  if (needsRestart(oldS, newS, current.bvid)) void switchTo(current)
  else if (newS) {
    const s = { ...DEFAULT_SETTINGS, ...newS } // bản lưu cũ có thể thiếu khóa mới
    session?.applyDisplay(s.displayMode, s.fontSize)
    overlay?.setLayout(s)
  }
})
