export interface Cue {
  id: string
  start: number
  end: number
  zh: string
  vi?: string
}

export interface Fragment {
  index: number
  start: number
  dur: number
  offset: number
  size: number
}

export interface AudioTrack {
  url: string
  backupUrls: string[]
  initRange: [number, number]
  indexRange: [number, number]
  bandwidth: number
}

/**
 * Chỉ số fragment. Audio gửi đi là [audioFrom, audioTo), gồm phần sở hữu [ownFrom, ownTo) cộng thêm
 * overlap ở hai đầu. ownTo và audioTo là chặn trên không tính. ownEnd = Infinity nếu ownTo === số fragment.
 */
export interface ChunkPlan {
  audioFrom: number
  ownFrom: number
  ownTo: number
  audioTo: number
  ownStart: number
  ownEnd: number
}

export interface VideoInfo {
  bvid: string
  cid: number
  p: number
  duration: number
  title: string
}

export type DisplayMode = 'bilingual' | 'vi'

export interface Settings {
  enabled: boolean
  apiKey: string
  baseUrl: string
  /** Kết nối riêng cho dịch (LLM) và nghe (STT). Trống = dùng apiKey/baseUrl chung. Xem endpointFor. */
  translateBaseUrl: string
  translateApiKey: string
  sttBaseUrl: string
  sttApiKey: string
  sttModels: string[]
  translateModels: string[]
  languageMode: 'zh' | 'auto'
  /** Ngôn ngữ đích, tên tự do (gợi ý trong TARGET_LANGUAGES). Trường `vi` của Cue là bản dịch sang ngôn ngữ này. */
  targetLang: string
  displayMode: DisplayMode
  fontSize: number
  /** Ngôn ngữ giao diện (UI_LANGS trong i18n.ts). */
  uiLang: string
  /** Profile văn phong (tên, hướng dẫn văn phong, bảng thuật ngữ). */
  profiles: StyleProfile[]
  defaultProfileId: string
  /** Profile riêng theo bvid (chọn trong popup). Không có thì dùng profile mặc định. */
  videoProfiles: Record<string, string>
  disabledVideos: string[]
}

export interface StyleProfile {
  id: string
  name: string
  text: string
  glossary: string
}

export type PublicSettings = Omit<Settings, 'apiKey' | 'translateApiKey' | 'sttApiKey'>
