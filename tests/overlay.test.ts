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
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Speech', 'OCR'])
    ov.setSource('ocr')
    expect(sel.value).toBe('ocr')
    sel.value = 'speech'
    sel.dispatchEvent(new Event('change'))
    expect(picked).toEqual(['speech'])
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
