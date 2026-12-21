import { t } from '../shared/i18n'
import { DEFAULT_SETTINGS, TARGET_LANGUAGES } from '../shared/settings'
import type { Cue, DisplayMode, SubLayout, SubSource } from '../shared/types'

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
.wrap { position: absolute; left: 50%; bottom: 14%; transform: translateX(-50%); width: max-content; max-width: 86%;
  box-sizing: border-box; padding: 2px 8px; border-radius: 8px; text-align: center; pointer-events: none; z-index: 30;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif; touch-action: none; user-select: none; }
.wrap.empty { display: none; }
.wrap.backdrop { padding: 6px 16px; background: rgba(0,0,0,.5); backdrop-filter: blur(var(--blur)); -webkit-backdrop-filter: blur(var(--blur)); }
.wrap.movable { pointer-events: auto; cursor: move; }
.wrap.movable:hover { outline: 1px dashed rgba(255,255,255,.7); outline-offset: 2px; }
.line { display: block; color: #fff; line-height: 1.3;
  text-shadow: -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 0 4px rgba(0,0,0,.8); }
.vi { font-weight: 600; }
.zh { opacity: .9; margin-top: 2px; }
.bar { position: absolute; top: 8px; right: 10px; display: flex; gap: 6px; align-items: center; z-index: 31; }
.status, .redo, .lang, .src, .lock { font: 12px system-ui, sans-serif; color: #fff; background: rgba(0,0,0,.45); padding: 2px 8px; border-radius: 10px; }
.status { pointer-events: none; }
.redo, .lang, .src, .lock { pointer-events: auto; border: 0; cursor: pointer; opacity: .45; transition: opacity .15s; }
.redo:hover, .redo:focus-visible, .lang:hover, .lang:focus-visible, .src:hover, .src:focus-visible, .lock:hover, .lock:focus-visible { opacity: 1; }
.lock { display: flex; align-items: center; padding: 3px 7px; }
.lang option, .src option { color: #111; background: #fff; }
`

/** Không để thao tác trên nút/ô chọn lọt xuống player: Bilibili bấm vào player là dừng/phát, phím mũi tên là tua. */
function shield(el: HTMLElement): void {
  for (const ev of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'keydown', 'keyup', 'wheel']) el.addEventListener(ev, (e) => e.stopPropagation())
}

const LOCKED = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M6 10V8a6 6 0 1 1 12 0v2h1a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1h1zm2 0h8V8a4 4 0 1 0-8 0v2z"/></svg>'
const UNLOCKED = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M8 10V8a4 4 0 0 1 7.75-1.4l1.87-.7A6 6 0 0 0 6 8v2H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V11a1 1 0 0 0-1-1H8z"/></svg>'
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

const option = (name: string) => Object.assign(document.createElement('option'), { value: name, textContent: name })

export class Overlay {
  private root: HTMLDivElement
  private vi: HTMLDivElement
  private zh: HTMLDivElement
  private status: HTMLDivElement
  private lang: HTMLSelectElement | null = null
  private redo: HTMLButtonElement | null = null
  private src: HTMLSelectElement | null = null
  private wrap: HTMLDivElement
  private lock: HTMLButtonElement | null = null
  private layout: SubLayout = { subX: DEFAULT_SETTINGS.subX, subY: DEFAULT_SETTINGS.subY, subLocked: DEFAULT_SETTINGS.subLocked, subBackdrop: DEFAULT_SETTINGS.subBackdrop, subBlur: DEFAULT_SETTINGS.subBlur }
  private last = ''

  /**
   * onRetranslate: nút "Dịch lại". onLanguage: chọn ngôn ngữ đích. onSource: chọn nguồn phụ đề (nghe / OCR).
   * onLayout: kéo phụ đề hoặc bấm khóa; thiếu thì phụ đề nằm yên, không có nút khóa.
   */
  constructor(
    private host: HTMLElement,
    onRetranslate?: () => void,
    onLanguage?: (name: string) => void,
    onSource?: (source: SubSource) => void,
    private onLayout?: (patch: Partial<SubLayout>) => void,
  ) {
    this.root = document.createElement('div')
    this.root.className = 'blt-root'
    // Trên thanh điều khiển của Bilibili (z-index 75, luôn bắt chuột ở dải dưới cùng) để kéo được phụ đề nằm ở đó.
    // Lớp này không bắt chuột, chỉ khung phụ đề (khi chưa khóa) và các nút.
    Object.assign(this.root.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '80' })
    const shadow = this.root.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = CSS
    const wrap = document.createElement('div')
    wrap.className = 'wrap empty'
    this.wrap = wrap
    this.vi = document.createElement('div')
    this.vi.className = 'line vi'
    this.zh = document.createElement('div')
    this.zh.className = 'line zh'
    this.zh.style.display = 'none'
    wrap.append(this.vi, this.zh)
    if (onLayout) this.enableDrag(wrap)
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
      sel.append(option('bilibili'), option('stt'), option('ocr'))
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
    if (onLayout) {
      const lock = document.createElement('button')
      lock.className = 'lock'
      shield(lock)
      lock.addEventListener('click', () => this.save({ subLocked: !this.layout.subLocked }))
      this.lock = lock
      bar.append(lock)
    }
    this.setLayout(this.layout)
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
    this.wrap.classList.toggle('empty', !main)
  }

  /** Áp vị trí và kiểu khung phụ đề (từ cài đặt, hoặc ngay khi kéo/bấm khóa). */
  setLayout(l: SubLayout): void {
    this.layout = { subX: l.subX, subY: l.subY, subLocked: l.subLocked, subBackdrop: l.subBackdrop, subBlur: l.subBlur }
    this.wrap.style.left = `${l.subX * 100}%`
    this.wrap.style.bottom = `${l.subY * 100}%`
    this.wrap.classList.toggle('backdrop', l.subBackdrop)
    this.wrap.style.setProperty('--blur', `${l.subBlur}px`)
    this.wrap.classList.toggle('movable', !!this.onLayout && !l.subLocked)
    this.relabel()
  }

  private save(patch: Partial<SubLayout>): void {
    this.setLayout({ ...this.layout, ...patch })
    this.onLayout?.(patch)
  }

  /** Kéo để đổi chỗ (lưu khi thả), double-click để về chỗ mặc định. Không lọt sự kiện xuống player. */
  private enableDrag(wrap: HTMLDivElement): void {
    shield(wrap)
    wrap.addEventListener('pointerdown', (e) => {
      if (this.layout.subLocked || e.button !== 0) return
      e.preventDefault()
      const r = this.root.getBoundingClientRect()
      const { subX: x0, subY: y0 } = this.layout
      const at = (ev: PointerEvent) => ({
        subX: clamp(x0 + (ev.clientX - e.clientX) / (r.width || 1), 0.05, 0.95),
        subY: clamp(y0 - (ev.clientY - e.clientY) / (r.height || 1), 0, 0.92),
      })
      const move = (ev: PointerEvent) => this.setLayout({ ...this.layout, ...at(ev) })
      const up = (ev: PointerEvent) => {
        wrap.removeEventListener('pointermove', move)
        wrap.removeEventListener('pointerup', up)
        wrap.removeEventListener('pointercancel', up)
        this.save(at(ev))
      }
      wrap.setPointerCapture?.(e.pointerId)
      wrap.addEventListener('pointermove', move)
      wrap.addEventListener('pointerup', up)
      wrap.addEventListener('pointercancel', up)
    })
    wrap.addEventListener('dblclick', () => {
      if (!this.layout.subLocked) this.save({ subX: DEFAULT_SETTINGS.subX, subY: DEFAULT_SETTINGS.subY })
    })
  }

  /** Ngôn ngữ đang dùng; tên tự gõ trong Cài đặt (không có trong danh sách) được thêm vào để vẫn hiện đúng. */
  /** Chữ của nút và tooltip theo ngôn ngữ giao diện hiện tại. */
  relabel(): void {
    if (this.redo) {
      this.redo.textContent = t('redo')
      this.redo.title = t('redoTitle')
    }
    if (this.lang) this.lang.title = t('subLang')
    if (this.lock) {
      this.lock.innerHTML = this.layout.subLocked ? LOCKED : UNLOCKED
      this.lock.title = t(this.layout.subLocked ? 'subLocked' : 'subUnlocked')
      this.lock.setAttribute('aria-pressed', String(this.layout.subLocked))
    }
    if (this.src) {
      this.src.title = t('source')
      this.src.options[0].textContent = 'Bilibili'
      this.src.options[1].textContent = t('sourceSpeechShort')
      this.src.options[2].textContent = t('sourceOcrShort')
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
