import { t } from '../shared/i18n'
import { TARGET_LANGUAGES } from '../shared/settings'
import type { Cue, DisplayMode, SubSource } from '../shared/types'

export function findPlayerHost(doc: Document): HTMLElement | null {
  return (
    doc.querySelector<HTMLElement>('.bpx-player-container') ??
    doc.querySelector<HTMLElement>('#bilibili-player') ??
    (doc.querySelector('video')?.parentElement as HTMLElement | null) ??
    null
  )
}

const CSS = `
:host { all: initial; }
.wrap { position: absolute; left: 0; right: 0; bottom: 14%; text-align: center; pointer-events: none; z-index: 30;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif; }
.line { display: inline-block; max-width: 86%; color: #fff; line-height: 1.3; padding: 0 6px;
  text-shadow: -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 0 4px rgba(0,0,0,.8); }
.vi { font-weight: 600; }
.zh { opacity: .9; margin-top: 2px; }
.bar { position: absolute; top: 8px; right: 10px; display: flex; gap: 6px; align-items: center; z-index: 31; }
.status, .redo, .lang, .src { font: 12px system-ui, sans-serif; color: #fff; background: rgba(0,0,0,.45); padding: 2px 8px; border-radius: 10px; }
.status { pointer-events: none; }
.redo, .lang, .src { pointer-events: auto; border: 0; cursor: pointer; opacity: .45; transition: opacity .15s; }
.redo:hover, .redo:focus-visible, .lang:hover, .lang:focus-visible, .src:hover, .src:focus-visible { opacity: 1; }
.lang option, .src option { color: #111; background: #fff; }
`

/** Không để thao tác trên nút/ô chọn lọt xuống player: Bilibili bấm vào player là dừng/phát, phím mũi tên là tua. */
function shield(el: HTMLElement): void {
  for (const ev of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'keydown', 'keyup', 'wheel']) el.addEventListener(ev, (e) => e.stopPropagation())
}

const option = (name: string) => Object.assign(document.createElement('option'), { value: name, textContent: name })

export class Overlay {
  private root: HTMLDivElement
  private vi: HTMLDivElement
  private zh: HTMLDivElement
  private status: HTMLDivElement
  private lang: HTMLSelectElement | null = null
  private redo: HTMLButtonElement | null = null
  private src: HTMLSelectElement | null = null
  private last = ''

  /** onRetranslate: nút "Dịch lại". onLanguage: chọn ngôn ngữ đích. onSource: chọn nguồn phụ đề (nghe / OCR). */
  constructor(
    private host: HTMLElement,
    onRetranslate?: () => void,
    onLanguage?: (name: string) => void,
    onSource?: (source: SubSource) => void,
  ) {
    this.root = document.createElement('div')
    this.root.className = 'blt-root'
    Object.assign(this.root.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '30' })
    const shadow = this.root.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = CSS
    const wrap = document.createElement('div')
    wrap.className = 'wrap'
    this.vi = document.createElement('div')
    this.vi.className = 'line vi'
    this.zh = document.createElement('div')
    this.zh.className = 'line zh'
    this.zh.style.display = 'none'
    wrap.append(this.vi, document.createElement('br'), this.zh)
    this.status = document.createElement('div')
    this.status.className = 'status'
    this.status.style.display = 'none'
    const bar = document.createElement('div')
    bar.className = 'bar'
    bar.append(this.status)
    if (onRetranslate) {
      const redo = document.createElement('button')
      redo.className = 'redo'
      this.redo = redo
      shield(redo)
      redo.addEventListener('click', () => onRetranslate())
      bar.append(redo)
    }
    if (onSource) {
      const sel = document.createElement('select')
      sel.className = 'src'
      sel.append(option('speech'), option('ocr'))
      shield(sel)
      sel.addEventListener('change', () => onSource(sel.value as SubSource))
      this.src = sel
      bar.append(sel)
    }
    if (onLanguage) {
      const sel = document.createElement('select')
      sel.className = 'lang'
      sel.append(...TARGET_LANGUAGES.map((l) => option(l.name)))
      shield(sel)
      sel.addEventListener('change', () => onLanguage(sel.value))
      this.lang = sel
      bar.append(sel)
    }
    this.relabel()
    shadow.append(style, wrap, bar)
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative'
    host.appendChild(this.root)
  }

  render(cue: Cue | null, mode: DisplayMode, fontSize: number): void {
    const main = cue ? (cue.vi ?? cue.zh) : ''
    const sub = cue && mode === 'bilingual' && cue.vi !== undefined && cue.zh ? cue.zh : ''
    const key = `${main}\u0000${sub}\u0000${fontSize}`
    if (key === this.last) return
    this.last = key
    this.vi.textContent = main
    this.vi.style.fontSize = `${fontSize}px`
    this.vi.style.display = main ? '' : 'none'
    this.zh.textContent = sub
    this.zh.style.fontSize = `${Math.round(fontSize * 0.7)}px`
    this.zh.style.display = sub ? '' : 'none'
  }

  /** Ngôn ngữ đang dùng; tên tự gõ trong Cài đặt (không có trong danh sách) được thêm vào để vẫn hiện đúng. */
  /** Chữ của nút và tooltip theo ngôn ngữ giao diện hiện tại. */
  relabel(): void {
    if (this.redo) {
      this.redo.textContent = t('redo')
      this.redo.title = t('redoTitle')
    }
    if (this.lang) this.lang.title = t('subLang')
    if (this.src) {
      this.src.title = t('source')
      this.src.options[0].textContent = t('sourceSpeechShort')
      this.src.options[1].textContent = t('sourceOcrShort')
    }
  }

  setSource(source: SubSource): void {
    if (this.src) this.src.value = source
  }

  setLanguage(name: string): void {
    const sel = this.lang
    if (!sel) return
    if (![...sel.options].some((o) => o.value === name)) sel.append(option(name))
    sel.value = name
  }

  setStatus(text: string | null): void {
    this.status.textContent = text ?? ''
    this.status.style.display = text ? '' : 'none'
  }

  /** Gắn lại nếu Bilibili dựng lại player. */
  ensureAttached(host: HTMLElement): void {
    if (this.root.parentElement !== host) {
      this.host = host
      host.appendChild(this.root)
    }
  }

  destroy(): void {
    this.root.remove()
  }
}
