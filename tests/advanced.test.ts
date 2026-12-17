import { describe, expect, it } from 'vitest'
import { frameRect, parseOcrRows, parseSpeakers, pickFrames, rowsToCues, speakerPrompt } from '../src/background/advanced'
import { promptHash } from '../src/shared/settings'

describe('videoshot frames', () => {
  it('spreads frames over the video and finds them in the sprite sheets', () => {
    expect(pickFrames(208)).toEqual([17, 52, 86, 121, 156, 190])
    expect(pickFrames(3)).toEqual([0, 1, 2])
    expect(pickFrames(0)).toEqual([])
    const shot = { image: ['a', 'b', 'c'], cols: 10, rows: 10, w: 480, h: 270, count: 208 }
    expect(frameRect(shot, 0)).toEqual({ sheet: 0, x: 0, y: 0 })
    expect(frameRect(shot, 121)).toEqual({ sheet: 1, x: 480, y: 540 })
  })
})

describe('speaker labels', () => {
  it('numbers the lines with clip-relative times and lists known characters', () => {
    const p = speakerPrompt([{ start: 1, end: 2.25, zh: '说啥呢你' }], [{ id: 'C1', gender: 'male', name: 'D-Wolf' }])
    expect(p).toContain('1. [1.0s–2.3s] 说啥呢你')
    expect(p).toContain('- C1: male, D-Wolf')
  })

  it('reads fenced JSON, merges characters and tolerates junk', () => {
    const known = [{ id: 'C1', gender: 'male' }]
    const r = parseSpeakers('```json\n{"characters":[{"id":"C2","gender":"female"}],"lines":[{"n":1,"speaker":"C2","to":"C1"},{"n":2,"speaker":"C1","to":"group"},{"n":"x"}]}\n```', known)
    expect([...r.labels]).toEqual([
      [1, 'C2 (female) → C1 (male)'],
      [2, 'C1 (male) → group'],
    ])
    expect(r.characters.map((c) => c.id)).toEqual(['C1', 'C2'])
    expect(parseSpeakers('no json here', known)).toEqual({ labels: new Map(), characters: known })
    expect(parseSpeakers('{broken', known).labels.size).toBe(0)
  })
})

describe('promptHash with advanced features', () => {
  it('is unchanged when they are off, and separate when on', () => {
    const base = { styleText: 's', glossary: '', languageMode: 'zh' as const }
    expect(promptHash({ ...base, videoContext: false, speakerLabels: false })).toBe(promptHash(base))
    const all = new Set([promptHash(base), promptHash({ ...base, videoContext: true }), promptHash({ ...base, speakerLabels: true })])
    expect(all.size).toBe(3)
  })
})

describe('burned-in subtitles (OCR)', () => {
  it('merges consecutive strips of the same line into one cue, tolerating a missed strip and misreads', () => {
    const rows = parseOcrRows('```\n1|\n2|我就是来吃剩饭的\n3|我就是来吃剩饭的\n4|我就是来吃乘饭的\n 5 | \n6|我就是来吃剩饭的\n7|您当老板的\n9|大人大量\nnoise\n```')
    expect(rowsToCues(rows, { from: 60, step: 0.5, n: 10 })).toEqual([
      { id: 'o6050', start: 60.5, end: 63, zh: '我就是来吃剩饭的' },
      { id: 'o6300', start: 63, end: 63.5, zh: '您当老板的' },
      { id: 'o6400', start: 64, end: 64.5, zh: '大人大量' },
    ])
  })

  it('ignores rows outside the chunk', () => {
    expect(rowsToCues(new Map([[0, '啊'], [3, '嗯'], [4, '好']]), { from: 0, step: 0.5, n: 3 })).toEqual([{ id: 'o100', start: 1, end: 1.5, zh: '嗯' }])
  })
})
