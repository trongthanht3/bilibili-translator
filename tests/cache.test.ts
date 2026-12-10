import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { openCache } from '../src/background/cache'
import type { Cue } from '../src/shared/types'

const cue = (start: number, zh: string): Cue => ({ id: String(Math.round(start * 100)), start, end: start + 2, zh })
let n = 0
const fresh = () => openCache(`test-${++n}`)

describe('VideoCache', () => {
  it('merges transcripts and covered ranges', async () => {
    const c = await fresh()
    await c.addTranscript('v:1', [cue(0, 'a'), cue(10, 'b')], [0, 35])
    await c.addTranscript('v:1', [cue(40, 'c'), cue(10, 'b')], [35, 70])
    const r = await c.load('v:1', 'h1')
    expect(r.covered).toEqual([[0, 70]])
    expect(r.cues.map((x) => x.zh)).toEqual(['a', 'b', 'c'])
    expect(r.cues.every((x) => x.vi === undefined)).toBe(true)
  })

  it('keeps disjoint ranges separate', async () => {
    const c = await fresh()
    await c.addTranscript('v:1', [], [0, 10])
    await c.addTranscript('v:1', [], [50, 60])
    await c.addTranscript('v:1', [], [9.98, 20])
    expect((await c.load('v:1', 'h')).covered).toEqual([[0, 20], [50, 60]])
  })

  it('attaches translations only for the matching prompt hash (acceptance #8)', async () => {
    const c = await fresh()
    const a = cue(0, 'a')
    await c.addTranscript('v:1', [a], [0, 5])
    await c.addTranslations('v:1', 'h1', { [a.id]: 'A' })
    expect((await c.load('v:1', 'h1')).cues[0].vi).toBe('A')
    expect((await c.load('v:1', 'h2')).cues[0].vi).toBeUndefined()
  })

  it('keeps built-in vi of untranslated subtitle cues', async () => {
    const c = await fresh()
    await c.addTranscript('v:1', [{ id: '0', start: 0, end: 1, zh: '', vi: 'Xin chào' }], [0, 1])
    expect((await c.load('v:1', 'h9')).cues[0].vi).toBe('Xin chào')
  })

  it('returns empty data for unknown videos', async () => {
    const c = await fresh()
    expect(await c.load('x:1', 'h')).toEqual({ cues: [], covered: [], translations: {} })
  })

  it('returns translations even without a transcript (subtitle videos, final review C2)', async () => {
    const c = await fresh()
    await c.addTranslations('s:1', 'h1', { '0': 'Xin chào' })
    expect(await c.load('s:1', 'h1')).toEqual({ cues: [], covered: [], translations: { '0': 'Xin chào' } })
    expect((await c.load('s:1', 'h2')).translations).toEqual({})
  })

  it('clears the transcript and one style\'s translations, keeps other styles', async () => {
    const c = await fresh()
    await c.addTranscript('s:1', [cue(0, '你好')], [0, 5])
    await c.addTranslations('s:1', 'h1', { '0': 'Cũ' })
    await c.addTranslations('s:1', 'h2', { '0': 'Khác' })
    await c.clearVideo('s:1', 'h1')
    const r = await c.load('s:1', 'h1')
    expect(r.translations).toEqual({})
    expect(r.cues).toEqual([])
    expect(r.covered).toEqual([])
    expect((await c.load('s:1', 'h2')).translations).toEqual({ '0': 'Khác' })
  })

  it('prunes least recently used videos', async () => {
    let t = 0
    const c = await openCache(`test-${++n}`, () => ++t)
    for (const k of ['a:1', 'b:1', 'c:1']) {
      await c.addTranscript(k, [cue(0, k)], [0, 5])
      await c.addTranslations(k, 'h', { '0': k })
    }
    await c.load('a:1', 'h')
    await c.prune(2)
    expect((await c.load('b:1', 'h')).cues).toEqual([])
    expect((await c.load('a:1', 'h')).cues).toHaveLength(1)
    expect((await c.load('c:1', 'h')).cues).toHaveLength(1)
  })
})
