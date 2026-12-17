import { endpointFor, loadSettings, newProfileId, profileFor, saveSettings, setVideoProfile } from '../shared/settings'
import { applyI18n, setUiLang, t } from '../shared/i18n'
import type { Settings } from '../shared/types'

const MAX_DISABLED = 500
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

async function main() {
  const s = await loadSettings()
  setUiLang(s.uiLang)
  applyI18n()
  const enabled = $<HTMLInputElement>('enabled')
  enabled.checked = s.enabled
  enabled.addEventListener('change', () => saveSettings({ enabled: enabled.checked }))
  const source = $<HTMLSelectElement>('source')
  source.value = s.source
  source.addEventListener('change', () => saveSettings({ source: source.value as Settings['source'] }))
  $('nokey').classList.toggle('hidden', !!endpointFor(s, 'translate').apiKey)
  $('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage())

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const bvid = tab?.url?.match(/bilibili\.com\/(?:\w+\/)?video\/(BV\w+)/)?.[1]
  setupStyle(s, bvid)
  if (!bvid) return
  $('videoRow').classList.remove('hidden')
  const box = $<HTMLInputElement>('disableVideo')
  box.checked = s.disabledVideos.includes(bvid)
  box.addEventListener('change', async () => {
    const cur = (await loadSettings()).disabledVideos.filter((b) => b !== bvid)
    if (box.checked) cur.push(bvid)
    await saveSettings({ disabledVideos: cur.slice(-MAX_DISABLED) })
  })
}

/**
 * Chọn và sửa văn phong ngay trong popup. Trên trang video: profile riêng của video ('' = theo mặc định).
 * Trang khác: profile mặc định.
 */
function setupStyle(initial: Settings, bvid: string | undefined) {
  let s = initial
  const key = bvid ?? '' // profileFor(s, '') = profile mặc định
  const sel = $<HTMLSelectElement>('videoProfile')
  const text = $<HTMLTextAreaElement>('styleText')
  const save = $<HTMLButtonElement>('saveStyle')
  const saveNew = $<HTMLButtonElement>('saveAsNew')
  $('styleLabel').textContent = t(bvid ? 'videoStyle' : 'defaultStyle')

  const assign = (cur: Settings, id: string | null): Partial<Settings> =>
    bvid ? { videoProfiles: setVideoProfile(cur.videoProfiles, bvid, id) } : { defaultProfileId: id ?? cur.defaultProfileId }

  function render() {
    const def = profileFor(s, '')
    const p = profileFor(s, key)
    sel.innerHTML = ''
    if (bvid) sel.add(new Option(t('followDefault', { name: def.name }), ''))
    for (const x of s.profiles) sel.add(new Option(x.name, x.id))
    const chosen = bvid ? s.videoProfiles[bvid] : def.id
    sel.value = chosen && s.profiles.some((x) => x.id === chosen) ? chosen : ''
    text.value = p.text
    $('styleHint').textContent = t('saveHint', { name: p.name })
    onInput()
  }

  function onInput() {
    const v = text.value.trim()
    save.disabled = !v || v === profileFor(s, key).text
    saveNew.disabled = !v
  }

  async function update(fn: (cur: Settings) => Partial<Settings>) {
    const cur = await loadSettings()
    const patch = fn(cur)
    await saveSettings(patch)
    s = { ...cur, ...patch }
    render()
  }

  sel.addEventListener('change', () => update((cur) => assign(cur, sel.value || null)))
  text.addEventListener('input', onInput)
  save.addEventListener('click', () => {
    const id = profileFor(s, key).id
    const v = text.value.trim()
    void update((cur) => ({ profiles: cur.profiles.map((x) => (x.id === id ? { ...x, text: v } : x)) }))
  })
  saveNew.addEventListener('click', () => {
    const v = text.value.trim()
    const { glossary } = profileFor(s, key)
    void update((cur) => {
      const p = { id: newProfileId(), name: t('customProfile', { n: cur.profiles.length + 1 }), text: v, glossary }
      return { profiles: [...cur.profiles, p], ...assign(cur, p.id) }
    })
  })

  render()
}

void main()
