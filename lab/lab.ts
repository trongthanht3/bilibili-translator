// Trang thử văn phong: lấy câu gốc của một video Bilibili rồi dịch bằng đúng code của extension
// (handler dịch, bậc reasoning, prompt, Whisper), để so nhiều văn phong/model cạnh nhau.
import type { VideoCache } from '../src/background/cache'
import { isSttModel, listModels, transcribe } from '../src/background/groq'
import { createHandlers } from '../src/background/handlers'
import { lowestAudio, parseVideoUrl } from '../src/content/main-world'
import { AFTER_CUES, CONTEXT_CUES, TRANSLATE_BATCH } from '../src/content/session'
import { bodyToCues, pickSubtitle, type SubtitleEntry } from '../src/core/bili-subs'
import { segmentsToCues } from '../src/core/segments'
import { buildChunkBytes, parseSidx } from '../src/core/sidx'
import { signWbi } from '../src/core/wbi'
import { DEFAULT_SETTINGS, DEFAULT_TARGET_LANG, HALLUCINATION_PATTERNS, STYLE_PRESETS, TARGET_LANGUAGES, endpointFor } from '../src/shared/settings'
import type { Cue, Settings } from '../src/shared/types'

type Field = HTMLInputElement | HTMLTextAreaElement
const $ = <T extends HTMLElement = Field>(id: string) => document.getElementById(id) as T
const val = (id: string) => $(id).value.trim()
const fetchImpl: typeof fetch = (...a) => fetch(...a)
const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
const secs = (ms: number) => (ms ? `${(ms / 1000).toFixed(1)}s` : '-')

// ---------- form, lưu vào localStorage ----------

const DEFAULTS: Record<string, string> = {
  trBase: DEFAULT_SETTINGS.baseUrl,
  trModel: DEFAULT_SETTINGS.translateModels[0],
  sttModel: DEFAULT_SETTINGS.sttModels[0],
  minutes: '3',
  style: STYLE_PRESETS.natural.text,
  targetLang: DEFAULT_TARGET_LANG,
}
const set = (id: string, v: string) => {
  $(id).value = v
  localStorage.setItem(`lab.${id}`, v)
}
$('langList').replaceChildren(...TARGET_LANGUAGES.map((l) => Object.assign(document.createElement('option'), { value: l.name, label: l.en })))
for (const id of ['trBase', 'trKey', 'trModel', 'sttBase', 'sttKey', 'sttModel', 'targetLang', 'url', 'minutes', 'sessdata', 'style', 'glossary']) {
  $(id).value = localStorage.getItem(`lab.${id}`) ?? DEFAULTS[id] ?? ''
  $(id).addEventListener('change', () => localStorage.setItem(`lab.${id}`, $(id).value))
}

const preset = $<HTMLSelectElement>('preset')
preset.add(new Option('— tự viết —', ''))
for (const [id, p] of Object.entries(STYLE_PRESETS)) preset.add(new Option(p.label, id))
preset.addEventListener('change', () => {
  const p = STYLE_PRESETS[preset.value as keyof typeof STYLE_PRESETS]
  if (p) set('style', p.text)
})
$('style').addEventListener('input', () => (preset.value = ''))

/** Settings giả cho handler của extension: dịch dùng kết nối chính, nghe dùng kết nối riêng (trống = như dịch). */
function settings(style = val('style'), glossary = val('glossary'), model = val('trModel')): Settings {
  const url = (id: string) => val(id).replace(/\/+$/, '')
  return {
    ...DEFAULT_SETTINGS,
    baseUrl: url('trBase'),
    apiKey: val('trKey'),
    sttBaseUrl: url('sttBase'),
    sttApiKey: val('sttKey'),
    translateModels: [model],
    sttModels: [val('sttModel')],
    targetLang: val('targetLang') || DEFAULT_TARGET_LANG,
    profiles: [{ id: 'lab', name: 'lab', text: style, glossary }],
    defaultProfileId: 'lab',
    videoProfiles: {},
  }
}

async function loadModels() {
  const s = settings()
  const fill = (id: string, ids: string[]) => $(id).replaceChildren(...ids.map((v) => new Option(v, v)))
  await Promise.all([
    listModels({ fetchImpl, ...endpointFor(s, 'translate') }).then((ids) => fill('trList', ids.filter((m) => !isSttModel(m))), () => {}),
    listModels({ fetchImpl, ...endpointFor(s, 'stt') }).then((ids) => fill('sttList', ids.filter(isSttModel)), () => {}),
  ])
}
for (const id of ['trBase', 'trKey', 'sttBase', 'sttKey']) $(id).addEventListener('change', () => void loadModels())
void loadModels()

// ---------- Bilibili (qua /proxy của dev server) ----------

async function bili(url: string, range?: string): Promise<Response> {
  const headers: Record<string, string> = { 'x-sessdata': val('sessdata') }
  if (range) headers.Range = range
  const r = await fetch(`/proxy?url=${encodeURIComponent(url)}`, { headers })
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`)
  return r
}

async function biliData(url: string): Promise<any> {
  const j = await (await bili(url)).json()
  if (j.code !== 0) throw new Error(`Bilibili ${j.code}: ${j.message}`)
  return j.data
}

async function signed(base: string, params: Record<string, string | number>): Promise<string> {
  // Chưa đăng nhập thì nav trả code -101 nhưng vẫn có wbi_img.
  const nav = await (await bili('https://api.bilibili.com/x/web-interface/nav')).json()
  const name = (u: string) => u.slice(u.lastIndexOf('/') + 1).split('.')[0]
  return `${base}?${signWbi(params, name(nav.data.wbi_img.img_url), name(nav.data.wbi_img.sub_url), Math.floor(Date.now() / 1000))}`
}

/** Mỗi lần gửi Whisper khoảng ngần này giây âm thanh. */
const STT_CHUNK_SEC = 120

async function transcribeAudio(bvid: string, cid: number, limitSec: number, progress: (s: string) => void): Promise<Cue[]> {
  const pd = await biliData(await signed('https://api.bilibili.com/x/player/wbi/playurl', { bvid, cid, fnval: 16, fourk: 0 }))
  const t = lowestAudio(pd.dash)
  const head = new Uint8Array(await (await bili(t.url, `bytes=0-${t.indexRange[1]}`)).arrayBuffer())
  const init = head.slice(t.initRange[0], t.initRange[1] + 1)
  const frags = parseSidx(head.slice(t.indexRange[0], t.indexRange[1] + 1), t.indexRange[0])
  const stop = frags.findIndex((f) => f.start >= limitSec)
  const end = stop < 0 ? frags.length : stop
  const s = settings()
  const out: Cue[] = []
  for (let a = 0; a < end; ) {
    let b = a + 1
    while (b < end && frags[b].start - frags[a].start < STT_CHUNK_SEC) b++
    const last = frags[b - 1]
    progress(`Đang nghe ${fmt(frags[a].start)}–${fmt(last.start + last.dur)}…`)
    const body = new Uint8Array(await (await bili(t.url, `bytes=${frags[a].offset}-${last.offset + last.size - 1}`)).arrayBuffer())
    const segs = await transcribe({ fetchImpl, ...endpointFor(s, 'stt'), model: val('sttModel'), audio: buildChunkBytes(init, body), language: 'zh' })
    const plan = { audioFrom: a, ownFrom: a, ownTo: b, audioTo: b, ownStart: frags[a].start, ownEnd: b < frags.length ? frags[b].start : Infinity }
    out.push(...segmentsToCues(segs, plan, frags[a].start, HALLUCINATION_PATTERNS))
    a = b
  }
  return out
}

/** Câu gốc của N phút đầu: sub tiếng Trung của Bilibili nếu có, không thì nghe bằng Whisper. */
async function loadSource(progress: (s: string) => void): Promise<{ title: string; source: string; cues: Cue[] }> {
  const id = parseVideoUrl(val('url'))
  if (!id) throw new Error('Link không có mã BV…')
  const limit = Math.max(1, Number(val('minutes')) || 3) * 60
  const v = await biliData(`https://api.bilibili.com/x/web-interface/view?bvid=${id.bvid}`)
  const cid: number = (v.pages?.[id.p - 1] ?? v.pages?.[0])?.cid ?? v.cid
  progress(`${v.title}: đang tìm phụ đề…`)
  const d = await biliData(await signed('https://api.bilibili.com/x/player/wbi/v2', { bvid: id.bvid, cid }))
  // Không truyền ngôn ngữ đích: lab luôn cần câu gốc tiếng Trung để so bản dịch.
  const pick = pickSubtitle((d?.subtitle?.subtitles ?? []) as SubtitleEntry[])
  if (pick) {
    const j = await (await bili(pick.url)).json()
    return { title: v.title, source: `phụ đề Bilibili (${pick.lan})`, cues: bodyToCues(j.body ?? [], true).filter((c) => c.start < limit) }
  }
  const note = d?.need_login_subtitle ? ' (video có sub nhưng cần SESSDATA)' : ''
  return { title: v.title, source: `nghe bằng ${val('sttModel')}${note}`, cues: await transcribeAudio(id.bvid, cid, limit, progress) }
}

// ---------- dịch ----------

interface Run {
  model: string
  lang: string
  style: string
  glossary: string
  vi: Record<string, string>
  meta: string
}

let cues: Cue[] = []
let title = ''
const runs: Run[] = []
const noCache: VideoCache = {
  load: async () => ({ cues: [], covered: [], translations: {} }),
  addTranscript: async () => {},
  addTranslations: async () => {},
  clearVideo: async () => {},
  getMeta: async () => undefined,
  putMeta: async () => {},
  prune: async () => {},
}

/** Dịch như session của extension: từng lô TRANSLATE_BATCH câu, kèm tiêu đề, CONTEXT_CUES câu đã dịch trước và AFTER_CUES câu gốc sau. */
async function translateRun(run: Run) {
  const s = { ...settings(run.style, run.glossary, run.model), targetLang: run.lang }
  let reasoning = ''
  const spy: typeof fetch = async (u, init) => {
    if (typeof init?.body === 'string') {
      const j = JSON.parse(init.body)
      reasoning = JSON.stringify(j.reasoning ?? j.reasoning_effort ?? 'mặc định')
    }
    return fetch(u, init)
  }
  const h = createHandlers({ fetchImpl: spy, getSettings: async () => s, cache: noCache })
  const t0 = performance.now()
  let first = 0
  let err = ''
  for (let i = 0; i < cues.length && !err; i += TRANSLATE_BATCH) {
    const context = cues
      .slice(0, i)
      .filter((c) => run.vi[c.id] !== undefined)
      .slice(-CONTEXT_CUES)
      .map((c) => ({ zh: c.zh, vi: run.vi[c.id] }))
    const batch = cues.slice(i, i + TRANSLATE_BATCH).map((c) => ({ id: c.id, zh: c.zh }))
    const after = cues.slice(i + TRANSLATE_BATCH, i + TRANSLATE_BATCH + AFTER_CUES).map((c) => c.zh)
    await h.translate(
      { key: 'lab:0', cues: batch, context, after, title },
      (m) => {
        if ('id' in m) {
          run.vi[m.id] = m.vi
          first ||= performance.now() - t0
          schedule()
        } else if ('error' in m) err = m.error
      },
      new AbortController().signal,
    )
  }
  const done = Object.keys(run.vi).length
  run.meta = `${err ? `Lỗi: ${err} · ` : ''}câu đầu ${secs(first)} · xong ${secs(performance.now() - t0)} · ${done}/${cues.length} câu · reasoning ${reasoning}`
  render()
}

// ---------- bảng ----------

function el(tag: string, cls = '', text = ''): HTMLElement {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

function render() {
  const table = $<HTMLTableElement>('table')
  table.replaceChildren()
  if (!cues.length) return
  const head = table.createTHead().insertRow()
  head.append(el('th'), el('th', '', 'Câu gốc'))
  runs.forEach((r, k) => {
    const th = el('th', '', `#${k + 1} ${r.model} → ${r.lang}`)
    const style = el('div', 'meta', r.style.length > 90 ? `${r.style.slice(0, 90)}…` : r.style)
    style.title = r.glossary ? `${r.style}\n\nThuật ngữ:\n${r.glossary}` : r.style
    const acts = el('div', 'acts')
    const reuse = el('button', '', '↩ Dùng lại')
    reuse.onclick = () => {
      set('style', r.style)
      set('glossary', r.glossary)
      set('trModel', r.model)
      set('targetLang', r.lang)
      preset.value = ''
    }
    const del = el('button', '', '×')
    del.onclick = () => {
      runs.splice(runs.indexOf(r), 1)
      render()
    }
    acts.append(reuse, del)
    th.append(el('div', 'meta', r.meta), style, acts)
    head.append(th)
  })
  const body = table.createTBody()
  for (const c of cues) {
    const tr = body.insertRow()
    tr.append(el('td', 't', fmt(c.start)), el('td', 'zh', c.zh))
    for (const r of runs) {
      const v = r.vi[c.id]
      tr.append(v === undefined ? el('td', 'miss', '…') : el('td', '', v))
    }
  }
}

let pending = false
function schedule() {
  if (pending) return
  pending = true
  requestAnimationFrame(() => {
    pending = false
    render()
  })
}

// ---------- nút ----------

function status(id: string, text: string, isErr = false) {
  $(id).textContent = text
  $(id).classList.toggle('err', isErr)
}

const loadBtn = $<HTMLButtonElement>('load')
const runBtn = $<HTMLButtonElement>('run')

loadBtn.onclick = async () => {
  loadBtn.disabled = true
  try {
    const r = await loadSource((s) => status('srcStatus', s))
    cues = r.cues
    title = r.title
    runs.length = 0
    status('srcStatus', `${r.title}\n${cues.length} câu, lấy từ ${r.source}.`)
    runBtn.disabled = !cues.length
    render()
  } catch (e) {
    status('srcStatus', String((e as Error)?.message ?? e), true)
  } finally {
    loadBtn.disabled = false
  }
}

runBtn.onclick = async () => {
  const run: Run = { model: val('trModel'), lang: val('targetLang') || DEFAULT_TARGET_LANG, style: val('style'), glossary: val('glossary'), vi: {}, meta: 'Đang dịch…' }
  runs.push(run)
  render()
  status('runStatus', '')
  try {
    await translateRun(run)
  } catch (e) {
    run.meta = `Lỗi: ${String((e as Error)?.message ?? e)}`
    render()
  }
}
