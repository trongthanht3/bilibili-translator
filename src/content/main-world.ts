// Chạy trong MAIN world của trang bilibili.com: mọi request cần cookie/ngữ cảnh trang đi qua đây.
// Không bao giờ chứa API key.
import { bodyToCues, pickSubtitle, type SubtitleEntry } from '../core/bili-subs'
import { buildChunkBytes, parseSidx } from '../core/sidx'
import { signWbi } from '../core/wbi'
import type { MainEvent, MainRequest, MainResponse } from '../shared/messages'
import type { AudioTrack, Cue, Fragment, VideoInfo, Videoshot } from '../shared/types'

export class TrackExpiredError extends Error {
  constructor() {
    super('audio track expired')
    this.name = 'TrackExpiredError'
  }
}

export async function fetchRange(track: AudioTrack, start: number, end: number, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  for (const url of [track.url, ...track.backupUrls]) {
    try {
      const r = await fetchImpl(url, { headers: { Range: `bytes=${start}-${end}` } })
      if (r.ok) return new Uint8Array(await r.arrayBuffer())
    } catch {
      // thử URL kế tiếp
    }
  }
  throw new TrackExpiredError()
}

// ---------- API Bilibili ----------

async function getJson(url: string): Promise<any> {
  const r = await fetch(url, { credentials: 'include' })
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`)
  const j = await r.json()
  if (j.code !== 0) throw new Error(`bilibili code ${j.code}: ${j.message}`)
  return j.data
}

let wbiKeys: { img: string; sub: string; at: number } | null = null

async function getWbiKeys(): Promise<{ img: string; sub: string }> {
  if (wbiKeys && Date.now() - wbiKeys.at < 3600_000) return wbiKeys
  const r = await fetch('https://api.bilibili.com/x/web-interface/nav', { credentials: 'include' })
  const j = await r.json()
  const name = (u: string) => u.slice(u.lastIndexOf('/') + 1).split('.')[0]
  wbiKeys = { img: name(j.data.wbi_img.img_url), sub: name(j.data.wbi_img.sub_url), at: Date.now() }
  return wbiKeys
}

async function signed(base: string, params: Record<string, string | number>): Promise<string> {
  const k = await getWbiKeys()
  return `${base}?${signWbi(params, k.img, k.sub, Math.floor(Date.now() / 1000))}`
}

export function parseVideoUrl(href: string): { bvid: string; p: number } | null {
  const u = new URL(href)
  const m = u.pathname.match(/\/video\/(BV\w+)/)
  if (!m) return null
  return { bvid: m[1], p: Math.max(1, Number(u.searchParams.get('p') ?? 1) || 1) }
}

export async function getVideo(): Promise<VideoInfo | null> {
  const id = parseVideoUrl(location.href)
  if (!id) return null
  const d = await getJson(`https://api.bilibili.com/x/web-interface/view?bvid=${id.bvid}`)
  const page = d.pages?.[id.p - 1] ?? d.pages?.[0]
  return {
    bvid: id.bvid,
    p: id.p,
    cid: page?.cid ?? d.cid,
    duration: page?.duration ?? d.duration,
    title: d.title,
  }
}

function toTrack(a: any): AudioTrack {
  const sb = a.segment_base ?? a.SegmentBase ?? {}
  const init = String(sb.initialization ?? sb.Initialization).split('-').map(Number) as [number, number]
  const index = String(sb.index_range ?? sb.indexRange).split('-').map(Number) as [number, number]
  return {
    url: a.base_url ?? a.baseUrl,
    backupUrls: a.backup_url ?? a.backupUrl ?? [],
    initRange: init,
    indexRange: index,
    bandwidth: a.bandwidth,
  }
}

export function lowestAudio(dash: any): AudioTrack {
  const list = [...(dash?.audio ?? [])].sort((x: any, y: any) => x.bandwidth - y.bandwidth)
  if (!list.length) throw new Error('video has no DASH audio stream')
  return toTrack(list[0])
}

/** Luồng hình cho OCR: AVC (codecid 7, Chrome giải mã chắc chắn) nhỏ nhất mà vẫn ≥ 360p để chữ đủ nét. */
export function smallVideo(dash: any): AudioTrack {
  const all = [...(dash?.video ?? [])].sort((x: any, y: any) => x.bandwidth - y.bandwidth)
  const avc = all.filter((v: any) => v.codecid === 7)
  const pick = avc.find((v: any) => v.height >= 360) ?? avc[avc.length - 1] ?? all[0]
  if (!pick) throw new Error('video has no DASH video stream')
  return { ...toTrack(pick), video: true }
}

let playinfoUsable = true

async function dashOf(bvid: string, cid: number, pick: (dash: any) => AudioTrack): Promise<AudioTrack> {
  const pi = (window as any).__playinfo__
  if (playinfoUsable && pi?.data?.dash) {
    const t = pick(pi.data.dash)
    if (t.url.includes(`/${cid}-`)) return t
  }
  const url = await signed('https://api.bilibili.com/x/player/wbi/playurl', { bvid, cid, fnval: 16, fourk: 0 })
  const d = await getJson(url)
  return pick(d.dash)
}

export const getAudioTrack = (bvid: string, cid: number) => dashOf(bvid, cid, lowestAudio)
export const getVideoTrack = (bvid: string, cid: number) => dashOf(bvid, cid, smallVideo)

// Track đã làm mới khi URL cũ hết hạn: url gốc → track mới (byte range giữ nguyên vì cùng file).
const refreshed = new Map<string, AudioTrack>()
let currentIds: { bvid: string; cid: number } | null = null

async function rangeWithRefresh(track: AudioTrack, start: number, end: number): Promise<Uint8Array> {
  const t = refreshed.get(track.url) ?? track
  try {
    return await fetchRange(t, start, end)
  } catch (e) {
    if (!(e instanceof TrackExpiredError) || !currentIds) throw e
    playinfoUsable = false
    const fresh = await (track.video ? getVideoTrack : getAudioTrack)(currentIds.bvid, currentIds.cid)
    refreshed.set(track.url, fresh)
    return fetchRange(fresh, start, end)
  }
}

export async function getFragments(track: AudioTrack): Promise<{ frags: Fragment[]; init: ArrayBuffer }> {
  const head = await rangeWithRefresh(track, 0, track.indexRange[1])
  const init = head.slice(track.initRange[0], track.initRange[1] + 1)
  const box = head.slice(track.indexRange[0], track.indexRange[1] + 1)
  return { frags: parseSidx(box, track.indexRange[0]), init: init.buffer }
}

export async function fetchChunk(track: AudioTrack, init: ArrayBuffer, frags: Fragment[], from: number, to: number): Promise<ArrayBuffer> {
  const last = frags[to - 1]
  const body = await rangeWithRefresh(track, frags[from].offset, last.offset + last.size - 1)
  return buildChunkBytes(new Uint8Array(init), body).buffer as ArrayBuffer
}

export async function getSubtitle(bvid: string, cid: number, targetCode?: string): Promise<Cue[] | null> {
  const d = await getJson(await signed('https://api.bilibili.com/x/player/wbi/v2', { bvid, cid }))
  const list: SubtitleEntry[] = d?.subtitle?.subtitles ?? []
  const pick = pickSubtitle(list, targetCode)
  console.debug('[BLT] subtitle', pick?.lan ?? 'none', 'need_login_subtitle=', d?.need_login_subtitle)
  if (!pick) return null
  const r = await fetch(pick.url)
  const j = await r.json()
  return bodyToCues(j.body ?? [], pick.translate)
}

/** Ảnh xem trước (sprite) của video, không cần đăng nhập. Mảng index có phần tử đầu thừa nên số khung = length - 1. */
export async function getVideoshot(bvid: string, cid: number): Promise<Videoshot | null> {
  const d = await getJson(`https://api.bilibili.com/x/player/videoshot?bvid=${bvid}&cid=${cid}&index=1`)
  if (!d?.image?.length) return null
  const per = d.img_x_len * d.img_y_len
  const count = Math.min(Math.max(0, (d.index?.length ?? 0) - 1) || per * d.image.length, per * d.image.length)
  return { image: d.image, cols: d.img_x_len, rows: d.img_y_len, w: d.img_x_size, h: d.img_y_size, count }
}

// ---------- RPC ----------

const methods: Record<string, (...args: any[]) => Promise<unknown>> = {
  getVideo,
  getAudioTrack: async (bvid: string, cid: number) => {
    currentIds = { bvid, cid }
    return getAudioTrack(bvid, cid)
  },
  getVideoTrack,
  getFragments,
  fetchChunk,
  getSubtitle,
  getVideoshot,
}

function post(msg: MainResponse | MainEvent, transfer: Transferable[] = []) {
  window.postMessage(msg, location.origin, transfer)
}

function install() {
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window) return
    const m = ev.data as MainRequest
    if (!m || m.source !== 'blt-iso' || typeof m.id !== 'number') return
    const fn = methods[m.method]
    if (!fn) return post({ source: 'blt-main', id: m.id, error: `unknown method ${m.method}` })
    try {
      const result = await fn(...(m.args ?? []))
      post({ source: 'blt-main', id: m.id, result }, result instanceof ArrayBuffer ? [result] : [])
    } catch (e) {
      post({ source: 'blt-main', id: m.id, error: String((e as Error)?.message ?? e) })
    }
  })

  let last = ''
  const check = async () => {
    if (location.href === last) return
    last = location.href
    let video: VideoInfo | null = null
    try {
      video = await getVideo()
    } catch (e) {
      console.debug('[BLT] getVideo failed', e)
    }
    post({ source: 'blt-main', event: 'navigate', video })
  }
  const start = () => {
    void check()
    setInterval(check, 500)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true })
  else start()
}

if (typeof window !== 'undefined' && typeof location !== 'undefined' && location.host.endsWith('bilibili.com')) install()
