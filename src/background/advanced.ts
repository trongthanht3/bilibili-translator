// Tính năng nâng cao (mặc định tắt), gọi một model đa phương thức qua kết nối dịch:
// - Bối cảnh video: vài khung hình videoshot + tiêu đề → mô tả ngắn (bối cảnh, nhân vật, giới tính).
// - Nhận diện người nói: âm thanh WAV của một đoạn + các dòng đã nghe → "ai nói với ai" từng dòng,
//   để model dịch chọn đúng xưng hô (Whisper gộp lời nhiều người vào một đoạn, chữ thôi không đủ).
import type { Cue, OcrSheets, Videoshot } from '../shared/types'
import { streamChat } from './groq'

export interface Character {
  id: string
  name?: string | null
  gender: string
  voice?: string
}

export const CONTEXT_FRAMES = 6

/** Chỉ số khung hình rải đều, lấy ở giữa mỗi khoảng (tránh khung đầu/cuối thường là logo). */
export function pickFrames(count: number, n = CONTEXT_FRAMES): number[] {
  if (count <= 0) return []
  return [...new Set(Array.from({ length: Math.min(n, count) }, (_, k) => Math.floor(((k + 0.5) * count) / Math.min(n, count))))]
}

/** Vị trí khung hình i trong sprite: tấm thứ mấy, tọa độ góc trái trên. */
export function frameRect(shot: Videoshot, i: number): { sheet: number; x: number; y: number } {
  const per = shot.cols * shot.rows
  const k = i % per
  return { sheet: Math.floor(i / per), x: (k % shot.cols) * shot.w, y: Math.floor(k / shot.cols) * shot.h }
}

function b64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000)))
  return btoa(s)
}

/** Cắt khung hình từ sprite thành data URL JPEG (createImageBitmap + OffscreenCanvas có trong service worker). */
async function cutFrames(fetchImpl: typeof fetch, shot: Videoshot): Promise<string[]> {
  const sheets = new Map<number, Promise<Blob>>()
  const sheet = (n: number) => {
    if (!sheets.has(n)) {
      const url = shot.image[n].startsWith('//') ? `https:${shot.image[n]}` : shot.image[n]
      sheets.set(n, fetchImpl(url).then((r) => r.blob()))
    }
    return sheets.get(n)!
  }
  return Promise.all(
    pickFrames(shot.count).map(async (i) => {
      const { sheet: n, x, y } = frameRect(shot, i)
      const bmp = await createImageBitmap(await sheet(n), x, y, shot.w, shot.h)
      const c = new OffscreenCanvas(shot.w, shot.h)
      c.getContext('2d')!.drawImage(bmp, 0, 0)
      return `data:image/jpeg;base64,${b64(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 })).arrayBuffer())}`
    }),
  )
}

type Ep = { baseUrl: string; apiKey: string }

async function ask(fetchImpl: typeof fetch, ep: Ep, model: string, content: object[], reasoning: object, signal?: AbortSignal): Promise<string> {
  let out = ''
  const body = { model, stream: true, temperature: 0.2, ...reasoning, messages: [{ role: 'user', content }] }
  for await (const d of streamChat({ fetchImpl, ...ep, body, signal })) out += d
  return out.trim()
}

export const CONTEXT_PROMPT = `These are frames spread across a Bilibili video, with its title. A translator will translate the video's subtitles and needs to know the context. In at most 150 words, in English, describe:
- what the video is (genre, game or show if you recognize it);
- the people or characters who appear: gender, looks, and name if you recognize them (game characters, operators, well-known people);
- setting and tone.
Only state what the frames and title support. Plain text, no preamble.`

export async function describeVideo(fetchImpl: typeof fetch, ep: Ep, model: string, reasoning: object, shot: Videoshot, title: string): Promise<string> {
  const frames = await cutFrames(fetchImpl, shot)
  if (!frames.length) return ''
  const content = [{ type: 'text', text: `${CONTEXT_PROMPT}\n\nTitle: ${title}` }, ...frames.map((url) => ({ type: 'image_url', image_url: { url } }))]
  return ask(fetchImpl, ep, model, content, reasoning)
}

const fmt = (s: number) => Math.max(0, s).toFixed(1)

export function speakerPrompt(lines: { start: number; end: number; zh: string }[], known: Character[]): string {
  const list = lines.map((l, i) => `${i + 1}. [${fmt(l.start)}s–${fmt(l.end)}s] ${l.zh}`).join('\n')
  const prev = known.length
    ? `\nCharacters already identified earlier in the video (reuse their ids when you hear the same voice):\n${known.map((c) => `- ${c.id}: ${c.gender}${c.name ? `, ${c.name}` : ''}${c.voice ? `; voice: ${c.voice}` : ''}`).join('\n')}\n`
    : ''
  return `Attached is a short audio clip from a Bilibili video, and the speech-recognition lines heard in it, numbered, with times in seconds from the start of the clip. One line may hold words of several speakers; pick the main one.
Listen to the voices and decide, for every line, who speaks it and to whom, so a translator can choose the right pronouns.${prev}
Reply with JSON only:
{"characters": [{"id": "C1", "name": "name if you recognize the character, else null", "gender": "male|female", "voice": "short"}],
 "lines": [{"n": 1, "speaker": "C1", "to": "C2 | group | self | unknown"}]}

Lines:
${list}`
}

/** Đọc JSON trả về → nhãn "C2 (female) → C1 (male)" theo số dòng (1-based) và danh sách nhân vật đã gộp. */
export function parseSpeakers(text: string, known: Character[]): { labels: Map<number, string>; characters: Character[] } {
  const labels = new Map<number, string>()
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return { labels, characters: known }
  let j: { characters?: Character[]; lines?: { n: number; speaker?: string; to?: string }[] }
  try {
    j = JSON.parse(m[0])
  } catch {
    return { labels, characters: known }
  }
  const byId = new Map(known.map((c) => [c.id, c]))
  for (const c of j.characters ?? []) if (c?.id && c.gender) byId.set(c.id, { id: c.id, name: c.name || null, gender: c.gender, voice: c.voice })
  const who = (id?: string) => {
    const c = id ? byId.get(id) : undefined
    return c ? `${c.id} (${c.gender}${c.name ? `, ${c.name}` : ''})` : (id ?? 'unknown')
  }
  for (const l of j.lines ?? []) {
    if (!Number.isInteger(l?.n) || !l.speaker) continue
    labels.set(l.n, `${who(l.speaker)} → ${who(l.to)}`)
  }
  return { labels, characters: [...byId.values()] }
}

// ---------- Đọc phụ đề in cứng (OCR) ----------

export const ocrPrompt = (a: number, b: number) =>
  `Each numbered row (red number on the left, rows separated by red lines) is a strip cut from the bottom of a video frame, where a burned-in subtitle may appear. For every row from ${a} to ${b}, output one line \`number|subtitle text\` exactly as written (keep punctuation), or \`number|\` if the row has no subtitle. Ignore logos, watermarks and game UI. No other text.`

/** Đọc "số|chữ" theo dòng → chữ theo số dải (1-based). */
export function parseOcrRows(text: string, into = new Map<number, string>()): Map<number, string> {
  for (const l of text.split('\n')) {
    const m = l.match(/^\s*(\d+)\s*\|(.*)$/)
    if (m) into.set(Number(m[1]), m[2].trim())
  }
  return into
}

const norm = (s: string) => s.replace(/[\s，。,.!?！？…~、“”"'：:；;]/g, '')
/** Tỉ lệ chữ trùng (không theo thứ tự): chịu được model đọc sai một chữ giữa hai khung. */
const similar = (a: string, b: string) => {
  const B = new Set(b)
  return [...a].filter((c) => B.has(c)).length / Math.max(a.length, b.length) >= 0.7
}

/**
 * Các dải liên tiếp cùng một dòng phụ đề → một cue. Cho phép hụt 1 dải (model đọc sót, chữ mờ lúc chuyển).
 * ponytail: dòng vắt qua ranh giới hai đoạn thành 2 cue cùng chữ (hiện liền nhau, dịch 2 lần).
 */
export function rowsToCues(rows: Map<number, string>, o: Pick<OcrSheets, 'from' | 'step' | 'n'>): Cue[] {
  const out: (Cue & { last: number })[] = []
  for (let i = 1; i <= o.n; i++) {
    const zh = rows.get(i) ?? ''
    const k = norm(zh)
    if (!k) continue
    const prev = out[out.length - 1]
    if (prev && prev.last >= i - 2 && similar(norm(prev.zh), k)) {
      prev.last = i
      prev.end = o.from + i * o.step
      if (k.length > norm(prev.zh).length) prev.zh = zh
      continue
    }
    const start = o.from + (i - 1) * o.step
    out.push({ id: `o${Math.round(start * 100)}`, start, end: start + o.step, zh, last: i })
  }
  return out.map(({ last: _l, ...c }) => c)
}

/** Gửi từng ảnh (song song) cho model đọc chữ, ghép thành cue. */
export async function readSubtitles(fetchImpl: typeof fetch, ep: Ep, model: string, reasoning: object, o: OcrSheets): Promise<Cue[]> {
  const rows = new Map<number, string>()
  const texts = await Promise.all(
    o.sheets.map((jpeg, i) => {
      const a = i * o.per + 1
      const prompt = ocrPrompt(a, Math.min(o.n, a + o.per - 1))
      return ask(fetchImpl, ep, model, [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpeg}` } }], reasoning)
    }),
  )
  for (const t of texts) parseOcrRows(t, rows)
  return rowsToCues(rows, o)
}

/** Gắn nhãn người nói vào cue. Thời gian trong prompt tính từ đầu đoạn audio (offset). */
export async function labelSpeakers(
  fetchImpl: typeof fetch,
  ep: Ep,
  model: string,
  reasoning: object,
  wavB64: string,
  cues: Cue[],
  offset: number,
  known: Character[],
): Promise<{ cues: Cue[]; characters: Character[] }> {
  const prompt = speakerPrompt(
    cues.map((c) => ({ start: c.start - offset, end: c.end - offset, zh: c.zh })),
    known,
  )
  const text = await ask(fetchImpl, ep, model, [{ type: 'text', text: prompt }, { type: 'input_audio', input_audio: { data: wavB64, format: 'wav' } }], reasoning)
  const { labels, characters } = parseSpeakers(text, known)
  return { cues: cues.map((c, i) => (labels.has(i + 1) ? { ...c, spk: labels.get(i + 1) } : c)), characters }
}
