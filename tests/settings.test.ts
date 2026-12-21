import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  MAX_VIDEO_PROFILES,
  STYLE_PRESETS,
  endpointFor,
  migrateSettings,
  needsRestart,
  profileFor,
  promptHash,
  reasoningLadder,
  setVideoProfile,
  videoKey,
  withVideoStyle,
} from '../src/shared/settings'

describe('reasoningLadder', () => {
  it('goes from no reasoning up to the provider default, in each API\'s own format', () => {
    expect(reasoningLadder('https://api.groq.com/openai/v1')).toEqual([
      { reasoning_effort: 'none' },
      { reasoning_effort: 'minimal' },
      { reasoning_effort: 'low' },
      {},
    ])
    expect(reasoningLadder('https://openrouter.ai/api/v1')).toEqual([
      { reasoning: { effort: 'none' } },
      { reasoning: { effort: 'minimal' } },
      { reasoning: { effort: 'low' } },
      {},
    ])
  })
})

describe('promptHash', () => {
  it('is a stable 8-hex digest that changes with the style', () => {
    const a = promptHash({ styleText: 'A', glossary: '', languageMode: 'zh' })
    expect(a).toMatch(/^[0-9a-f]{8}$/)
    expect(promptHash({ styleText: 'A', glossary: '', languageMode: 'zh' })).toBe(a)
    expect(promptHash({ styleText: 'B', glossary: '', languageMode: 'zh' })).not.toBe(a)
    expect(promptHash({ styleText: 'A', glossary: 'x = y', languageMode: 'zh' })).not.toBe(a)
    // Ngôn ngữ mặc định giữ nguyên hash cũ (bản dịch đã lưu vẫn dùng được), ngôn ngữ khác thì đổi hash.
    expect(promptHash({ styleText: 'A', glossary: '', languageMode: 'zh', targetLang: 'Tiếng Việt' })).toBe(a)
    expect(promptHash({ styleText: 'A', glossary: '', languageMode: 'zh', targetLang: 'vi' })).toBe(a)
    expect(promptHash({ styleText: 'A', glossary: '', languageMode: 'zh', targetLang: 'English' })).not.toBe(a)
  })
})

describe('defaults', () => {
  it('uses the spec defaults', () => {
    expect(videoKey({ bvid: 'BV1x', cid: 5 })).toBe('BV1x:5')
    expect(DEFAULT_SETTINGS.translateModels[0]).toBe('qwen/qwen3.8-27b')
    expect(DEFAULT_SETTINGS.sttModels).toEqual(['whisper-large-v3', 'whisper-large-v3-turbo'])
    expect(DEFAULT_SETTINGS.baseUrl).toBe('https://api.groq.com/openai/v1')
    expect(DEFAULT_SETTINGS.profiles.map((p) => p.id)).toEqual(['natural', 'young', 'formal', 'game'])
    expect(DEFAULT_SETTINGS.profiles[0].text).toBe(STYLE_PRESETS.natural.text)
    expect(DEFAULT_SETTINGS.defaultProfileId).toBe('natural')
    expect(DEFAULT_SETTINGS.displayMode).toBe('bilingual')
    expect(DEFAULT_SETTINGS.fontSize).toBe(22)
    expect(DEFAULT_SETTINGS.apiKey).toBe('')
  })
})

describe('endpointFor', () => {
  const base = { ...DEFAULT_SETTINGS, apiKey: 'groq-key' }
  it('falls back to the shared connection when nothing is overridden', () => {
    expect(endpointFor(base, 'translate')).toEqual({ baseUrl: base.baseUrl, apiKey: 'groq-key' })
  })
  it('uses an own key on the shared base URL', () => {
    expect(endpointFor({ ...base, sttApiKey: 'k2' }, 'stt')).toEqual({ baseUrl: base.baseUrl, apiKey: 'k2' })
    expect(endpointFor({ ...base, sttApiKey: 'k2' }, 'translate').apiKey).toBe('groq-key')
  })
  it('never sends the shared key to an overridden base URL', () => {
    expect(endpointFor({ ...base, translateBaseUrl: 'https://other/v1' }, 'translate')).toEqual({ baseUrl: 'https://other/v1', apiKey: '' })
    expect(endpointFor({ ...base, translateBaseUrl: 'https://other/v1', translateApiKey: 'o' }, 'translate')).toEqual({
      baseUrl: 'https://other/v1',
      apiKey: 'o',
    })
  })
})

describe('needsRestart (final review I3)', () => {
  const base = { ...DEFAULT_SETTINGS, apiKey: 'k' }
  it('ignores display-only changes', () => {
    expect(needsRestart(base, { ...base, fontSize: 30, displayMode: 'vi' }, 'BV1')).toBe(false)
  })
  it('ignores moving or locking the subtitles, and keys an older saved copy lacked', () => {
    expect(needsRestart(base, { ...base, subX: 0.3, subY: 0.05, subLocked: true, subBackdrop: true }, 'BV1')).toBe(false)
    const { ocrModel: _o, source: _s, ...old } = base
    expect(needsRestart(old, { ...base, subY: 0.1 }, 'BV1')).toBe(false)
  })
  it('ignores disabling another video', () => {
    expect(needsRestart(base, { ...base, disabledVideos: ['BV9'] }, 'BV1')).toBe(false)
  })
  it('restarts when this video is toggled or translation inputs change', () => {
    expect(needsRestart(base, { ...base, disabledVideos: ['BV1'] }, 'BV1')).toBe(true)
    expect(needsRestart(base, { ...base, enabled: false }, 'BV1')).toBe(true)
    expect(needsRestart(base, { ...base, defaultProfileId: 'game' }, 'BV1')).toBe(true)
    expect(needsRestart(base, { ...base, translateModels: ['m'] }, 'BV1')).toBe(true)
    expect(needsRestart(base, { ...base, apiKey: 'k2' }, 'BV1')).toBe(true)
    expect(needsRestart(base, { ...base, translateBaseUrl: 'https://o/v1' }, 'BV1')).toBe(true)
    expect(needsRestart(base, { ...base, targetLang: 'English' }, 'BV1')).toBe(true)
    expect(needsRestart(undefined, base, 'BV1')).toBe(true)
  })
})

describe('style profiles', () => {
  const profiles = [
    { id: 'a', name: 'A', text: 'văn A', glossary: 'x = y' },
    { id: 'b', name: 'B', text: 'văn B', glossary: '' },
  ]
  const base = { ...DEFAULT_SETTINGS, profiles, defaultProfileId: 'a', videoProfiles: { BV1: 'b' } }

  it('resolves the video profile, then the default, then the first', () => {
    expect(profileFor(base, 'BV1').id).toBe('b')
    expect(profileFor(base, 'BV2').id).toBe('a')
    expect(profileFor({ ...base, defaultProfileId: 'gone', videoProfiles: { BV1: 'gone' } }, 'BV1').id).toBe('a')
    expect(withVideoStyle(base, 'BV2')).toMatchObject({ styleText: 'văn A', glossary: 'x = y' })
    expect(withVideoStyle(base, 'BV1')).toMatchObject({ styleText: 'văn B', glossary: '' })
  })

  it('restarts only sessions whose resolved profile changed', () => {
    expect(needsRestart(base, { ...base, videoProfiles: { BV1: 'a' } }, 'BV1')).toBe(true)
    expect(needsRestart(base, { ...base, videoProfiles: { BV1: 'a' } }, 'BV2')).toBe(false)
    const editedB = { ...base, profiles: [profiles[0], { ...profiles[1], text: 'mới' }] }
    expect(needsRestart(base, editedB, 'BV1')).toBe(true)
    expect(needsRestart(base, editedB, 'BV2')).toBe(false)
    const renamedB = { ...base, profiles: [profiles[0], { ...profiles[1], name: 'Tên mới' }] }
    expect(needsRestart(base, renamedB, 'BV1')).toBe(false)
  })

  it('sets, clears and caps per-video profiles', () => {
    expect(setVideoProfile({}, 'BV1', 'game')).toEqual({ BV1: 'game' })
    expect(setVideoProfile({ BV1: 'game' }, 'BV1', null)).toEqual({})
    let m: Record<string, string> = {}
    for (let i = 0; i <= MAX_VIDEO_PROFILES; i++) m = setVideoProfile(m, `BV${i}`, 'x')
    expect(Object.keys(m)).toHaveLength(MAX_VIDEO_PROFILES)
    expect('BV0' in m).toBe(false)
  })

  it('migrates an old custom style into a profile', () => {
    const m = migrateSettings({ styleText: 'Kiểu riêng của tôi', glossary: 'UP主 = UP chủ', stylePreset: 'custom' })
    const mine = m.profiles!.find((p) => p.text === 'Kiểu riêng của tôi')!
    expect(mine).toMatchObject({ name: 'Của tôi', glossary: 'UP主 = UP chủ' })
    expect(m.defaultProfileId).toBe(mine.id)
    expect(migrateSettings({ styleText: STYLE_PRESETS.young.text, stylePreset: 'young' }).defaultProfileId).toBe('young')
    expect(migrateSettings({ profiles, defaultProfileId: 'b' })).toMatchObject({ profiles, defaultProfileId: 'b' })
  })

  it('old "speech" source meant Bilibili subtitles first, then listening: that is now the Bilibili source', () => {
    expect(migrateSettings({ source: 'speech' }).source).toBe('bilibili')
    expect(migrateSettings({ source: 'stt' }).source).toBe('stt')
    expect(migrateSettings({ source: 'ocr' }).source).toBe('ocr')
    expect(DEFAULT_SETTINGS.source).toBe('bilibili')
  })
})
