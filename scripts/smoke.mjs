// Smoke test: nạp dist/ vào Chromium, đặt API key, mở video Bilibili và đo thời gian ra câu dịch.
// Chạy: npm run build && GROQ_API_KEY=... node scripts/smoke.mjs [--options-only] [--headed] [--video BV...]
// Mặc định dùng Microsoft Edge đã cài; đổi bằng BLT_CHANNEL=chromium|chrome|msedge.
import { chromium } from 'playwright'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const key = process.env.GROQ_API_KEY
if (!key) {
  console.error('Thiếu biến môi trường GROQ_API_KEY')
  process.exit(2)
}
const args = process.argv.slice(2)
const optionsOnly = args.includes('--options-only')
const video = args.includes('--video') ? args[args.indexOf('--video') + 1] : 'BV1BUCiztE9z'
const dist = resolve('dist')
const VI = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'blt-')), {
  channel: process.env.BLT_CHANNEL || 'msedge', // Chromium của Playwright thiếu codec H.264/AAC; Chrome bản thường chặn --load-extension
  headless: !args.includes('--headed'),
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--autoplay-policy=no-user-gesture-required'],
  viewport: { width: 1280, height: 800 },
})
let fail = false
try {
  let [sw] = ctx.serviceWorkers()
  sw ??= await ctx.waitForEvent('serviceworker')
  const extId = new URL(sw.url()).host
  await sw.evaluate(async (k) => {
    const cur = (await chrome.storage.local.get('settings')).settings ?? {}
    await chrome.storage.local.set({ settings: { ...cur, apiKey: k } })
  }, key)

  // Options: chọn "Trẻ trung" rồi thử văn phong.
  if (!process.env.BLT_SKIP_OPTIONS) {
  const opt = await ctx.newPage()
  await opt.goto(`chrome-extension://${extId}/src/options/options.html`)
  await opt.selectOption('#profileSelect', 'young')
  let out = ''
  for (let i = 0; i < 2; i++) {
    await opt.click('#testStyle')
    await opt.waitForFunction(() => !/Đang dịch/.test(document.getElementById('testOut').textContent), null, { timeout: 30000 })
    out = await opt.textContent('#testOut')
    console.log(`Options test style #${i + 1} →`, JSON.stringify(out))
  }
  if (!VI.test(out) || /Lỗi/.test(out)) throw new Error('Thử văn phong thất bại')
  console.log('PASS options')
  if (process.env.BLT_SHOT) await opt.screenshot({ path: process.env.BLT_SHOT, fullPage: true })
  await opt.close()
  }
  if (optionsOnly) process.exit(0)

  const page = await ctx.newPage()
  page.on('console', (m) => m.text().startsWith('[BLT]') && console.log('  page:', m.text()))
  await page.goto(`https://www.bilibili.com/video/${video}`)
  // Bilibili có thể chuyển hướng sang /en/video/…: đợi trang ổn định.
  await page.waitForLoadState('load')
  await page.waitForTimeout(3000)
  await page.waitForSelector('video', { timeout: 30000 })
  // Player có thể bị dựng lại sau chuyển hướng: gọi play() đến khi video thật sự chạy.
  for (let i = 0; i < 30; i++) {
    const playing = await page.evaluate(() => {
      const v = document.querySelector('video')
      if (!v) return false
      v.muted = true
      if (v.paused) void v.play().catch(() => {})
      return !v.paused && v.currentTime > 0
    })
    if (playing) break
    await page.waitForTimeout(500)
  }
  const t0 = Date.now()
  const readSub = () =>
    page.evaluate(() => document.querySelector('.blt-root')?.shadowRoot?.querySelector('.vi')?.textContent ?? '')
  const state = () =>
    page.evaluate(() => {
      const v = document.querySelector('video')
      const sr = document.querySelector('.blt-root')?.shadowRoot
      return {
        status: sr?.querySelector('.status')?.textContent ?? '(no overlay)',
        sub: sr?.querySelector('.vi')?.textContent ?? '',
        t: v?.currentTime?.toFixed(1),
        paused: v?.paused,
        vis: document.visibilityState,
      }
    })
  const waitVi = async (since, timeoutMs, prev = '') => {
    let lastLog = 0
    while (Date.now() - since < timeoutMs) {
      const t = await readSub()
      if (VI.test(t) && t !== prev) return t
      if (Date.now() - lastLog > 3000) {
        lastLog = Date.now()
        console.log('  state', JSON.stringify(await state()))
      }
      await page.waitForTimeout(200)
    }
    return null
  }
  const first = await waitVi(t0, Number(process.env.BLT_WAIT ?? 25000))
  if (!first) throw new Error(`Không thấy câu dịch trong ${Number(process.env.BLT_WAIT ?? 25000) / 1000} s`)
  console.log(`PASS first line after ${((Date.now() - t0) / 1000).toFixed(1)}s →`, first)

  const t1 = Date.now()
  await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = Math.min(600, Math.floor(v.duration * 0.6)) })
  const afterSeek = await waitVi(t1, 20000, first)
  if (!afterSeek) throw new Error('Không thấy câu dịch sau khi tua')
  console.log(`PASS seek after ${((Date.now() - t1) / 1000).toFixed(1)}s →`, afterSeek)

  const status = await page.evaluate(() => document.querySelector('.blt-root')?.shadowRoot?.querySelector('.status')?.textContent)
  console.log('status:', status)
} catch (e) {
  fail = true
  console.error('FAIL', e.message)
} finally {
  await ctx.close()
  process.exit(fail ? 1 : 0)
}
