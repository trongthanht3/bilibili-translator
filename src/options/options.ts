import type { TestStyleResult } from '../shared/messages'
import { STYLE_PRESETS, loadSettings, saveSettings, type StylePresetId } from '../shared/settings'
import type { Settings } from '../shared/types'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const CUSTOM = 'custom'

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

function bindText(id: string, get: (s: Settings) => string, set: (v: string) => Partial<Settings>, s: Settings) {
  const el = $<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id)
  el.value = get(s)
  el.addEventListener('change', () => save(set(el.value.trim())))
}

async function main() {
  const s = await loadSettings()

  bindText('apiKey', (x) => x.apiKey, (v) => ({ apiKey: v }), s)
  bindText('baseUrl', (x) => x.baseUrl, (v) => ({ baseUrl: v.replace(/\/+$/, '') }), s)
  const pair = (key: 'translateModels' | 'sttModels', a: string, b: string) => {
    const read = () => [$<HTMLInputElement>(a).value.trim(), $<HTMLInputElement>(b).value.trim()].filter(Boolean)
    $<HTMLInputElement>(a).value = s[key][0] ?? ''
    $<HTMLInputElement>(b).value = s[key][1] ?? ''
    for (const id of [a, b]) $(id).addEventListener('change', () => save({ [key]: read() }))
  }
  pair('translateModels', 'tr0', 'tr1')
  pair('sttModels', 'stt0', 'stt1')
  bindText('languageMode', (x) => x.languageMode, (v) => ({ languageMode: v as Settings['languageMode'] }), s)
  bindText('displayMode', (x) => x.displayMode, (v) => ({ displayMode: v as Settings['displayMode'] }), s)
  bindText('fontSize', (x) => String(x.fontSize), (v) => ({ fontSize: Math.min(40, Math.max(14, Number(v) || 22)) }), s)
  bindText('glossary', (x) => x.glossary, (v) => ({ glossary: v }), s)

  const toggle = $<HTMLButtonElement>('toggleKey')
  toggle.addEventListener('click', () => {
    const k = $<HTMLInputElement>('apiKey')
    k.type = k.type === 'password' ? 'text' : 'password'
    toggle.textContent = k.type === 'password' ? 'Hiện' : 'Ẩn'
  })

  // Văn phong
  const preset = $<HTMLSelectElement>('stylePreset')
  const styleText = $<HTMLTextAreaElement>('styleText')
  for (const [id, p] of Object.entries(STYLE_PRESETS)) preset.add(new Option(p.label, id))
  preset.add(new Option('Tùy chỉnh', CUSTOM))
  preset.value = s.stylePreset in STYLE_PRESETS ? s.stylePreset : CUSTOM
  styleText.value = s.styleText
  preset.addEventListener('change', () => {
    if (preset.value === CUSTOM) return save({ stylePreset: CUSTOM })
    styleText.value = STYLE_PRESETS[preset.value as StylePresetId].text
    void save({ stylePreset: preset.value, styleText: styleText.value })
  })
  styleText.addEventListener('input', () => (preset.value = CUSTOM))
  styleText.addEventListener('change', () => save({ stylePreset: CUSTOM, styleText: styleText.value.trim() }))

  const out = $('testOut')
  $<HTMLButtonElement>('testStyle').addEventListener('click', async () => {
    out.classList.remove('err')
    out.textContent = 'Đang dịch…'
    const t0 = performance.now()
    const r = (await chrome.runtime.sendMessage({
      type: 'testStyle',
      styleText: styleText.value.trim(),
      glossary: $<HTMLTextAreaElement>('glossary').value.trim(),
    })) as TestStyleResult
    if ('vi' in r) out.textContent = `${r.vi}\n\n(${Math.round(performance.now() - t0)} ms)`
    else {
      out.classList.add('err')
      out.textContent = `Lỗi: ${r.error}`
    }
  })
}

void main()
