import { describe, expect, it } from 'vitest'
import { TrackExpiredError, fetchRange, smallVideo } from '../src/content/main-world'
import type { AudioTrack } from '../src/shared/types'

const track: AudioTrack = { url: 'https://a/main', backupUrls: ['https://b/backup'], initRange: [0, 9], indexRange: [10, 19], bandwidth: 1 }

function fakeFetch(map: Record<string, number>, seen: { url: string; range: string | null }[] = []) {
  return (async (url: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get('Range')
    seen.push({ url, range })
    const status = map[url] ?? 404
    if (status < 0) throw new TypeError('network')
    return new Response(status < 300 ? new Uint8Array([url.length]) : null, { status })
  }) as unknown as typeof fetch
}

describe('fetchRange', () => {
  it('falls back to the backup url when the main url is expired', async () => {
    const seen: { url: string; range: string | null }[] = []
    const bytes = await fetchRange(track, 5, 9, fakeFetch({ 'https://a/main': 403, 'https://b/backup': 206 }, seen))
    expect(bytes).toEqual(new Uint8Array(['https://b/backup'.length]))
    expect(seen.map((s) => s.range)).toEqual(['bytes=5-9', 'bytes=5-9'])
  })

  it('throws TrackExpiredError when every url fails', async () => {
    await expect(fetchRange(track, 0, 1, fakeFetch({ 'https://a/main': 403, 'https://b/backup': -1 }))).rejects.toBeInstanceOf(TrackExpiredError)
  })
})

import { parseVideoUrl } from '../src/content/main-world'

describe('parseVideoUrl', () => {
  it('handles locale-prefixed pages and the p parameter', () => {
    expect(parseVideoUrl('https://www.bilibili.com/en/video/BV1BUCiztE9z/?p=2')).toEqual({ bvid: 'BV1BUCiztE9z', p: 2 })
    expect(parseVideoUrl('https://www.bilibili.com/video/BV1x')).toEqual({ bvid: 'BV1x', p: 1 })
    expect(parseVideoUrl('https://www.bilibili.com/')).toBeNull()
  })
})

describe('smallVideo', () => {
  const v = (id: number, codecid: number, height: number, bandwidth: number) => ({ id, codecid, height, bandwidth, base_url: `u${id}-${codecid}`, segment_base: { initialization: '0-9', index_range: '10-19' } })
  it('picks the smallest AVC stream that is at least 360p', () => {
    const dash = { video: [v(64, 7, 720, 900), v(16, 12, 360, 100), v(16, 7, 360, 300), v(32, 7, 480, 500)] }
    expect(smallVideo(dash)).toMatchObject({ url: 'u16-7', video: true, initRange: [0, 9] })
  })
  it('falls back to the largest AVC under 360p, then to any stream', () => {
    expect(smallVideo({ video: [v(6, 7, 240, 50), v(15, 7, 300, 80)] }).url).toBe('u15-7')
    expect(smallVideo({ video: [v(16, 13, 360, 90)] }).url).toBe('u16-13')
    expect(() => smallVideo({})).toThrow()
  })
})
