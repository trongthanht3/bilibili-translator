import { isSttModel, listModels } from '../background/groq'
import type { TestStyleResult } from '../shared/messages'
import { DEFAULT_TARGET_LANG, TARGET_LANGUAGES, endpointFor, loadSettings, newProfileId, saveSettings } from '../shared/settings'
import type { Settings, StyleProfile } from '../shared/types'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

let savedTimer: ReturnType<typeof setTimeout> | undefined
function flashSaved() {
  const el = $('saved')
  el.classList.add('show')
  clearTimeout(savedTimer)
  savedTimer = setTimeout(() => el.classList.remove('show'), 1200)
}

async function save(p: Partial<Settings>) {
  await saveSettings(p)
  flashSaved()
}

function bindText(id: string, get: (s: Settings) => string, set: (v: string) => Partial<Settings>, s: Settings, after?: () => void) {
  const el = $<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id)
  el.value = get(s)
  el.addEventListener('change', async () => {
    await save(set(el.value.trim()))
    after?.()
  })
}

let modelsGen = 0
/** Gợi ý model (datalist) từ GET /models của kết nối dịch và kết nối nghe. Vẫn gõ tay được. */
async function loadModelLists() {
  const gen = ++modelsGen
  const status = $('modelStatus')
  status.textContent = 'Đang tải danh sách model…'
  const s = await loadSettings()
  const tr = endpointFor(s, 'translate')
  const stt = endpointFor(s, 'stt')
  const same = tr.baseUrl === stt.baseUrl && tr.apiKey === stt.apiKey
  const pick = (ids: string[], wantStt: boolean) => {
    const f = ids.filter((id) => isSttModel(id) === wantStt)
    return f.length ? f : ids
  }
  const fill = (id: string, ids: string[]) => $(id).replaceChildren(...ids.map((v) => new Option(v, v)))
  try {
    const [trIds, sttIds] = await Promise.all([
      listModels({ fetchImpl: (...a) => fetch(...a), ...tr }),
      same ? null : listModels({ fetchImpl: (...a) => fetch(...a), ...stt }),
    ])
    if (gen !== modelsGen) return
    const t = pick(trIds, false)
    const a = pick(sttIds ?? trIds, true)
    fill('trList', t)
    fill('sttList', a)
    status.textContent = `Có ${t.length} model dịch, ${a.length} model nghe để chọn. Gõ vài chữ để lọc, xóa trống ô để xem hết, hoặc gõ tên bất kỳ.`
  } catch (e) {
    if (gen !== modelsGen) return
    status.textContent = `Không tải được danh sách model (${String((e as Error)?.message ?? e).slice(0, 120)}). Vẫn gõ tên model được.`
  }
}

async function main() {
  const s = await loadSettings()

  const url = (v: string) => v.replace(/\/+$/, '')
  const reload = () => void loadModelLists()
  bindText('apiKey', (x) => x.apiKey, (v) => ({ apiKey: v }), s, reload)
  bindText('baseUrl', (x) => x.baseUrl, (v) => ({ baseUrl: url(v) }), s, reload)
  bindText('trBaseUrl', (x) => x.translateBaseUrl, (v) => ({ translateBaseUrl: url(v) }), s, reload)
  bindText('trApiKey', (x) => x.translateApiKey, (v) => ({ translateApiKey: v }), s, reload)
  bindText('sttBaseUrl', (x) => x.sttBaseUrl, (v) => ({ sttBaseUrl: url(v) }), s, reload)
  bindText('sttApiKey', (x) => x.sttApiKey, (v) => ({ sttApiKey: v }), s, reload)
  $<HTMLDetailsElement>('ownConn').open = !!(s.translateBaseUrl || s.translateApiKey || s.sttBaseUrl || s.sttApiKey)
  $('reloadModels').addEventListener('click', (e) => {
    e.preventDefault()
    reload()
  })
  reload()
  const pair = (key: 'translateModels' | 'sttModels', a: string, b: string) => {
    const read = () => [$<HTMLInputElement>(a).value.trim(), $<HTMLInputElement>(b).value.trim()].filter(Boolean)
    $<HTMLInputElement>(a).value = s[key][0] ?? ''
    $<HTMLInputElement>(b).value = s[key][1] ?? ''
    for (const id of [a, b]) $(id).addEventListener('change', () => save({ [key]: read() }))
  }
  pair('translateModels', 'tr0', 'tr1')
  pair('sttModels', 'stt0', 'stt1')
  bindText('languageMode', (x) => x.languageMode, (v) => ({ languageMode: v as Settings['languageMode'] }), s)
  $('langList').replaceChildren(...TARGET_LANGUAGES.map((l) => Object.assign(document.createElement('option'), { value: l.name, label: l.en })))
  bindText('targetLang', (x) => x.targetLang, (v) => ({ targetLang: v || DEFAULT_TARGET_LANG }), s)
  bindText('displayMode', (x) => x.displayMode, (v) => ({ displayMode: v as Settings['displayMode'] }), s)
  bindText('fontSize', (x) => String(x.fontSize), (v) => ({ fontSize: Math.min(40, Math.max(14, Number(v) || 22)) }), s)

  const toggle = $<HTMLButtonElement>('toggleKey')
  toggle.addEventListener('click', () => {
    const k = $<HTMLInputElement>('apiKey')
    k.type = k.type === 'password' ? 'text' : 'password'
    toggle.textContent = k.type === 'password' ? 'Hiện' : 'Ẩn'
  })

  setupProfiles(s)
}

function setupProfiles(initial: Settings) {
  let profiles: StyleProfile[] = initial.profiles.map((p) => ({ ...p }))
  let defaultId = initial.defaultProfileId
  let videoProfiles = { ...initial.videoProfiles }
  let currentId = defaultId

  const select = $<HTMLSelectElement>('profileSelect')
  const name = $<HTMLInputElement>('profileName')
  const text = $<HTMLTextAreaElement>('profileText')
  const glossary = $<HTMLTextAreaElement>('profileGlossary')
  const makeDefault = $<HTMLButtonElement>('makeDefault')
  const del = $<HTMLButtonElement>('deleteProfile')

  const current = () => profiles.find((p) => p.id === currentId) ?? profiles[0]

  function render() {
    select.innerHTML = ''
    for (const p of profiles) select.add(new Option(`${p.id === defaultId ? '★ ' : ''}${p.name}`, p.id))
    const p = current()
    currentId = p.id
    select.value = p.id
    name.value = p.name
    text.value = p.text
    glossary.value = p.glossary
    const isDefault = p.id === defaultId
    makeDefault.disabled = isDefault
    makeDefault.textContent = isDefault ? '★ Đang là mặc định' : 'Đặt làm mặc định'
    del.disabled = profiles.length <= 1
  }

  const persist = () => save({ profiles, defaultProfileId: defaultId, videoProfiles })
  const updateCurrent = (patch: Partial<StyleProfile>) => {
    profiles = profiles.map((p) => (p.id === currentId ? { ...p, ...patch } : p))
    void persist()
  }

  select.addEventListener('change', () => {
    currentId = select.value
    render()
  })
  name.addEventListener('change', () => {
    updateCurrent({ name: name.value.trim() || 'Không tên' })
    render()
  })
  text.addEventListener('change', () => updateCurrent({ text: text.value.trim() }))
  glossary.addEventListener('change', () => updateCurrent({ glossary: glossary.value.trim() }))

  $('addProfile').addEventListener('click', () => {
    const p: StyleProfile = { id: newProfileId(), name: `Profile ${profiles.length + 1}`, text: current().text, glossary: current().glossary }
    profiles = [...profiles, p]
    currentId = p.id
    void persist()
    render()
    name.focus()
    name.select()
  })

  del.addEventListener('click', () => {
    if (profiles.length <= 1) return
    const gone = currentId
    profiles = profiles.filter((p) => p.id !== gone)
    if (defaultId === gone) defaultId = profiles[0].id
    videoProfiles = Object.fromEntries(Object.entries(videoProfiles).filter(([, id]) => id !== gone))
    currentId = defaultId
    void persist()
    render()
  })

  makeDefault.addEventListener('click', () => {
    defaultId = currentId
    void persist()
    render()
  })

  const out = $('testOut')
  $<HTMLButtonElement>('testStyle').addEventListener('click', async () => {
    out.classList.remove('err')
    out.textContent = 'Đang dịch…'
    const t0 = performance.now()
    const r = (await chrome.runtime.sendMessage({
      type: 'testStyle',
      styleText: text.value.trim(),
      glossary: glossary.value.trim(),
    })) as TestStyleResult
    if ('vi' in r) out.textContent = `${r.vi}\n\n(${Math.round(performance.now() - t0)} ms)`
    else {
      out.classList.add('err')
      out.textContent = `Lỗi: ${r.error}`
    }
  })

  render()
}

void main()
