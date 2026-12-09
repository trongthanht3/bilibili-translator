import { md5 } from 'js-md5'

const MIXIN = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7,
  16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
]

export function getMixinKey(imgKey: string, subKey: string): string {
  const raw = imgKey + subKey
  return MIXIN.map((i) => raw[i] ?? '').join('').slice(0, 32)
}

export function signWbi(params: Record<string, string | number>, imgKey: string, subKey: string, wts: number): string {
  const all: Record<string, string | number> = { ...params, wts }
  const query = Object.keys(all)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(all[k]).replace(/[!'()*]/g, ''))}`)
    .join('&')
  const wRid = md5(query + getMixinKey(imgKey, subKey))
  return `${query}&w_rid=${wRid}`
}
