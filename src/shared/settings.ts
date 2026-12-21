import type { Settings, StyleProfile } from './types'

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

/** Ngôn ngữ đích gợi ý. name: hiện cho người dùng; en: tên đưa vào prompt; code: tiền tố `lan` của sub Bilibili. */
export const TARGET_LANGUAGES = [
  { name: 'Tiếng Việt', en: 'Vietnamese', code: 'vi' },
  { name: 'English', en: 'English', code: 'en' },
  { name: 'Bahasa Indonesia', en: 'Indonesian', code: 'id' },
  { name: 'ไทย', en: 'Thai', code: 'th' },
  { name: '日本語', en: 'Japanese', code: 'ja' },
  { name: '한국어', en: 'Korean', code: 'ko' },
  { name: 'Español', en: 'Spanish', code: 'es' },
  { name: 'Português', en: 'Portuguese', code: 'pt' },
  { name: 'Français', en: 'French', code: 'fr' },
  { name: 'Deutsch', en: 'German', code: 'de' },
  { name: 'Русский', en: 'Russian', code: 'ru' },
]
export const DEFAULT_TARGET_LANG = 'Tiếng Việt'

/** Tên cho prompt và mã sub Bilibili của ngôn ngữ đích. Ngôn ngữ tự gõ: đưa nguyên tên vào prompt, không có mã. */
export function targetLangInfo(name: string | undefined): { prompt: string; code?: string } {
  const n = (name ?? '').trim() || DEFAULT_TARGET_LANG
  const known = TARGET_LANGUAGES.find((l) => [l.name, l.en, l.code].some((x) => x.toLowerCase() === n.toLowerCase()))
  return known ? { prompt: known.en === known.name ? known.en : `${known.en} (${known.name})`, code: known.code } : { prompt: n }
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  apiKey: '',
  baseUrl: 'https://api.groq.com/openai/v1',
  translateBaseUrl: '',
  translateApiKey: '',
  sttBaseUrl: '',
  sttApiKey: '',
  sttModels: ['whisper-large-v3', 'whisper-large-v3-turbo'],
  translateModels: ['qwen/qwen3.8-27b', 'openai/gpt-oss-20b'],
  languageMode: 'zh',
  targetLang: DEFAULT_TARGET_LANG,
  displayMode: 'bilingual',
  fontSize: 22,
  subX: 0.5,
  subY: 0.14,
  subLocked: false,
  subBackdrop: false,
  subBlur: 10,
  uiLang: 'en',
  profiles: (Object.entries(STYLE_PRESETS) as [string, { label: string; text: string }][]).map(([id, p]) => ({
    id,
    name: p.label,
    text: p.text,
    glossary: '',
  })),
  defaultProfileId: 'natural',
  videoProfiles: {},
  videoContext: false,
  speakerLabels: false,
  advancedModel: 'meta/muse-ember-1.1',
  source: 'bilibili',
  ocrModel: 'bytedance-seed/seed-2.0-mini',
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

/**
 * Các mức reasoning thử lần lượt, từ tắt hẳn (nhanh nhất) lên mặc định của nhà cung cấp. Model nào không cho
 * mức thấp thì trả 400 và handler thử mức kế tiếp. OpenRouter dùng `reasoning.effort`, còn lại dùng
 * `reasoning_effort` kiểu OpenAI.
 */
export function reasoningLadder(baseUrl: string): Record<string, unknown>[] {
  const p = /openrouter\.ai/.test(baseUrl) ? (effort: string) => ({ reasoning: { effort } }) : (effort: string) => ({ reasoning_effort: effort })
  return [p('none'), p('minimal'), p('low'), {}]
}

function fnv1a(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** Văn phong đã chọn cho một video, ở dạng dùng cho prompt. */
export interface StyleInput {
  styleText: string
  glossary: string
  /** Ngôn ngữ đích; thiếu = DEFAULT_TARGET_LANG. */
  targetLang?: string
}

export function promptHash(s: StyleInput & Pick<Settings, 'languageMode'> & Partial<Pick<Settings, 'videoContext' | 'speakerLabels'>>): string {
  // Ngôn ngữ mặc định không đưa vào hash, để bản dịch đã lưu trước khi có tùy chọn này vẫn dùng được.
  const lang = targetLangInfo(s.targetLang).prompt
  const extra = lang === targetLangInfo(DEFAULT_TARGET_LANG).prompt ? '' : `\n${lang}`
  // Tính năng nâng cao đổi prompt dịch nên bản dịch lưu riêng; tắt hết thì hash như cũ.
  const adv = `${s.videoContext ? '\nctx' : ''}${s.speakerLabels ? '\nspk' : ''}`
  return fnv1a(`${PROMPT_VERSION}\n${s.styleText}\n${s.glossary}\n${s.languageMode}${extra}${adv}`)
}

export function videoKey(v: { bvid: string; cid: number }): string {
  return `${v.bvid}:${v.cid}`
}

/** Cache bản chép theo nguồn phụ đề: đổi nguồn thì đọc/nghe lại từ đầu, đổi về thì dùng lại bản cũ. */
/** Mỗi nguồn một bản lưu riêng (id cue của sub Bilibili và của Whisper cùng dạng nên không được trộn). */
export const sourceKey = (key: string, source: Settings['source']) => (source === 'ocr' ? `${key}#ocr` : source === 'bilibili' ? `${key}#bili` : key)

/** Bản lưu cũ (styleText/glossary/stylePreset) → profile. Giữ nguyên nếu đã có profiles. */
export function migrateSettings(stored: Record<string, any>): Partial<Settings> {
  const { styleText, glossary, stylePreset, videoStyles: _vs, ...rest } = stored
  const out: Partial<Settings> = rest
  // 'speech' cũ = phụ đề Bilibili trước, không có thì nghe: nay là nguồn 'bilibili'.
  if (out.source === ('speech' as string)) out.source = 'bilibili'
  if (stored.profiles || styleText === undefined) return out
  const profiles = DEFAULT_SETTINGS.profiles.map((p) => ({ ...p }))
  const preset = profiles.find((p) => p.text === styleText)
  if (preset) {
    preset.glossary = glossary ?? ''
    out.defaultProfileId = preset.id
  } else {
    const mine: StyleProfile = { id: 'mine', name: 'Của tôi', text: styleText, glossary: glossary ?? '' }
    profiles.push(mine)
    out.defaultProfileId = mine.id
  }
  void stylePreset
  out.profiles = profiles
  return out
}

export async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get('settings')
  return { ...DEFAULT_SETTINGS, ...migrateSettings((r.settings as Record<string, any>) ?? {}) }
}

export async function saveSettings(p: Partial<Settings>): Promise<void> {
  const cur = await loadSettings()
  await chrome.storage.local.set({ settings: { ...cur, ...p } })
}

/** Các trường mà đổi thì phải khởi động lại session (dịch lại / nghe lại). Hiển thị thì áp dụng trực tiếp. */
const RESTART_KEYS: (keyof Settings)[] = [
  'enabled',
  'apiKey',
  'baseUrl',
  'translateBaseUrl',
  'translateApiKey',
  'sttBaseUrl',
  'sttApiKey',
  'sttModels',
  'translateModels',
  'languageMode',
  'targetLang',
  'videoContext',
  'speakerLabels',
  'advancedModel',
  'source',
  'ocrModel',
]

type EndpointSettings = Pick<Settings, 'apiKey' | 'baseUrl' | 'translateBaseUrl' | 'translateApiKey' | 'sttBaseUrl' | 'sttApiKey'>

/**
 * Kết nối cho dịch hoặc nghe. Có Base URL riêng thì chỉ dùng key riêng (không gửi key chung sang nhà cung cấp khác);
 * chỉ có key riêng thì dùng Base URL chung.
 */
export function endpointFor(s: EndpointSettings, kind: 'translate' | 'stt'): { baseUrl: string; apiKey: string } {
  const url = kind === 'stt' ? s.sttBaseUrl : s.translateBaseUrl
  const key = kind === 'stt' ? s.sttApiKey : s.translateApiKey
  return url ? { baseUrl: url, apiKey: key } : { baseUrl: s.baseUrl, apiKey: key || s.apiKey }
}

export function needsRestart(oldS: Partial<Settings> | undefined, newS: Partial<Settings>, bvid: string): boolean {
  if (!oldS) return true
  // Bản lưu cũ có thể thiếu khóa mới; thiếu = giá trị mặc định, không phải "đã đổi".
  const full = (x: Partial<Settings>) => ({ ...DEFAULT_SETTINGS, ...x })
  const [a, b] = [full(oldS), full(newS)]
  for (const k of RESTART_KEYS) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return true
  // Chỉ nội dung profile mà video này đang dùng mới quan trọng (đổi tên profile thì không).
  const style = (x: Partial<Settings>) => {
    const p = profileFor({ ...DEFAULT_SETTINGS, ...x }, bvid)
    return `${p.text} ${p.glossary}`
  }
  if (style(oldS) !== style(newS)) return true
  const wasOff = (oldS.disabledVideos ?? []).includes(bvid)
  const isOff = (newS.disabledVideos ?? []).includes(bvid)
  return wasOff !== isOff
}

export const MAX_VIDEO_PROFILES = 500

const FALLBACK_PROFILE: StyleProfile = { id: 'natural', name: STYLE_PRESETS.natural.label, text: STYLE_PRESETS.natural.text, glossary: '' }

/** Profile của video: riêng của video → mặc định → profile đầu tiên. */
export function profileFor(s: Pick<Settings, 'profiles' | 'defaultProfileId' | 'videoProfiles'>, bvid: string): StyleProfile {
  const byId = (id: string | undefined) => (id ? s.profiles.find((p) => p.id === id) : undefined)
  return byId(s.videoProfiles?.[bvid]) ?? byId(s.defaultProfileId) ?? s.profiles[0] ?? FALLBACK_PROFILE
}

/** Settings kèm styleText/glossary của profile mà video đang dùng. */
export function withVideoStyle<T extends Pick<Settings, 'profiles' | 'defaultProfileId' | 'videoProfiles'>>(s: T, bvid: string): T & StyleInput {
  const p = profileFor(s, bvid)
  return { ...s, styleText: p.text, glossary: p.glossary }
}

/** Gán (hoặc bỏ, profileId = null) profile cho một video; giữ tối đa MAX_VIDEO_PROFILES video gần nhất. */
export function setVideoProfile(map: Record<string, string>, bvid: string, profileId: string | null): Record<string, string> {
  const { [bvid]: _old, ...rest } = map
  if (!profileId) return rest
  return Object.fromEntries([...Object.entries(rest), [bvid, profileId]].slice(-MAX_VIDEO_PROFILES))
}

export function newProfileId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}
