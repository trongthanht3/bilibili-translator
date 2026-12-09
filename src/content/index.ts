// Điểm vào isolated world: quản lý vòng đời Session theo video đang mở.
import { TRANSLATE_PORT, type SttResult, type SwRequest, type TranslateMsg, type TranslateReq } from '../shared/messages'
import type { AudioTrack, Cue, Fragment, PublicSettings, VideoInfo } from '../shared/types'
import { callMain, onMainEvent } from './bridge'
import { Overlay, findPlayerHost } from './overlay'
import { Session, type SessionDeps } from './session'

const TICK_MS = 250
const HOST_WAIT_MS = 15_000

function send<T>(msg: SwRequest): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>
}

function translateViaPort(req: TranslateReq, onLine: (id: string, vi: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: TRANSLATE_PORT })
    let settled = false
    const finish = (err?: string) => {
      if (settled) return
      settled = true
      port.disconnect()
      err ? reject(new Error(err)) : resolve()
    }
    port.onMessage.addListener((m: TranslateMsg) => {
      if ('id' in m) onLine(m.id, m.vi)
      else if ('done' in m) finish()
      else finish(m.error)
    })
    port.onDisconnect.addListener(() => finish('port closed'))
    port.postMessage(req)
  })
}

const main: SessionDeps['main'] = {
  getAudioTrack: (b, c) => callMain<AudioTrack>('getAudioTrack', b, c),
  getFragments: (t) => callMain<{ frags: Fragment[]; init: ArrayBuffer }>('getFragments', t),
  fetchChunk: (t, init, f, from, to) => callMain<ArrayBuffer>('fetchChunk', t, init, f, from, to),
  getSubtitle: (b, c) => callMain<Cue[] | null>('getSubtitle', b, c),
}

const sw: SessionDeps['sw'] = {
  getSettings: () => send<PublicSettings>({ type: 'getSettings' }),
  loadCache: (key) => send({ type: 'loadCache', key }),
  stt: (r) => send<SttResult>({ type: 'stt', ...r }),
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
  overlay = new Overlay(host)
  session = new Session(video, {
    main,
    sw,
    video: findVideo,
    overlay,
    isVisible: () => document.visibilityState === 'visible',
    now: () => Date.now(),
  })
  console.debug('[BLT] session start', video.bvid, video.cid, video.title)
  await session.start()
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

// Đổi cài đặt (văn phong, hiển thị, bật/tắt) → khởi động lại session cho video hiện tại.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings && current) void switchTo(current)
})
