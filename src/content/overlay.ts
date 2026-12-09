import type { Cue, DisplayMode } from '../shared/types'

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
.status { position: absolute; top: 8px; right: 10px; font: 12px system-ui, sans-serif; color: #fff;
  background: rgba(0,0,0,.45); padding: 2px 8px; border-radius: 10px; pointer-events: none; z-index: 31; }
`

export class Overlay {
  private root: HTMLDivElement
  private vi: HTMLDivElement
  private zh: HTMLDivElement
  private status: HTMLDivElement
  private last = ''

  constructor(private host: HTMLElement) {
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
    shadow.append(style, wrap, this.status)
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
