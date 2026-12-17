import type { ChunkPlan, Cue, OcrSheets, SubLayout, SubSource, VideoInfo, Videoshot } from './types'

// Isolated world → service worker (chrome.runtime.sendMessage)
export type SwRequest =
  | { type: 'getSettings' }
  | { type: 'loadCache'; key: string }
  | { type: 'stt'; key: string; plan: ChunkPlan; offset: number; audioB64: string; wavB64?: string; ocr?: OcrSheets }
  | { type: 'videoContext'; key: string; title: string; shot: Videoshot }
  | { type: 'testStyle'; styleText: string; glossary: string }
  | { type: 'clearVideo'; key: string }
  | { type: 'setTargetLang'; lang: string }
  | { type: 'setSource'; source: SubSource }
  | { type: 'setSubLayout'; layout: Partial<SubLayout> }

/** Kết quả một đoạn, từ nghe giọng nói hoặc đọc phụ đề trên hình (khi gửi kèm `ocr`). */
export type SttResult = { cues: Cue[] } | { error: 'quota'; retryAt: number } | { error: 'http'; status: number; message: string; model?: string }

export interface CacheResult {
  cues: Cue[]
  covered: [number, number][]
  /** Bản dịch theo id cho văn phong hiện tại, gồm cả cue sub Bilibili (không nằm trong transcript). */
  translations: Record<string, string>
}

export type TestStyleResult = { vi: string } | { error: string }

// Port 'translate'
export const TRANSLATE_PORT = 'translate'
export interface TranslateReq {
  key: string
  cues: { id: string; zh: string; spk?: string }[]
  /** Câu đã dịch ngay trước lô (ngữ cảnh, không dịch lại). */
  context: { zh: string; vi: string }[]
  /** Câu gốc ngay sau lô, chỉ để model hiểu câu cuối lô đang nói gì. */
  after?: string[]
  /** Tiêu đề video: cho model biết chủ đề, nhất là ở lô đầu khi chưa có ngữ cảnh. */
  title?: string
  /** Mô tả video từ khung hình (tính năng bối cảnh video). */
  videoContext?: string
}
export type TranslateMsg = { id: string; vi: string } | { done: true } | { error: string; status?: number; model?: string }

// MAIN ↔ isolated (window.postMessage)
export interface MainRequest {
  source: 'blt-iso'
  id: number
  method: string
  args: unknown[]
}
export interface MainResponse {
  source: 'blt-main'
  id: number
  result?: unknown
  error?: string
}
export interface MainEvent {
  source: 'blt-main'
  event: 'navigate'
  video: VideoInfo | null
}
