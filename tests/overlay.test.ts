// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { Overlay, findPlayerHost } from '../src/content/overlay'

function setup() {
  document.body.innerHTML = '<div class="bpx-player-container"><video></video></div>'
  const host = findPlayerHost(document)!
  return { host, ov: new Overlay(host) }
}
const text = (host: HTMLElement, sel: string) => host.querySelector('.blt-root')!.shadowRoot!.querySelector(sel) as HTMLElement

describe('Overlay', () => {
  it('finds the bilibili player container', () => {
    const { host } = setup()
    expect(host.className).toBe('bpx-player-container')
  })

  it('renders bilingual and vi-only modes', () => {
    const { host, ov } = setup()
    ov.render({ id: '0', start: 0, end: 1, zh: '你好', vi: 'Xin chào' }, 'bilingual', 22)
    expect(text(host, '.vi').textContent).toBe('Xin chào')
    expect(text(host, '.zh').textContent).toBe('你好')
    expect(text(host, '.zh').style.display).not.toBe('none')
    expect(text(host, '.vi').style.fontSize).toBe('22px')
    ov.render({ id: '0', start: 0, end: 1, zh: '你好', vi: 'Xin chào' }, 'vi', 22)
    expect(text(host, '.zh').style.display).toBe('none')
  })

  it('shows zh in the main line until a translation arrives', () => {
    const { host, ov } = setup()
    ov.render({ id: '0', start: 0, end: 1, zh: '你好' }, 'bilingual', 22)
    expect(text(host, '.vi').textContent).toBe('你好')
    expect(text(host, '.zh').style.display).toBe('none')
  })

  it('clears on null and shows status', () => {
    const { host, ov } = setup()
    ov.render({ id: '0', start: 0, end: 1, zh: 'a', vi: 'A' }, 'bilingual', 22)
    ov.render(null, 'bilingual', 22)
    expect(text(host, '.vi').textContent).toBe('')
    ov.setStatus('Đang nghe…')
    expect(text(host, '.status').textContent).toBe('Đang nghe…')
    ov.setStatus(null)
    expect(text(host, '.status').style.display).toBe('none')
  })

  it('has a retranslate button that does not click through to the player', () => {
    document.body.innerHTML = '<div class="bpx-player-container"><video></video></div>'
    const host = findPlayerHost(document)!
    let redo = 0
    let playerClicks = 0
    host.addEventListener('click', () => playerClicks++)
    new Overlay(host, () => redo++)
    text(host, '.redo').click()
    expect(redo).toBe(1)
    expect(playerClicks).toBe(0)
  })

  it('has a language picker that reports the choice and keeps keys away from the player', () => {
    document.body.innerHTML = '<div class="bpx-player-container"><video></video></div>'
    const host = findPlayerHost(document)!
    const picked: string[] = []
    let playerKeys = 0
    host.addEventListener('keydown', () => playerKeys++)
    const ov = new Overlay(host, undefined, (l) => picked.push(l))
    const sel = host.querySelector('.blt-root')!.shadowRoot!.querySelector<HTMLSelectElement>('.lang')!
    ov.setLanguage('Tiếng Việt')
    expect(sel.value).toBe('Tiếng Việt')
    ov.setLanguage('Italiano') // tên tự gõ trong Cài đặt: thêm vào danh sách
    expect(sel.value).toBe('Italiano')
    sel.value = 'English'
    sel.dispatchEvent(new Event('change'))
    expect(picked).toEqual(['English'])
    sel.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    expect(playerKeys).toBe(0)
  })

  it('subtitle source picker', () => {
    document.body.innerHTML = '<div class="bpx-player-container"><video></video></div>'
    const host = findPlayerHost(document)!
    const picked: string[] = []
    const ov = new Overlay(host, undefined, undefined, (x) => picked.push(x))
    const sel = host.querySelector('.blt-root')!.shadowRoot!.querySelector<HTMLSelectElement>('.src')!
    expect([...sel.options].map((o) => [o.value, o.textContent])).toEqual([['bilibili', 'Bilibili'], ['stt', 'Speech'], ['ocr', 'OCR']])
    ov.setSource('ocr')
    expect(sel.value).toBe('ocr')
    sel.value = 'stt'
    sel.dispatchEvent(new Event('change'))
    expect(picked).toEqual(['stt'])
  })

  it('removes itself on destroy', () => {
    const { host, ov } = setup()
    ov.destroy()
    expect(host.querySelector('.blt-root')).toBeNull()
  })

  it('falls back to the video parent', () => {
    document.body.innerHTML = '<div id="wrap"><video></video></div>'
    expect(findPlayerHost(document)!.id).toBe('wrap')
  })
})

describe('subtitle layout', () => {
  function mk() {
    document.body.innerHTML = '<div class="bpx-player-container"><video></video></div>'
    const host = findPlayerHost(document)!
    let playerDowns = 0
    host.addEventListener('pointerdown', () => playerDowns++)
    const saved: object[] = []
    const ov = new Overlay(host, undefined, undefined, undefined, (p) => saved.push(p))
    const root = host.querySelector('.blt-root') as HTMLElement
    root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, x: 0, y: 0, toJSON: () => ({}) })
    ov.render({ id: '0', start: 0, end: 1, zh: '你好', vi: 'Xin chào' }, 'bilingual', 22)
    const wrap = text(host, '.wrap')
    const ptr = (type: string, x: number, y: number) => wrap.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 1, bubbles: true, composed: true }))
    return { host, ov, wrap, saved, ptr, downs: () => playerDowns }
  }

  it('drags the subtitles, saves the position on release and does not reach the player', () => {
    const { wrap, saved, ptr, downs } = mk()
    expect(wrap.classList.contains('movable')).toBe(true)
    ptr('pointerdown', 500, 400)
    ptr('pointermove', 600, 300)
    expect(wrap.style.left).toBe('60%')
    ptr('pointerup', 700, 150)
    expect(saved).toEqual([{ subX: 0.7, subY: 0.64 }])
    expect(wrap.style.bottom).toBe('64%')
    expect(downs()).toBe(0)
    wrap.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }))
    expect(saved.at(-1)).toEqual({ subX: 0.5, subY: 0.14 })
  })

  it('locks from the player button: no dragging, clicks pass through', () => {
    const { host, wrap, saved, ptr } = mk()
    const lock = text(host, '.lock') as HTMLButtonElement
    expect(lock.title).toContain('Click to lock')
    lock.click()
    expect(saved).toEqual([{ subLocked: true }])
    expect(wrap.classList.contains('movable')).toBe(false)
    expect(lock.title).toContain('locked')
    ptr('pointerdown', 500, 400)
    ptr('pointerup', 900, 100)
    expect(saved).toHaveLength(1)
  })

  it('applies settings: position, backdrop, and hides the empty box', () => {
    const { ov, wrap } = mk()
    ov.setLayout({ subX: 0.3, subY: 0.5, subLocked: true, subBackdrop: true, subBlur: 4 })
    expect(wrap.style.left).toBe('30%')
    expect(wrap.classList.contains('backdrop')).toBe(true)
    expect(wrap.style.getPropertyValue('--blur')).toBe('4px')
    ov.render(null, 'bilingual', 22)
    expect(wrap.classList.contains('empty')).toBe(true)
  })

  it('stays put without a layout callback', () => {
    const { host } = setup()
    expect(text(host, '.wrap').classList.contains('movable')).toBe(false)
    expect(host.querySelector('.blt-root')!.shadowRoot!.querySelector('.lock')).toBeNull()
  })
})
