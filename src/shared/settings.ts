import type { Settings } from './types'

export const STYLE_PRESETS = {
  natural: { label: 'Tự nhiên', text: 'Tự nhiên, đời thường như người Việt nói chuyện. Xưng hô hợp ngữ cảnh.' },
  young: { label: 'Trẻ trung', text: 'Trẻ trung, dí dỏm kiểu giới trẻ Việt, được dùng tiếng lóng phổ biến khi hợp lý.' },
  formal: { label: 'Trang trọng', text: 'Trang trọng, chuẩn mực, xưng tôi/bạn, không dùng tiếng lóng.' },
  game: {
    label: 'Game',
    text: 'Giữ nguyên tên nhân vật, kỹ năng và thuật ngữ game theo cách cộng đồng game Việt hay gọi (boss, buff, skill…).',
  },
} as const

export type StylePresetId = keyof typeof STYLE_PRESETS

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  apiKey: '',
  baseUrl: 'https://api.groq.com/openai/v1',
  sttModels: ['whisper-large-v3', 'whisper-large-v3-turbo'],
  translateModels: ['qwen/qwen3.8-27b', 'openai/gpt-oss-20b'],
  languageMode: 'zh',
  displayMode: 'bilingual',
  fontSize: 22,
  stylePreset: 'natural',
  styleText: STYLE_PRESETS.natural.text,
  glossary: '',
  disabledVideos: [],
}

export const SCHED_DEFAULTS = {
  lookaheadSec: 90,
  firstChunkFrags: 1,
  chunkFrags: 6,
  overlapFrags: 1,
  maxInFlight: 2,
  urgentWindowSec: 2,
}

export const AUTOSTART_PLAYED_SEC = 2

export const HALLUCINATION_PATTERNS = [
  '请不吝点赞',
  '订阅转发',
  '打赏支持明镜',
  '明镜与点点',
  '字幕by',
  '字幕由',
  '中文字幕志愿者',
  'Amara.org',
]

export const PROMPT_VERSION = 'v1'

export function reasoningParams(model: string): Record<string, string> {
  if (model.startsWith('qwen/')) return { reasoning_effort: 'none' }
  if (model.startsWith('openai/gpt-oss')) return { reasoning_effort: 'low' }
  return {}
}

function fnv1a(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

export function promptHash(s: Pick<Settings, 'styleText' | 'glossary' | 'languageMode'>): string {
  return fnv1a(`${PROMPT_VERSION}\n${s.styleText}\n${s.glossary}\n${s.languageMode}`)
}

export function videoKey(v: { bvid: string; cid: number }): string {
  return `${v.bvid}:${v.cid}`
}

export async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get('settings')
  return { ...DEFAULT_SETTINGS, ...((r.settings as Partial<Settings>) ?? {}) }
}

export async function saveSettings(p: Partial<Settings>): Promise<void> {
  const cur = await loadSettings()
  await chrome.storage.local.set({ settings: { ...cur, ...p } })
}

/** Các trường mà đổi thì phải khởi động lại session (dịch lại / nghe lại). Hiển thị thì áp dụng trực tiếp. */
const RESTART_KEYS: (keyof Settings)[] = ['enabled', 'apiKey', 'baseUrl', 'sttModels', 'translateModels', 'languageMode', 'styleText', 'glossary']

export function needsRestart(oldS: Partial<Settings> | undefined, newS: Partial<Settings>, bvid: string): boolean {
  if (!oldS) return true
  for (const k of RESTART_KEYS) if (JSON.stringify(oldS[k]) !== JSON.stringify(newS[k])) return true
  const wasOff = (oldS.disabledVideos ?? []).includes(bvid)
  const isOff = (newS.disabledVideos ?? []).includes(bvid)
  return wasOff !== isOff
}
