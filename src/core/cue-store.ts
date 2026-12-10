import type { Cue } from '../shared/types'

export class CueStore {
  private byId = new Map<string, Cue>()
  private sorted: Cue[] = []
  private dirty = false

  upsert(cues: Cue[]): void {
    for (const c of cues) {
      const old = this.byId.get(c.id)
      const vi = c.vi ?? old?.vi
      const next: Cue = { ...c }
      if (vi !== undefined) next.vi = vi
      this.byId.set(c.id, next)
    }
    this.dirty = true
  }

  setVi(id: string, vi: string): void {
    const c = this.byId.get(id)
    if (c) c.vi = vi
  }

  private list(): Cue[] {
    if (this.dirty) {
      this.sorted = [...this.byId.values()].sort((a, b) => a.start - b.start)
      this.dirty = false
    }
    return this.sorted
  }

  at(t: number): Cue | null {
    const l = this.list()
    let lo = 0
    let hi = l.length - 1
    let idx = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (l[mid].start <= t) {
        idx = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    if (idx < 0) return null
    const c = l[idx]
    return t < c.end ? c : null
  }

  /** Cue chưa dịch có end > from và start < until, theo thứ tự thời gian. */
  missingVi(from: number, limit: number, until = Infinity): Cue[] {
    return this.list()
      .filter((c) => c.zh !== '' && c.vi === undefined && c.end > from && c.start < until)
      .slice(0, limit)
  }

  contextBefore(t: number, n: number): { zh: string; vi: string }[] {
    return this.list()
      .filter((c) => c.start < t && c.vi !== undefined && c.zh !== '')
      .slice(-n)
      .map((c) => ({ zh: c.zh, vi: c.vi! }))
  }

  /** Câu gốc của n cue bắt đầu sau thời điểm t. */
  zhAfter(t: number, n: number): string[] {
    return this.list()
      .filter((c) => c.start > t && c.zh !== '')
      .slice(0, n)
      .map((c) => c.zh)
  }

  clear(): void {
    this.byId.clear()
    this.sorted = []
    this.dirty = false
  }

  size(): number {
    return this.byId.size
  }
}
