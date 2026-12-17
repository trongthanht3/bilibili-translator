// Đọc phụ đề in cứng (OCR): cắt dải dưới của khung hình từ một đoạn luồng hình (fMP4), xếp nhiều dải
// có đánh số vào một ảnh để model đọc một lượt. Chạy trong trang vì cần thẻ <video> để giải mã.
import type { OcrSheets } from '../shared/types'

export const OCR_STEP = 0.5
const ROWS = 20
/** Vùng phụ đề in cứng hay nằm, theo tỉ lệ chiều cao khung hình. */
const BAND: [number, number] = [0.78, 0.98]
/** Ảnh nhỏ cho nhẹ đường upload (khoảng 350 KB mỗi đoạn 30s); thử trên 2 video vẫn đọc đúng hết ở cỡ gốc 360p. */
const SCALE = 1
const LABEL_W = 70
const GAP = 3

const once = (v: HTMLVideoElement, ev: string) =>
  new Promise<void>((res, rej) => {
    v.addEventListener(ev, () => res(), { once: true })
    v.addEventListener('error', () => rej(new Error(`video decode: ${v.error?.message ?? v.error?.code}`)), { once: true })
  })

async function jpegB64(c: OffscreenCanvas): Promise<string> {
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.7 })
  return new Promise((res) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result).split(',')[1])
    r.readAsDataURL(blob)
  })
}

/** `buf` là init + các fragment phủ [from, to); fMP4 giữ mốc thời gian gốc nên seek thẳng tới giây của video. */
export async function subtitleSheets(buf: ArrayBuffer, from: number, to: number): Promise<OcrSheets> {
  const url = URL.createObjectURL(new Blob([buf], { type: 'video/mp4' }))
  const v = document.createElement('video')
  v.muted = true
  v.preload = 'auto'
  try {
    const loaded = once(v, 'loadeddata')
    v.src = url
    await loaded
    const n = Math.max(0, Math.floor((to - from) / OCR_STEP))
    const sw = v.videoWidth
    const y0 = v.videoHeight * BAND[0]
    const bh = v.videoHeight * (BAND[1] - BAND[0])
    const w = Math.round(sw * SCALE)
    const h = Math.round(bh * SCALE)
    const sheets: string[] = []
    for (let i = 0; i < n; i += ROWS) {
      const rows = Math.min(ROWS, n - i)
      const c = new OffscreenCanvas(LABEL_W + w, rows * (h + GAP))
      const g = c.getContext('2d')!
      g.fillStyle = '#fff'
      g.fillRect(0, 0, c.width, c.height)
      g.font = 'bold 26px sans-serif'
      for (let k = 0; k < rows; k++) {
        const seeked = once(v, 'seeked')
        v.currentTime = from + (i + k + 0.5) * OCR_STEP
        await seeked
        const y = k * (h + GAP)
        g.drawImage(v, 0, y0, sw, bh, LABEL_W, y, w, h)
        g.fillStyle = '#d00'
        g.fillText(String(i + k + 1), 6, y + h / 2 + 9)
        g.fillRect(0, y + h, c.width, GAP)
      }
      sheets.push(await jpegB64(c))
    }
    return { from, step: OCR_STEP, n, per: ROWS, sheets }
  } finally {
    v.removeAttribute('src')
    v.load()
    URL.revokeObjectURL(url)
  }
}
