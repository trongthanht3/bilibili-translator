// Isolated world: gọi sang MAIN world qua window.postMessage.
import type { MainEvent, MainRequest, MainResponse } from '../shared/messages'
import type { VideoInfo } from '../shared/types'

let seq = 0
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>()
const listeners = new Set<(v: VideoInfo | null) => void>()
let installed = false

function install() {
  if (installed) return
  installed = true
  window.addEventListener('message', (ev) => {
    if (ev.source !== window) return
    const m = ev.data as MainResponse | MainEvent
    if (!m || m.source !== 'blt-main') return
    if ('event' in m) {
      if (m.event === 'navigate') listeners.forEach((cb) => cb(m.video))
      return
    }
    const p = pending.get(m.id)
    if (!p) return
    pending.delete(m.id)
    clearTimeout(p.timer)
    if (m.error) p.reject(new Error(m.error))
    else p.resolve(m.result)
  })
}

export function callMain<T>(method: string, ...args: unknown[]): Promise<T> {
  install()
  const id = ++seq
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`main-world ${method} timeout`))
    }, 30_000)
    pending.set(id, { resolve, reject, timer })
    const msg: MainRequest = { source: 'blt-iso', id, method, args }
    window.postMessage(msg, location.origin)
  })
}

export function onMainEvent(cb: (video: VideoInfo | null) => void): () => void {
  install()
  listeners.add(cb)
  return () => listeners.delete(cb)
}
