import { loadSettings, saveSettings } from '../shared/settings'

const MAX_DISABLED = 500
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

async function main() {
  const s = await loadSettings()
  const enabled = $<HTMLInputElement>('enabled')
  enabled.checked = s.enabled
  enabled.addEventListener('change', () => saveSettings({ enabled: enabled.checked }))
  $('nokey').classList.toggle('hidden', !!s.apiKey)
  $('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage())

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const bvid = tab?.url?.match(/bilibili\.com\/(?:\w+\/)?video\/(BV\w+)/)?.[1]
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

void main()
