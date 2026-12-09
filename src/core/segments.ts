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

export function segmentsToCues(segs: WhisperSegment[], plan: ChunkPlan, offset: number, patterns: string[]): Cue[] {
  const kept: { abs: number; seg: WhisperSegment; text: string }[] = []
  for (const seg of segs) {
    const abs = offset + seg.start
    if (abs < plan.ownStart - OWN_EPS || abs >= plan.ownEnd) continue
    const text = seg.text.trim()
    if (!text) continue
    if (isHallucination(text, patterns)) continue
    if (seg.avg_logprob < -1.0 && [...text].length <= 2) continue
    kept.push({ abs, seg, text })
  }

  // Cùng một câu lặp ≥ 3 lần liên tiếp → chỉ giữ lần đầu.
  const out: Cue[] = []
  for (let i = 0; i < kept.length; ) {
    let j = i
    while (j < kept.length && kept[j].text === kept[i].text) j++
    const run = j - i >= 3 ? kept.slice(i, i + 1) : kept.slice(i, j)
    for (const k of run) {
      out.push({ id: String(Math.round(k.abs * 100)), start: k.abs, end: offset + k.seg.end, zh: k.text })
    }
    i = j
  }
  return out
}
