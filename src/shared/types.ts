export interface Cue {
  id: string
  start: number
  end: number
  zh: string
  vi?: string
  /** Người nói → người nghe (tính năng nhận diện người nói), ví dụ "C2 (female) → C1 (male)". */
  spk?: string
}

export interface Fragment {
  index: number
  start: number
  dur: number
  offset: number
  size: number
}

/** Một luồng DASH (tiếng, hoặc hình khi `video`). */
export interface AudioTrack {
  video?: boolean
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

/** Ảnh dải phụ đề cho OCR: dải thứ i (từ 0) là khoảng [from + i*step, from + (i+1)*step). */
export interface OcrSheets {
  from: number
  step: number
  /** Tổng số dải; mỗi ảnh JPEG (base64) chứa tối đa vài chục dải đánh số từ 1, nối tiếp giữa các ảnh. */
  n: number
  /** Số dải mỗi ảnh (ảnh cuối có thể ít hơn). */
  per: number
  sheets: string[]
}

/** Ảnh xem trước của Bilibili (api x/player/videoshot): sprite cols×rows khung w×h. */
export interface Videoshot {
  /** URL các tấm sprite (có thể thiếu "https:"). */
  image: string[]
  cols: number
  rows: number
  w: number
  h: number
  /** Số khung hình thật (sprite cuối có thể còn ô trống). */
  count: number
}

export interface VideoInfo {
  bvid: string
  cid: number
  p: number
  duration: number
  title: string
}

export type DisplayMode = 'bilingual' | 'vi'
export type SubSource = 'bilibili' | 'stt' | 'ocr'
/** Vị trí và kiểu khung phụ đề trên player. */
export type SubLayout = Pick<Settings, 'subX' | 'subY' | 'subLocked' | 'subBackdrop' | 'subBlur'>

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
  /** Tâm ngang và mép dưới của phụ đề, theo tỉ lệ khung player (0..1). Kéo trên player để đổi. */
  subX: number
  subY: number
  /** Khóa vị trí: phụ đề không kéo được, click xuyên xuống player. */
  subLocked: boolean
  /** Nền tối mờ có padding sau phụ đề (dễ đọc, che phụ đề gốc của video). */
  subBackdrop: boolean
  /** Độ mờ của nền sau phụ đề, px (0–20). */
  subBlur: number
  /** Ngôn ngữ giao diện (UI_LANGS trong i18n.ts). */
  uiLang: string
  /** Profile văn phong (tên, hướng dẫn văn phong, bảng thuật ngữ). */
  profiles: StyleProfile[]
  defaultProfileId: string
  /** Profile riêng theo bvid (chọn trong popup). Không có thì dùng profile mặc định. */
  videoProfiles: Record<string, string>
  disabledVideos: string[]
  /** Tính năng nâng cao, mặc định tắt. Dùng kết nối dịch với advancedModel (model nhận ảnh và âm thanh). */
  videoContext: boolean
  speakerLabels: boolean
  advancedModel: string
  /**
   * Nguồn phụ đề: phụ đề của Bilibili (cả sub AI; video không có thì nghe giọng nói), nghe giọng nói (Whisper)
   * hoặc đọc phụ đề in trên hình (OCR, model ocrModel qua kết nối dịch).
   */
  source: SubSource
  ocrModel: string
}

export interface StyleProfile {
  id: string
  name: string
  text: string
  glossary: string
}

export type PublicSettings = Omit<Settings, 'apiKey' | 'translateApiKey' | 'sttApiKey'>
