import { describe, expect, it } from 'vitest'
import { buildChunkBytes, parseSidx } from '../src/core/sidx'

/** Dựng box sidx theo ISO/IEC 14496-12. */
function makeSidx(version: 0 | 1, timescale: number, ept: number, firstOffset: number, refs: [number, number][]): Uint8Array {
  const headLen = 8 + 4 + 4 + 4 + (version === 0 ? 8 : 16) + 4
  const len = headLen + refs.length * 12
  const buf = new Uint8Array(len)
  const dv = new DataView(buf.buffer)
  let p = 0
  dv.setUint32(p, len); p += 4
  buf.set([0x73, 0x69, 0x64, 0x78], p); p += 4 // 'sidx'
  dv.setUint8(p, version); p += 4 // version + flags
  dv.setUint32(p, 1); p += 4 // reference_ID
  dv.setUint32(p, timescale); p += 4
  if (version === 0) {
    dv.setUint32(p, ept); dv.setUint32(p + 4, firstOffset); p += 8
  } else {
    dv.setBigUint64(p, BigInt(ept)); dv.setBigUint64(p + 8, BigInt(firstOffset)); p += 16
  }
  p += 2 // reserved
  dv.setUint16(p, refs.length); p += 2
  for (const [size, dur] of refs) {
    dv.setUint32(p, size & 0x7fffffff)
    dv.setUint32(p + 4, dur)
    dv.setUint32(p + 8, 0x90000000)
    p += 12
  }
  return buf
}

describe('parseSidx', () => {
  it('maps a version-0 box to fragments with absolute file offsets', () => {
    const box = makeSidx(0, 48000, 0, 0, [[1000, 240640], [1200, 240640], [900, 120000]])
    const f = parseSidx(box, 837)
    expect(f.map((x) => x.index)).toEqual([0, 1, 2])
    expect(f[0]).toEqual({ index: 0, start: 0, dur: 240640 / 48000, offset: 837 + box.length, size: 1000 })
    expect(f[1].offset).toBe(837 + box.length + 1000)
    expect(f[2].start).toBeCloseTo(481280 / 48000)
    expect(f[2].size).toBe(900)
  })

  it('reads 64-bit fields and first_offset in a version-1 box', () => {
    const box = makeSidx(1, 1000, 500, 16, [[10, 1000]])
    const f = parseSidx(box, 0)
    expect(f[0]).toMatchObject({ start: 0.5, dur: 1, offset: box.length + 16, size: 10 })
  })
})

describe('buildChunkBytes', () => {
  it('concatenates init and body', () => {
    expect(buildChunkBytes(new Uint8Array([1, 2]), new Uint8Array([3]))).toEqual(new Uint8Array([1, 2, 3]))
  })
})
