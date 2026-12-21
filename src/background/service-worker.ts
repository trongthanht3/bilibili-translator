import { TRANSLATE_PORT, type SwRequest, type TranslateMsg, type TranslateReq } from '../shared/messages'
import { DEFAULT_TARGET_LANG, loadSettings, saveSettings } from '../shared/settings'
import { openCache } from './cache'
import { createHandlers, type Handlers } from './handlers'

const KEEPALIVE_MS = 20_000

let handlersP: Promise<Handlers> | null = null

function handlers(): Promise<Handlers> {
  handlersP ??= openCache().then(async (cache) => {
    void cache.prune(200).catch((e) => console.warn('[BLT] prune failed', e))
    return createHandlers({ fetchImpl: (...a) => fetch(...a), getSettings: loadSettings, cache })
  })
  return handlersP
}

chrome.runtime.onMessage.addListener((msg: SwRequest, _sender, sendResponse) => {
  ;(async () => {
    const h = await handlers()
    switch (msg.type) {
      case 'getSettings':
        return h.getSettings()
      case 'loadCache':
        return h.loadCache(msg.key)
      case 'stt':
        return h.stt(msg)
      case 'videoContext':
        return h.videoContext(msg)
      case 'clearVideo':
        return h.clearVideo(msg.key)
      case 'setTargetLang':
        // Chọn từ player. Chặn giá trị lạ: chuỗi, tối đa 40 ký tự.
        return saveSettings({ targetLang: String(msg.lang ?? '').trim().slice(0, 40) || DEFAULT_TARGET_LANG })
      case 'setSource':
        return saveSettings({ source: (['bilibili', 'stt', 'ocr'] as const).find((x) => x === msg.source) ?? 'bilibili' })
      case 'setSubLayout': {
        // Từ player: chỉ nhận đúng các trường này, số kẹp trong khung.
        const l = msg.layout ?? {}
        const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined)
        const patch = Object.fromEntries(
          Object.entries({ subX: num(l.subX), subY: num(l.subY), subLocked: typeof l.subLocked === 'boolean' ? l.subLocked : undefined }).filter(([, v]) => v !== undefined),
        )
        return saveSettings(patch)
      }
      case 'testStyle':
        try {
          return { vi: await h.testStyle(msg.styleText, msg.glossary) }
        } catch (e) {
          return { error: String((e as Error)?.message ?? e) }
        }
      default:
        return undefined
    }
  })().then(sendResponse, (e) => sendResponse({ error: String(e?.message ?? e) }))
  return true
})

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== TRANSLATE_PORT) return
  const ac = new AbortController()
  let alive = true
  port.onDisconnect.addListener(() => {
    alive = false
    ac.abort()
  })
  port.onMessage.addListener(async (req: TranslateReq) => {
    const h = await handlers()
    // Chrome tắt SW sau 30s không có sự kiện hay lời gọi API extension. Model có reasoning có thể nghĩ lâu
    // hơn thế mà không trả dòng nào, nên gọi một API rẻ để giữ SW sống trong lúc chờ.
    const keepAlive = setInterval(() => void chrome.runtime.getPlatformInfo(), KEEPALIVE_MS)
    try {
      await h.translate(
        req,
        (m: TranslateMsg) => {
          if (alive) port.postMessage(m)
        },
        ac.signal,
      )
    } finally {
      clearInterval(keepAlive)
    }
  })
})

chrome.runtime.onInstalled.addListener(async () => {
  const s = await loadSettings()
  if (!s.apiKey) chrome.runtime.openOptionsPage()
})
