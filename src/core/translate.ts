import type { TranslateReq } from '../shared/messages'
import { targetLangInfo, type StyleInput } from '../shared/settings'

// Prompt viết bằng tiếng Anh để model nào cũng theo đúng, với bất kỳ ngôn ngữ đích nào.
export function systemPrompt(targetLang?: string): string {
  return `You translate Bilibili video subtitles into ${targetLangInfo(targetLang).prompt}. Each input line is \`number|source text\`. Reply with one translation per line as \`number|translation\`, keeping the numbers and their order, with no explanations or extra lines. The source comes from automatic speech recognition, so it may contain homophone errors and lack punctuation: translate the meaning that fits the context. Keep translations short and easy to read as subtitles. Write every translation in ${targetLangInfo(targetLang).prompt}, even when the style notes or glossary below are written in another language.`
}

export function buildTranslateBody(
  model: string,
  items: { zh: string; spk?: string }[],
  ctx: Pick<TranslateReq, 'context' | 'after' | 'title' | 'videoContext'>,
  s: StyleInput,
  /** Tham số reasoning (xem reasoningLadder). */
  reasoning: Record<string, unknown> = {},
): object {
  let system = systemPrompt(s.targetLang)
  if (s.styleText.trim()) system += `\n\nStyle: ${s.styleText.trim()}`
  if (s.glossary.trim()) system += `\n\nRequired glossary (source = translation):\n${s.glossary.trim()}`
  if (ctx.videoContext?.trim()) system += `\n\nVideo context (from frames of the video):\n${ctx.videoContext.trim()}`
  const spk = items.map((it, i) => (it.spk ? `${i + 1}: ${it.spk}` : '')).filter(Boolean)
  if (spk.length) system += `\n\nSome lines come with the speaker and the listener, identified from the voices. Use them to choose pronouns and forms of address that fit both people's gender.`

  let user = ''
  if (ctx.title?.trim()) user += `Video: ${ctx.title.trim()}\n\n`
  if (ctx.context.length) user += `Previous lines, already translated, do not translate again:\n${ctx.context.map((c) => `${c.zh} → ${c.vi}`).join('\n')}\n\n`
  // Câu phía sau được đánh số tiếp theo trong cùng danh sách: bản dịch luôn gắn với số của câu gốc nên không
  // thể lệch dòng (để riêng một khối không đánh số thì model nhỏ hay dịch nhầm chúng vào các dòng cần dịch).
  // Model có lỡ dịch cả chúng thì NumberedLineParser cũng bỏ qua số > items.length.
  if (spk.length) user += `Speaker → listener of the numbered lines below:\n${spk.join('\n')}\n\n`
  const n = items.length
  const after = ctx.after ?? []
  if (after.length) user += `Translate only lines 1–${n}. Lines ${n + 1}–${n + after.length} are the lines that follow, for context only: do not translate them.\n\n`
  const lines = [...items.map((it) => it.zh), ...after].map((zh, i) => `${i + 1}|${zh.replace(/\n/g, ' ')}`)
  // Nhắc lại ngôn ngữ đích ở cuối: hướng dẫn văn phong viết bằng ngôn ngữ khác dễ kéo model dịch sang ngôn ngữ đó.
  user += `Translate lines 1–${n} into ${targetLangInfo(s.targetLang).prompt}:\n${lines.join('\n')}`

  return {
    model,
    stream: true,
    temperature: 0.3,
    ...reasoning,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  }
}

const LINE_RE = /^\s*(\d+)\s*[|｜]\s*(.+)$/

export class NumberedLineParser {
  private buf = ''
  private seen = new Set<number>()

  constructor(private count: number) {}

  private parseLine(line: string): { n: number; text: string } | null {
    const m = line.match(LINE_RE)
    if (!m) return null
    const n = Number(m[1])
    const text = m[2].trim()
    if (n < 1 || n > this.count || this.seen.has(n) || !text) return null
    this.seen.add(n)
    return { n, text }
  }

  push(delta: string): { n: number; text: string }[] {
    this.buf += delta
    const out: { n: number; text: string }[] = []
    let i: number
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i)
      this.buf = this.buf.slice(i + 1)
      const r = this.parseLine(line)
      if (r) out.push(r)
    }
    return out
  }

  end(): { n: number; text: string }[] {
    const line = this.buf
    this.buf = ''
    const r = this.parseLine(line)
    return r ? [r] : []
  }
}

export function parseSse(chunk: string, carry: { buf: string }): string[] {
  carry.buf += chunk
  const out: string[] = []
  let i: number
  while ((i = carry.buf.indexOf('\n')) >= 0) {
    const line = carry.buf.slice(0, i).trim()
    carry.buf = carry.buf.slice(i + 1)
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') continue
    try {
      const c = JSON.parse(data)?.choices?.[0]?.delta?.content
      if (c) out.push(c)
    } catch {
      // dòng hỏng: bỏ qua
    }
  }
  return out
}
