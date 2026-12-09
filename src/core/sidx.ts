import type { Fragment } from '../shared/types'

/**
 * Đọc box `sidx` (DASH SegmentBase) thành danh sách fragment.
 * `box` bắt đầu ở 4 byte size; `boxFileOffset` là vị trí của box trong file.
 */
export function parseSidx(box: Uint8Array, boxFileOffset: number): Fragment[] {
  const dv = new DataView(box.buffer, box.byteOffset, box.byteLength)
  let p = 8
  const version = dv.getUint8(p)
  p += 4 // version + flags
  p += 4 // reference_ID
  const timescale = dv.getUint32(p)
  p += 4
  let ept: number
  let firstOffset: number
  if (version === 0) {
    ept = dv.getUint32(p)
    firstOffset = dv.getUint32(p + 4)
    p += 8
  } else {
    ept = Number(dv.getBigUint64(p))
    firstOffset = Number(dv.getBigUint64(p + 8))
    p += 16
  }
  p += 2 // reserved
  const count = dv.getUint16(p)
  p += 2

  const frags: Fragment[] = []
  let offset = boxFileOffset + box.length + firstOffset
  let t = ept
  for (let i = 0; i < count; i++) {
    const size = dv.getUint32(p) & 0x7fffffff
    const dur = dv.getUint32(p + 4)
    frags.push({ index: i, start: t / timescale, dur: dur / timescale, offset, size })
    offset += size
    t += dur
    p += 12
  }
  return frags
}

export function buildChunkBytes(init: Uint8Array, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(init.length + body.length)
  out.set(init, 0)
  out.set(body, init.length)
  return out
}
