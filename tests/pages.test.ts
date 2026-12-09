import { describe, expect, it } from 'vitest'
import { VIDEO_PAGES } from '../src/shared/pages'

/** Chuyển match pattern của Chrome (chỉ phần path có *) sang RegExp để kiểm. */
const toRe = (p: string) => new RegExp('^' + p.replace(/[.?+^$()[\]{}|\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
const matches = (url: string) => VIDEO_PAGES.some((p) => toRe(p).test(url))

describe('VIDEO_PAGES', () => {
  it('matches video pages with or without a locale prefix', () => {
    expect(matches('https://www.bilibili.com/video/BV1BUCiztE9z/')).toBe(true)
    expect(matches('https://www.bilibili.com/en/video/BV1BUCiztE9z/')).toBe(true)
    expect(matches('https://www.bilibili.com/vi/video/BV12yHKzAEx7/?spm_id_from=333.1387.homepage.video_card.click')).toBe(true)
  })
  it('does not match non-video pages', () => {
    expect(matches('https://www.bilibili.com/')).toBe(false)
    expect(matches('https://www.bilibili.com/bangumi/play/ep1')).toBe(false)
  })
})
