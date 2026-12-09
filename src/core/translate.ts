import { reasoningParams, type StyleInput } from '../shared/settings'

export const SYSTEM_PROMPT =
  'Bạn dịch phụ đề video Bilibili sang tiếng Việt. Mỗi dòng đầu vào có dạng `số|câu gốc`. Trả về mỗi dòng một bản dịch dạng `số|bản dịch`, giữ nguyên số và thứ tự, không thêm giải thích hay dòng nào khác. Câu gốc là kết quả nhận dạng giọng nói tự động nên có thể sai chữ đồng âm và thiếu dấu câu: dịch theo nghĩa hợp ngữ cảnh. Bản dịch ngắn gọn, dễ đọc trên phụ đề.'

export function buildTranslateBody(
  model: string,
  items: { zh: string }[],
  context: { zh: string; vi: string }[],
  s: StyleInput,
): object {
  let system = SYSTEM_PROMPT
  if (s.styleText.trim()) system += `\n\nVăn phong: ${s.styleText.trim()}`
  if (s.glossary.trim()) system += `\n\nThuật ngữ bắt buộc (gốc = dịch):\n${s.glossary.trim()}`

  let user = ''
  if (context.length) user += `Ngữ cảnh trước đó, không dịch lại:\n${context.map((c) => `${c.zh} → ${c.vi}`).join('\n')}\n\n`
  user += `Dịch:\n${items.map((it, i) => `${i + 1}|${it.zh.replace(/\n/g, ' ')}`).join('\n')}`

  return {
    model,
    stream: true,
    temperature: 0.3,
    ...reasoningParams(model),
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
