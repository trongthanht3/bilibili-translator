import type { TranslateReq } from '../shared/messages'
import type { StyleInput } from '../shared/settings'

export const SYSTEM_PROMPT =
  'Bạn dịch phụ đề video Bilibili sang tiếng Việt. Mỗi dòng đầu vào có dạng `số|câu gốc`. Trả về mỗi dòng một bản dịch dạng `số|bản dịch`, giữ nguyên số và thứ tự, không thêm giải thích hay dòng nào khác. Câu gốc là kết quả nhận dạng giọng nói tự động nên có thể sai chữ đồng âm và thiếu dấu câu: dịch theo nghĩa hợp ngữ cảnh. Bản dịch ngắn gọn, dễ đọc trên phụ đề.'

export function buildTranslateBody(
  model: string,
  items: { zh: string }[],
  ctx: Pick<TranslateReq, 'context' | 'after' | 'title'>,
  s: StyleInput,
  /** Tham số reasoning (xem reasoningLadder). */
  reasoning: Record<string, unknown> = {},
): object {
  let system = SYSTEM_PROMPT
  if (s.styleText.trim()) system += `\n\nVăn phong: ${s.styleText.trim()}`
  if (s.glossary.trim()) system += `\n\nThuật ngữ bắt buộc (gốc = dịch):\n${s.glossary.trim()}`

  let user = ''
  if (ctx.title?.trim()) user += `Video: ${ctx.title.trim()}\n\n`
  if (ctx.context.length) user += `Ngữ cảnh trước đó, không dịch lại:\n${ctx.context.map((c) => `${c.zh} → ${c.vi}`).join('\n')}\n\n`
  // Câu phía sau được đánh số tiếp theo trong cùng danh sách: bản dịch luôn gắn với số của câu gốc nên không
  // thể lệch dòng (để riêng một khối không đánh số thì model nhỏ hay dịch nhầm chúng vào các dòng cần dịch).
  // Model có lỡ dịch cả chúng thì NumberedLineParser cũng bỏ qua số > items.length.
  const n = items.length
  const after = ctx.after ?? []
  if (after.length) user += `Chỉ dịch dòng 1–${n}. Dòng ${n + 1}–${n + after.length} là câu ngay sau, chỉ để hiểu ngữ cảnh, không dịch.\n\n`
  const lines = [...items.map((it) => it.zh), ...after].map((zh, i) => `${i + 1}|${zh.replace(/\n/g, ' ')}`)
  user += `Dịch:\n${lines.join('\n')}`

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
