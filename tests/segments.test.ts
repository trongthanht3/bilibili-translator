import { describe, expect, it } from 'vitest'
import { MAX_CUE_CHARS, isHallucination, segmentsToCues, splitSegment, type WhisperSegment } from '../src/core/segments'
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

describe('splitSegment (Whisper gộp nhiều câu vào một segment dài)', () => {
  it('keeps a short segment as one line', () => {
    expect(splitSegment({ start: 1, end: 3, text: '真的很好' })).toEqual([{ start: 1, end: 3, text: '真的很好' }])
  })

  it('splits at punctuation/spaces and at word boundaries, timing proportional to characters', () => {
    const text = '哥拿着弟弟孝敬你啊拿着呀别客气拿着拿着放回去吧我们都吃饱了不差你这顶有事哪有这么惨等我们打完老太一起走好'
    const lines = splitSegment({ start: 45, end: 66, text })
    expect(lines.length).toBeGreaterThan(2)
    expect(lines.map((l) => l.text).join('')).toBe(text)
    expect(lines[0].text).toBe('哥拿着弟弟孝敬你啊')
    for (const l of lines) expect([...l.text].length).toBeLessThanOrEqual(MAX_CUE_CHARS)
    expect(lines[0].start).toBe(45)
    expect(lines.at(-1)!.end).toBe(66)
    for (let i = 1; i < lines.length; i++) expect(lines[i].start).toBe(lines[i - 1].end)
    expect(lines[1].start).toBeCloseTo(45 + (21 * 9) / [...text].length)
    expect(splitSegment({ start: 0, end: 9, text: '今天就给你尝尝奶奶的60发M700超长带胎弹鼓' }).some((l) => l.text.includes('M700'))).toBe(true)
  })

  it('keeps the part of a long segment that starts inside the owned range (no gap at chunk seams)', () => {
    // Chunk sở hữu [95, 125), audio từ 90: segment 90→118 vắt qua ranh giới.
    const planC = { audioFrom: 18, ownFrom: 19, ownTo: 25, audioTo: 26, ownStart: 95, ownEnd: 125 }
    const segs: WhisperSegment[] = [{ start: 0, end: 28, text: '今天就给你尝尝奶奶的六十发超长弹鼓 老太太更年期了吗 这么爆炸啊 先拉他正在救援 我没子弹了', avg_logprob: -0.2 }]
    const cues = segmentsToCues(segs, planC, 90, HALLUCINATION_PATTERNS)
    expect(cues.map((c) => c.zh)).toEqual(['的六十发超长弹鼓 老太太更年期了吗', '这么爆炸啊 先拉他正在救援', '我没子弹了'])
    expect(cues[0].start).toBeGreaterThanOrEqual(95)
  })
})
