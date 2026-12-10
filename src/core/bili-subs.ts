import type { Cue } from '../shared/types'

export interface SubtitleEntry {
  lan: string
  subtitle_url: string
}

export interface PickedSubtitle {
  url: string
  lan: string
  translate: boolean
}

/** targetCode: mã ngôn ngữ đích (vi, en…). Có sub người làm bằng ngôn ngữ đó thì dùng thẳng, không cần dịch. */
export function pickSubtitle(list: SubtitleEntry[], targetCode?: string): PickedSubtitle | null {
  const usable = list.filter((s) => s.subtitle_url)
  const own = targetCode ? usable.find((s) => s.lan.startsWith(targetCode)) : undefined
  const human = usable.find((s) => s.lan.startsWith('zh'))
  const ai = usable.find((s) => s.lan.startsWith('ai-zh'))
  const pick = own ?? human ?? ai
  if (!pick) return null
  const url = pick.subtitle_url.startsWith('//') ? `https:${pick.subtitle_url}` : pick.subtitle_url
  return { url, lan: pick.lan, translate: pick !== own }
}

export function bodyToCues(body: { from: number; to: number; content: string }[], translate: boolean): Cue[] {
  return body.map((b) => {
    const cue: Cue = { id: String(Math.round(b.from * 100)), start: b.from, end: b.to, zh: translate ? b.content : '' }
    if (!translate) cue.vi = b.content
    return cue
  })
}
