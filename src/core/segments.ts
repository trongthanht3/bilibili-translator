import type { ChunkPlan, Cue } from '../shared/types'

export interface WhisperSegment {
  start: number
  end: number
  text: string
  avg_logprob: number
}

const OWN_EPS = 0.05

export function isHallucination(text: string, patterns: string[]): boolean {
  const t = text.replace(/\s+/g, '')
  return patterns.some((p) => t.includes(p.replace(/\s+/g, '')))
}

/** Số chữ tối đa của một dòng phụ đề sau khi tách. */
export const MAX_CUE_CHARS = 16

const words = new Intl.Segmenter('zh', { granularity: 'word' })
const weight = (s: string) => [...s.replace(/\s/g, '')].length

/**
 * Whisper (nhất là qua OpenRouter) hay gộp nhiều câu vào một segment dài 10–30s, hiện nguyên khối thì
 * câu sau ra sớm, câu trước bị giữ lâu. Tách theo dấu câu/khoảng trắng thành dòng ≤ MAX_CUE_CHARS chữ,
 * mốc thời gian chia theo số chữ.
 * ponytail: chia theo số chữ lệch vài giây nếu segment chứa khoảng lặng dài; cần chuẩn hơn thì dùng
 * word timestamps (OpenRouter trả rác) hoặc VAD trên audio.
 */
export function splitSegment(seg: { start: number; end: number; text: string }): { start: number; end: number; text: string }[] {
  const parts: string[] = []
  for (const c of seg.text.match(/[^\s，。！？!?；;、,]+[，。！？!?；;、,]*\s*/g) ?? []) {
    const n = Math.ceil(weight(c) / MAX_CUE_CHARS)
    if (n <= 1) {
      parts.push(c)
      continue
    }
    // Mệnh đề quá dài không có dấu câu: chia khoảng n dòng, chỉ cắt ở ranh giới từ.
    const size = Math.ceil(weight(c) / n)
    let cur = ''
    for (const { segment: w } of words.segment(c)) {
      // Trợ từ cuối câu khẩu ngữ (…啊, …吧, …了) luôn dính vào dòng trước, và là chỗ ngắt nếu dòng đã đủ dài.
      const particle = /^[啊呀吧吗呢嘛啦哦了]$/.test(w)
      if (cur && !particle && weight(cur) + weight(w) > size) {
        parts.push(cur)
        cur = ''
      }
      cur += w
      if (particle && weight(cur) >= size / 2) {
        parts.push(cur)
        cur = ''
      }
    }
    if (cur) parts.push(cur)
  }
  const lines: string[] = []
  for (const p of parts) {
    const last = lines.length - 1
    if (last >= 0 && weight(lines[last]) + weight(p) <= MAX_CUE_CHARS) lines[last] += p
    else lines.push(p)
  }
  const total = weight(seg.text) || 1
  const dur = seg.end - seg.start
  let done = 0
  return lines.map((l, i) => {
    const start = seg.start + (dur * done) / total
    done += weight(l)
    return { start, end: i === lines.length - 1 ? seg.end : seg.start + (dur * done) / total, text: l.trim() }
  })
}

export function segmentsToCues(segs: WhisperSegment[], plan: ChunkPlan, offset: number, patterns: string[]): Cue[] {
  const kept: { abs: number; end: number; text: string }[] = []
  for (const seg of segs) {
    const text = seg.text.trim()
    if (!text) continue
    if (isHallucination(text, patterns)) continue
    if (seg.avg_logprob < -1.0 && [...text].length <= 2) continue
    // Lọc theo từng câu đã tách: segment dài vắt qua ranh giới chunk vẫn giữ được phần của chunk này.
    for (const p of splitSegment({ ...seg, text })) {
      const abs = offset + p.start
      if (abs < plan.ownStart - OWN_EPS || abs >= plan.ownEnd) continue
      kept.push({ abs, end: offset + p.end, text: p.text })
    }
  }

  // Cùng một câu lặp ≥ 3 lần liên tiếp → chỉ giữ lần đầu.
  const out: Cue[] = []
  for (let i = 0; i < kept.length; ) {
    let j = i
    while (j < kept.length && kept[j].text === kept[i].text) j++
    const run = j - i >= 3 ? kept.slice(i, i + 1) : kept.slice(i, j)
    for (const k of run) {
      out.push({ id: String(Math.round(k.abs * 100)), start: k.abs, end: k.end, zh: k.text })
    }
    i = j
  }
  return out
}
