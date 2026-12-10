import { describe, expect, it } from 'vitest'
import { CueStore } from '../src/core/cue-store'

describe('CueStore', () => {
  it('finds the cue at a time, keeps vi across upserts, lists missing and context', () => {
    const s = new CueStore()
    s.upsert([
      { id: '200', start: 2, end: 4, zh: 'b' },
      { id: '0', start: 0, end: 2, zh: 'a' },
    ])
    expect(s.at(1)!.id).toBe('0')
    expect(s.at(2)!.id).toBe('200')
    expect(s.at(5)).toBeNull()
    expect(s.at(-1)).toBeNull()
    s.setVi('0', 'A')
    s.upsert([{ id: '0', start: 0, end: 2, zh: 'a' }])
    expect(s.at(1)!.vi).toBe('A')
    expect(s.missingVi(0, 10).map((c) => c.id)).toEqual(['200'])
    expect(s.missingVi(5, 10)).toEqual([])
    expect(s.missingVi(0, 10, 2)).toEqual([])
    expect(s.missingVi(0, 10, 2.5).map((c) => c.id)).toEqual(['200'])
    expect(s.contextBefore(3, 4)).toEqual([{ zh: 'a', vi: 'A' }])
    expect(s.zhAfter(0, 5)).toEqual(['b'])
    expect(s.zhAfter(2, 5)).toEqual([])
    expect(s.size()).toBe(2)
    s.clear()
    expect(s.size()).toBe(0)
  })

  it('skips cues with empty zh in missingVi', () => {
    const s = new CueStore()
    s.upsert([{ id: '0', start: 0, end: 1, zh: '', vi: 'Xin chào' }])
    expect(s.missingVi(0, 10)).toEqual([])
    expect(s.at(0.5)!.vi).toBe('Xin chào')
  })
})
