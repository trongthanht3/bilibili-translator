import { describe, expect, it } from 'vitest'
import { bodyToCues, pickSubtitle } from '../src/core/bili-subs'

const list = [
  { lan: 'ai-zh', subtitle_url: '//aisubtitle.hdslb.com/a.json' },
  { lan: 'zh-CN', subtitle_url: '//x/b.json' },
]

describe('pickSubtitle', () => {
  it('prefers human Chinese over AI Chinese', () => {
    expect(pickSubtitle(list)).toEqual({ url: 'https://x/b.json', lan: 'zh-CN', translate: true })
  })
  it('falls back to AI Chinese', () => {
    expect(pickSubtitle([list[0]])!.lan).toBe('ai-zh')
  })
  it('uses a track in the target language directly without translating', () => {
    expect(pickSubtitle([{ lan: 'vi', subtitle_url: '//v' }, ...list], 'vi')).toMatchObject({ lan: 'vi', translate: false })
    expect(pickSubtitle([{ lan: 'en-US', subtitle_url: '//e' }, ...list], 'en')).toMatchObject({ lan: 'en-US', translate: false })
  })
  it('translates from Chinese when there is no track in the target language (or no language code)', () => {
    expect(pickSubtitle([{ lan: 'vi', subtitle_url: '//v' }, ...list], 'en')).toMatchObject({ lan: 'zh-CN', translate: true })
    expect(pickSubtitle([{ lan: 'vi', subtitle_url: '//v' }, ...list])).toMatchObject({ lan: 'zh-CN', translate: true })
    expect(pickSubtitle([{ lan: 'ai-en', subtitle_url: '//a' }, ...list], 'en')).toMatchObject({ lan: 'zh-CN', translate: true })
  })
  it('ignores entries with empty urls', () => {
    expect(pickSubtitle([{ lan: 'ai-zh', subtitle_url: '' }])).toBeNull()
    expect(pickSubtitle([])).toBeNull()
  })
})

describe('bodyToCues', () => {
  it('converts a body to cues with centisecond ids', () => {
    expect(bodyToCues([{ from: 1.234, to: 2, content: '你好' }], true)).toEqual([{ id: '123', start: 1.234, end: 2, zh: '你好' }])
  })
  it('stores untranslated tracks as vi', () => {
    expect(bodyToCues([{ from: 1, to: 2, content: 'Xin chào' }], false)[0]).toMatchObject({ zh: '', vi: 'Xin chào' })
  })
})
