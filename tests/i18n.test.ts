// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { applyI18n, setUiLang, t, uiLang } from '../src/shared/i18n'

describe('i18n giao diện', () => {
  afterEach(() => setUiLang('en'))

  it('mặc định English, mã lạ về English, điền biến', () => {
    expect(t('ahead', { s: 45 })).toBe('45s ahead')
    setUiLang('vi')
    expect(t('modelsLoaded', { tr: 3, stt: 1 })).toMatch(/^Có 3 model dịch, 1 model nghe/)
    setUiLang('xx')
    expect(uiLang()).toBe('en')
  })

  it('applyI18n điền chữ và placeholder', () => {
    setUiLang('vi')
    document.body.innerHTML = '<b data-i18n="save"></b><input data-i18n-ph="useAbove">'
    applyI18n()
    expect(document.querySelector('b')!.textContent).toBe('Lưu')
    expect(document.querySelector('input')!.placeholder).toBe('Trống = dùng ở trên')
    expect(document.documentElement.lang).toBe('vi')
  })
})
