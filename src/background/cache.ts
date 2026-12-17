import { openDB, type IDBPDatabase } from 'idb'
import type { Cue } from '../shared/types'

export interface VideoCache {
  /** translations: bản dịch theo id (kể cả cue không có trong transcript, ví dụ sub Bilibili). */
  load(key: string, promptHash: string): Promise<{ cues: Cue[]; covered: [number, number][]; translations: Record<string, string> }>
  addTranscript(key: string, cues: Cue[], range: [number, number]): Promise<void>
  addTranslations(key: string, promptHash: string, map: Record<string, string>): Promise<void>
  /** Xóa transcript và bản dịch của văn phong hiện tại (nút ↻ Dịch lại: nghe và dịch lại từ đầu). */
  clearVideo(key: string, promptHash: string): Promise<void>
  /** Dữ liệu phụ theo video (bối cảnh, nhân vật). Nằm cùng store bản dịch nên prune dọn theo. */
  getMeta<T>(key: string, name: string): Promise<T | undefined>
  putMeta(key: string, name: string, value: unknown): Promise<void>
  prune(maxVideos: number): Promise<void>
}

interface TranscriptRec {
  cues: Cue[]
  covered: [number, number][]
  lastAccess: number
}

const T = 'transcripts'
const V = 'translations'
const EPS = 0.05

export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && r[0] <= last[1] + EPS) last[1] = Math.max(last[1], r[1])
    else out.push([r[0], r[1]])
  }
  return out
}

export async function openCache(dbName = 'blt-cache', now: () => number = () => Date.now()): Promise<VideoCache> {
  const db: IDBPDatabase = await openDB(dbName, 1, {
    upgrade(d) {
      d.createObjectStore(T)
      d.createObjectStore(V)
    },
  })

  return {
    async load(key, promptHash) {
      const rec = (await db.get(T, key)) as TranscriptRec | undefined
      const tr = ((await db.get(V, `${key}|${promptHash}`)) as Record<string, string> | undefined) ?? {}
      if (!rec) return { cues: [], covered: [], translations: tr }
      rec.lastAccess = now()
      await db.put(T, rec, key)
      const cues = rec.cues
        .map((c) => {
          const vi = tr[c.id] ?? (c.zh === '' ? c.vi : undefined)
          const out: Cue = { id: c.id, start: c.start, end: c.end, zh: c.zh }
          if (c.spk) out.spk = c.spk
          if (vi !== undefined) out.vi = vi
          return out
        })
        .sort((a, b) => a.start - b.start)
      return { cues, covered: rec.covered, translations: tr }
    },

    async addTranscript(key, cues, range) {
      const tx = db.transaction(T, 'readwrite')
      const rec = ((await tx.store.get(key)) as TranscriptRec | undefined) ?? { cues: [], covered: [], lastAccess: now() }
      const byId = new Map(rec.cues.map((c) => [c.id, c]))
      for (const c of cues) {
        const stored: Cue = { id: c.id, start: c.start, end: c.end, zh: c.zh }
        if (c.spk) stored.spk = c.spk
        if (c.zh === '' && c.vi !== undefined) stored.vi = c.vi // sub tiếng Việt có sẵn
        byId.set(c.id, stored)
      }
      rec.cues = [...byId.values()].sort((a, b) => a.start - b.start)
      rec.covered = mergeRanges([...rec.covered, range])
      rec.lastAccess = now()
      await tx.store.put(rec, key)
      await tx.done
    },

    async addTranslations(key, promptHash, map) {
      const k = `${key}|${promptHash}`
      const tx = db.transaction([T, V], 'readwrite')
      const cur = ((await tx.objectStore(V).get(k)) as Record<string, string> | undefined) ?? {}
      await tx.objectStore(V).put({ ...cur, ...map }, k)
      // Video chỉ có sub Bilibili không có transcript: tạo bản ghi rỗng để LRU prune vẫn dọn được.
      const rec = (await tx.objectStore(T).get(key)) as TranscriptRec | undefined
      await tx.objectStore(T).put(rec ? { ...rec, lastAccess: now() } : { cues: [], covered: [], lastAccess: now() }, key)
      await tx.done
    },

    async clearVideo(key, promptHash) {
      await db.delete(T, key)
      await db.delete(V, `${key}|${promptHash}`)
    },

    async getMeta(key, name) {
      return db.get(V, `${key}|@${name}`)
    },

    async putMeta(key, name, value) {
      await db.put(V, value, `${key}|@${name}`)
    },

    async prune(maxVideos) {
      const keys = (await db.getAllKeys(T)) as string[]
      if (keys.length <= maxVideos) return
      const recs = await Promise.all(keys.map(async (k) => ({ k, at: ((await db.get(T, k)) as TranscriptRec).lastAccess })))
      recs.sort((a, b) => a.at - b.at)
      const drop = new Set(recs.slice(0, recs.length - maxVideos).map((r) => r.k))
      const tx = db.transaction([T, V], 'readwrite')
      for (const k of drop) await tx.objectStore(T).delete(k)
      for (const vk of (await tx.objectStore(V).getAllKeys()) as string[]) {
        if (drop.has(vk.slice(0, vk.lastIndexOf('|')))) await tx.objectStore(V).delete(vk)
      }
      await tx.done
    },
  }
}
