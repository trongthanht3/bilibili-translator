// Dev server cho trang thử văn phong (npm run lab). Không thuộc bản build extension.
import { defineConfig, type Plugin } from 'vite'

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
/** Chỉ cho request tới domain của Bilibili đi qua, để dev server không thành proxy mở. */
const ALLOWED = /(^|\.)(bilibili\.com|bilivideo\.com|bilivideo\.cn|hdslb\.com|akamaized\.net)$/

let buvid = ''
/** API Bilibili trả 412 nếu thiếu cookie buvid3, lấy một lần từ trang chủ. */
async function cookie(sessdata: string): Promise<string> {
  if (!buvid) {
    const r = await fetch('https://www.bilibili.com/', { headers: { 'User-Agent': UA }, redirect: 'manual' })
    buvid = r.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .filter((c) => c.startsWith('buvid'))
      .join('; ')
  }
  return [buvid, sessdata && `SESSDATA=${sessdata}`].filter(Boolean).join('; ')
}

function biliProxy(): Plugin {
  return {
    name: 'bili-proxy',
    configureServer(server) {
      server.middlewares.use('/proxy', async (req, res) => {
        try {
          const target = new URL(new URL(req.url ?? '', 'http://lab').searchParams.get('url') ?? '')
          if (!ALLOWED.test(target.hostname)) {
            res.statusCode = 403
            return res.end(`host not allowed: ${target.hostname}`)
          }
          const headers: Record<string, string> = {
            'User-Agent': UA,
            Referer: 'https://www.bilibili.com/',
            Cookie: await cookie(String(req.headers['x-sessdata'] ?? '')),
          }
          if (req.headers.range) headers.Range = req.headers.range
          const r = await fetch(target, { headers })
          res.statusCode = r.status
          for (const h of ['content-type', 'content-range']) {
            const v = r.headers.get(h)
            if (v) res.setHeader(h, v)
          }
          res.end(new Uint8Array(await r.arrayBuffer()))
        } catch (e) {
          res.statusCode = 502
          res.end(String((e as Error)?.message ?? e))
        }
      })
    },
  }
}

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [biliProxy()],
  server: { port: 5174, host: '127.0.0.1' },
})
