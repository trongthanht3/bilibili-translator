import { describe, expect, it } from 'vitest'
import { isHallucination, segmentsToCues, type WhisperSegment } from '../src/core/segments'
import { HALLUCINATION_PATTERNS } from '../src/shared/settings'

const plan = { audioFrom: 11, ownFrom: 11, ownTo: 17, audioTo: 18, ownStart: 55.15, ownEnd: 85.2 }

describe('segmentsToCues', () => {
  it('offsets timestamps and keeps only cues starting inside the owned range', () => {
    const segs: WhisperSegment[] = [
      { start: 0, end: 5.48, text: '那个', avg_logprob: -0.22 },
      { start: 29.84, end: 35.1, text: '我不知道', avg_logprob: -1.3 },
      { start: 31, end: 35, text: '先生', avg_logprob: -0.2 },
    ]
    const cues = segmentsToCues(segs, plan, 55.15, HALLUCINATION_PATTERNS)
    expect(cues.map((c) => c.zh)).toEqual(['那个', '我不知道'])
    expect(cues[0]).toEqual({ id: '5515', start: 55.15, end: 55.15 + 5.48, zh: '那个' })
  })

  it('drops music-only hallucinations, repeats and low-confidence fragments (Review Focus #5)', () => {
    const segs: WhisperSegment[] = [
      { start: 0, end: 10, text: '请不吝点赞 订阅 转发 打赏支持明镜与点点栏目', avg_logprob: -0.2 },
      { start: 10, end: 11, text: '啊啊啊', avg_logprob: -0.3 },
      { start: 11, end: 12, text: '啊啊啊', avg_logprob: -0.3 },
      { start: 12, end: 13, text: '啊啊啊', avg_logprob: -0.3 },
      { start: 13, end: 14, text: 'a', avg_logprob: -1.5 },
      { start: 14, end: 15, text: '  ', avg_logprob: -0.1 },
      { start: 15, end: 16, text: ' 同学们早上好 ', avg_logprob: -0.5 },
    ]
    const cues = segmentsToCues(segs, { ...plan, ownStart: 0, ownEnd: Infinity }, 0, HALLUCINATION_PATTERNS)
    expect(cues.map((c) => c.zh)).toEqual(['啊啊啊', '同学们早上好'])
  })
})

describe('isHallucination', () => {
  it('matches known patterns ignoring whitespace', () => {
    expect(isHallucination('请不吝点赞 订阅 转发 打赏支持明镜与点点栏目', HALLUCINATION_PATTERNS)).toBe(true)
    expect(isHallucination('同学们早上好', HALLUCINATION_PATTERNS)).toBe(false)
  })
})

describe('chunk boundary (final review I1)', () => {
  it('drops a sentence the previous chunk owns when audio starts one fragment early', () => {
    // Chunk B sở hữu [30, 60) nhưng audio bắt đầu từ 25 (audioFrom = ownFrom - 1).
    const planB = { audioFrom: 5, ownFrom: 6, ownTo: 12, audioTo: 13, ownStart: 30, ownEnd: 60 }
    const segs: WhisperSegment[] = [
      { start: 3.0, end: 6.5, text: '我们今天来看看这个东西', avg_logprob: -0.2 }, // abs 28 → của chunk A
      { start: 6.6, end: 8, text: '真的很好', avg_logprob: -0.2 }, // abs 31.6 → của B
    ]
    expect(segmentsToCues(segs, planB, 25, HALLUCINATION_PATTERNS).map((c) => c.zh)).toEqual(['真的很好'])
  })
})
