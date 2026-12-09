import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, STYLE_PRESETS, promptHash, reasoningParams, videoKey } from '../src/shared/settings'

describe('reasoningParams', () => {
  it('disables reasoning for qwen and lowers it for gpt-oss', () => {
    expect(reasoningParams('qwen/qwen3.8-27b')).toEqual({ reasoning_effort: 'none' })
    expect(reasoningParams('openai/gpt-oss-20b')).toEqual({ reasoning_effort: 'low' })
    expect(reasoningParams('llama-x')).toEqual({})
  })
})

describe('promptHash', () => {
  it('is a stable 8-hex digest that changes with the style', () => {
    const a = promptHash({ styleText: 'A', glossary: '', languageMode: 'zh' })
    expect(a).toMatch(/^[0-9a-f]{8}$/)
    expect(promptHash({ styleText: 'A', glossary: '', languageMode: 'zh' })).toBe(a)
    expect(promptHash({ styleText: 'B', glossary: '', languageMode: 'zh' })).not.toBe(a)
    expect(promptHash({ styleText: 'A', glossary: 'x = y', languageMode: 'zh' })).not.toBe(a)
  })
})

describe('defaults', () => {
  it('uses the spec defaults', () => {
    expect(videoKey({ bvid: 'BV1x', cid: 5 })).toBe('BV1x:5')
    expect(DEFAULT_SETTINGS.translateModels[0]).toBe('qwen/qwen3.8-27b')
    expect(DEFAULT_SETTINGS.sttModels).toEqual(['whisper-large-v3', 'whisper-large-v3-turbo'])
    expect(DEFAULT_SETTINGS.baseUrl).toBe('https://api.groq.com/openai/v1')
    expect(DEFAULT_SETTINGS.styleText).toBe(STYLE_PRESETS.natural.text)
    expect(DEFAULT_SETTINGS.displayMode).toBe('bilingual')
    expect(DEFAULT_SETTINGS.fontSize).toBe(22)
    expect(DEFAULT_SETTINGS.apiKey).toBe('')
  })
})
