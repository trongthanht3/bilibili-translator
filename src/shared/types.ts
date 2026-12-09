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
  sttModels: string[]
  translateModels: string[]
  languageMode: 'zh' | 'auto'
  displayMode: DisplayMode
  fontSize: number
  stylePreset: string
  styleText: string
  glossary: string
  disabledVideos: string[]
}

export type PublicSettings = Omit<Settings, 'apiKey'>
