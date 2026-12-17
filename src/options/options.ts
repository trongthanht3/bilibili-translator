import { isSttModel, listModels } from '../background/groq'
import { UI_LANGS, applyI18n, setUiLang, t } from '../shared/i18n'
import type { TestStyleResult } from '../shared/messages'
import { DEFAULT_SETTINGS, DEFAULT_TARGET_LANG, TARGET_LANGUAGES, endpointFor, loadSettings, newProfileId, saveSettings } from '../shared/settings'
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
/** Dòng trạng thái model, giữ dạng hàm để đổi ngôn ngữ giao diện không phải tải lại danh sách. */
let modelStatus = () => ''
const showModelStatus = (f: () => string) => {
  modelStatus = f
  $('modelStatus').textContent = f()
}
/** Gợi ý model (datalist) từ GET /models của kết nối dịch và kết nối nghe. Vẫn gõ tay được. */
async function loadModelLists() {
  const gen = ++modelsGen
  showModelStatus(() => t('loadingModels'))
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
    const tm = pick(trIds, false)
    const a = pick(sttIds ?? trIds, true)
    fill('trList', tm)
    fill('sttList', a)
    showModelStatus(() => t('modelsLoaded', { tr: tm.length, stt: a.length }))
  } catch (e) {
    if (gen !== modelsGen) return
    const err = String((e as Error)?.message ?? e).slice(0, 120)
    showModelStatus(() => t('modelsFailed', { err }))
  }
}

/** Chữ phụ thuộc trạng thái (nút Hiện/Ẩn, ★ mặc định…) do từng chỗ tự vẽ lại qua relabel. */
const relabel: (() => void)[] = []

function setupUiLang(s: Settings) {
  setUiLang(s.uiLang)
  const sel = $<HTMLSelectElement>('uiLang')
  sel.title = t('uiLang')
  sel.replaceChildren(...UI_LANGS.map((l) => Object.assign(document.createElement('option'), { value: l.code, textContent: l.name })))
  sel.value = s.uiLang
  const paint = () => {
    applyI18n()
    document.title = `${t('settingsTitle')} · ${t('appName')}`
    sel.title = t('uiLang')
    for (const f of relabel) f()
  }
  sel.addEventListener('change', () => {
    setUiLang(sel.value)
    paint()
    void save({ uiLang: sel.value })
  })
  paint()
}

async function main() {
  const s = await loadSettings()
  setupUiLang(s)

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
  bindText('source', (x) => x.source, (v) => ({ source: v as Settings['source'] }), s)
  bindText('displayMode', (x) => x.displayMode, (v) => ({ displayMode: v as Settings['displayMode'] }), s)
  for (const k of ['videoContext', 'speakerLabels', 'subBackdrop', 'subLocked'] as const) {
    const box = $<HTMLInputElement>(k)
    box.checked = s[k]
    box.addEventListener('change', () => save({ [k]: box.checked }))
  }
  bindText('advancedModel', (x) => x.advancedModel, (v) => ({ advancedModel: v || DEFAULT_SETTINGS.advancedModel }), s)
  bindText('ocrModel', (x) => x.ocrModel, (v) => ({ ocrModel: v || DEFAULT_SETTINGS.ocrModel }), s)
  $('subReset').addEventListener('click', (e) => {
    e.preventDefault()
    void save({ subX: DEFAULT_SETTINGS.subX, subY: DEFAULT_SETTINGS.subY })
  })
  bindText('subBlur', (x) => String(x.subBlur), (v) => ({ subBlur: Math.min(20, Math.max(0, Number(v) || 0)) }), s)
  bindText('fontSize', (x) => String(x.fontSize), (v) => ({ fontSize: Math.min(40, Math.max(14, Number(v) || 22)) }), s)

  const toggle = $<HTMLButtonElement>('toggleKey')
  const k = $<HTMLInputElement>('apiKey')
  const label = () => (toggle.textContent = t(k.type === 'password' ? 'show' : 'hide'))
  relabel.push(label, () => showModelStatus(modelStatus))
  toggle.addEventListener('click', () => {
    k.type = k.type === 'password' ? 'text' : 'password'
    label()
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
    makeDefault.textContent = t(isDefault ? 'isDefault' : 'makeDefault')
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
    updateCurrent({ name: name.value.trim() || t('unnamed') })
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
    out.textContent = t('translating')
    const t0 = performance.now()
    const r = (await chrome.runtime.sendMessage({
      type: 'testStyle',
      styleText: text.value.trim(),
      glossary: glossary.value.trim(),
    })) as TestStyleResult
    if ('vi' in r) out.textContent = `${r.vi}\n\n(${Math.round(performance.now() - t0)} ms)`
    else {
      out.classList.add('err')
      out.textContent = t('error', { err: r.error })
    }
  })

  relabel.push(render)
  render()
}

void main()
