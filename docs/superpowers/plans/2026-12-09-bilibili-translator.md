# Bilibili Live Translator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extension Chrome MV3 hiện phụ đề tiếng Việt trên video bilibili.com. Nguồn ưu tiên là sub của Bilibili. Video không có sub thì tải trước luồng tiếng DASH, đưa qua Groq Whisper rồi LLM dịch, luôn chạy trước vị trí đang xem.

**Architecture:**
- **Script MAIN world** làm mọi việc cần ngữ cảnh trang: đọc `__playinfo__`, gọi API Bilibili kèm cookie, fetch byte range âm thanh. Nó trao đổi với script ISOLATED world qua `window.postMessage`.
- **Script ISOLATED world** giữ bộ lập lịch, kho cue và lớp phụ đề.
- **Service worker** giữ API key, gọi Groq, giữ cache IndexedDB (trong origin của extension, trang không đọc được).
- Logic thuần (sidx, lập lịch, lọc segment, parse dòng dịch, WBI, model pool) nằm ở module riêng và có unit test. Phần nối với API `chrome.*` thì mỏng, kiểm bằng smoke test và nghiệm thu thủ công.

**Tech Stack:** TypeScript 5, Vite 6 + `@crxjs/vite-plugin`, Vitest + `fake-indexeddb`, `idb`, `js-md5`, Playwright (chỉ để smoke test). Node 22.

**Spec:** `docs/superpowers/specs/2026-12-09-bilibili-translator-design.md`

## Global Constraints

- Chrome/Edge Manifest V3. Không có livestream, không có video DRM hoặc trả phí.
- API key chỉ nằm trong `chrome.storage.local` và service worker. Không bao giờ có key trong source, test, fixture, file commit, MAIN world hay isolated world. Smoke test đọc key từ biến môi trường `GROQ_API_KEY`.
- `.gitignore` phải có `node_modules/`, `dist/`, `.env*`, `.playwright-mcp/`.
- Mặc định: `baseUrl = "https://api.groq.com/openai/v1"`, `sttModels = ["whisper-large-v3", "whisper-large-v3-turbo"]`, `translateModels = ["qwen/qwen3.8-27b", "openai/gpt-oss-20b"]`.
- Tham số reasoning theo model: tên bắt đầu bằng `qwen/` thì gửi `reasoning_effort: "none"`. Bắt đầu bằng `openai/gpt-oss` thì gửi `reasoning_effort: "low"`. Model khác thì không gửi.
- Whisper: `language: "zh"` (bỏ tham số này khi `languageMode === "auto"`), `response_format: "verbose_json"`, **không gửi `prompt`**. File gửi lên có tên `chunk.m4a`, kiểu `audio/mp4`.
- Thông số lập lịch mặc định: `lookaheadSec = 90`, `firstChunkFrags = 1`, `chunkFrags = 6`, `overlapFrags = 1`, `maxInFlight = 2`, `urgentWindowSec = 2`, `autostartPlayedSec = 2`.
- Không lọc segment theo `no_speech_prob`.
- Phụ đề mặc định song ngữ (tiếng Việt trên, tiếng Trung nhỏ dưới). `fontSize` mặc định 22 px.
- Toàn bộ chữ hiển thị cho người dùng bằng tiếng Việt.

## Review Focus

1. **Đổi video kiểu SPA hoặc đổi P giữa chừng khi request vẫn đang chạy.** Kết quả về muộn của video cũ không được lọt vào video mới. Test ở Task 10 (session bị hủy bỏ qua kết quả về muộn).
2. **URL CDN âm thanh hết hạn** (mở tab lâu rồi mới xem tiếp, fetch trả 403). Phải thử `backup_url`, sau đó lấy lại track qua API. Test ở Task 4.
3. **Tua liên tục nhiều lần.** Không được dồn request vượt `maxInFlight`, và đoạn đang dang dở phải quay lại trạng thái chờ khi lỗi. Test ở Task 3.
4. **LLM trả thiếu dòng, thừa dòng hoặc sai số thứ tự.** Dòng không khớp số thì bỏ qua, cue thiếu bản dịch vẫn hiện tiếng Trung, không crash. Test ở Task 6.
5. **Video mà đoạn đầu chỉ có nhạc** (Whisper ra câu ảo giác hoặc chuỗi lặp). Bị lọc bỏ, không hiện ra. Test ở Task 5.

---

## File Structure

```
manifest.config.ts            # manifest MV3 (crxjs)
vite.config.ts  tsconfig.json  vitest.config.ts  package.json  .gitignore
src/shared/types.ts           # Cue, Fragment, AudioTrack, ChunkPlan, Settings, VideoInfo
src/shared/settings.ts        # DEFAULT_SETTINGS, STYLE_PRESETS, reasoningParams, promptHash, videoKey
src/shared/messages.ts        # kiểu message giữa isolated world và SW, giữa MAIN và isolated
src/core/sidx.ts              # parseSidx, buildChunkBytes
src/core/scheduler.ts         # Scheduler (thuần)
src/core/segments.ts          # segmentsToCues, isHallucination
src/core/translate.ts         # SYSTEM_PROMPT, buildTranslateBody, NumberedLineParser, parseSse
src/core/model-pool.ts        # ModelPool, HttpError, withModelPool
src/core/bili-subs.ts         # pickSubtitle, bodyToCues
src/core/wbi.ts               # getMixinKey, signWbi
src/core/cue-store.ts         # CueStore
src/background/groq.ts        # transcribe, streamChat
src/background/cache.ts       # openCache (IndexedDB)
src/background/service-worker.ts
src/content/main-world.ts     # cầu nối MAIN world: API Bilibili, fetch âm thanh, theo dõi điều hướng
src/content/bridge.ts         # client RPC trong isolated world gọi sang MAIN world
src/content/overlay.ts        # Overlay, findPlayerHost
src/content/session.ts        # Session: điều phối một video
src/content/index.ts          # điểm vào isolated world: vòng đời các Session
src/popup/popup.html  popup.ts
src/options/options.html  options.ts
tests/*.test.ts
scripts/smoke.mjs             # Playwright nạp dist/ và mở một video
```

---

### Task 1: Khung dự án và các type dùng chung

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `manifest.config.ts`, `.gitignore`, `src/shared/types.ts`, `src/shared/settings.ts`, `src/shared/messages.ts`, các file stub `src/background/service-worker.ts`, `src/content/main-world.ts`, `src/content/index.ts`, `src/popup/popup.html`, `src/options/options.html`
- Test: `tests/settings.test.ts`

**Interfaces:**
- Produces (`src/shared/types.ts`):
  ```ts
  export interface Cue { id: string; start: number; end: number; zh: string; vi?: string }
  export interface Fragment { index: number; start: number; dur: number; offset: number; size: number }
  export interface AudioTrack { url: string; backupUrls: string[]; initRange: [number, number]; indexRange: [number, number]; bandwidth: number }
  export interface ChunkPlan { ownFrom: number; ownTo: number; audioTo: number; ownStart: number; ownEnd: number } // chỉ số fragment, ownTo và audioTo không tính phần tử cuối; ownEnd = Infinity nếu ownTo === số fragment
  export interface VideoInfo { bvid: string; cid: number; p: number; duration: number; title: string }
  export type DisplayMode = 'bilingual' | 'vi'
  export interface Settings { enabled: boolean; apiKey: string; baseUrl: string; sttModels: string[]; translateModels: string[]; languageMode: 'zh' | 'auto'; displayMode: DisplayMode; fontSize: number; stylePreset: string; styleText: string; glossary: string; disabledVideos: string[] }
  export type PublicSettings = Omit<Settings, 'apiKey'>
  ```
- Produces (`src/shared/settings.ts`): `DEFAULT_SETTINGS: Settings`, `STYLE_PRESETS: Record<'natural'|'young'|'formal'|'game', { label: string; text: string }>`, `SCHED_DEFAULTS` (các hằng lập lịch trong Global Constraints), `HALLUCINATION_PATTERNS: string[]`, `reasoningParams(model: string): Record<string, string>`, `promptHash(s: Pick<Settings,'styleText'|'glossary'|'languageMode'>): string` (FNV-1a 32-bit dạng hex, tính trên `PROMPT_VERSION + '\n' + styleText + '\n' + glossary + '\n' + languageMode`, với `PROMPT_VERSION = 'v1'`), `videoKey(v: {bvid: string; cid: number}): string` trả `${bvid}:${cid}`, `loadSettings(): Promise<Settings>`, `saveSettings(p: Partial<Settings>): Promise<void>`.

- [ ] **Step 1: `git init`, tạo `.gitignore`, `package.json`** (scripts: `dev`, `build` = `vite build`, `test` = `vitest run`, `typecheck` = `tsc --noEmit`), rồi `npm i -D typescript vite @crxjs/vite-plugin vitest fake-indexeddb @types/chrome playwright` và `npm i idb js-md5`.
- [ ] **Step 2: Viết `manifest.config.ts`**:
  - `name: "Bilibili Dịch Phụ Đề"`, `permissions: ["storage"]`, `host_permissions: ["https://api.groq.com/*"]`.
  - Background là service worker `src/background/service-worker.ts` (type module).
  - Hai content script cho `https://www.bilibili.com/video/*`, cả hai `run_at: "document_start"`: `main-world.ts` với `world: "MAIN"`, và `index.ts` ở world mặc định.
  - Popup là `src/popup/popup.html`, trang options là `src/options/options.html`.
- [ ] **Step 3: Viết test thất bại** `tests/settings.test.ts`:
  ```ts
  expect(reasoningParams('qwen/qwen3.8-27b')).toEqual({ reasoning_effort: 'none' })
  expect(reasoningParams('openai/gpt-oss-20b')).toEqual({ reasoning_effort: 'low' })
  expect(reasoningParams('llama-x')).toEqual({})
  const a = promptHash({ styleText: 'A', glossary: '', languageMode: 'zh' })
  expect(a).toMatch(/^[0-9a-f]{8}$/)
  expect(promptHash({ styleText: 'A', glossary: '', languageMode: 'zh' })).toBe(a)
  expect(promptHash({ styleText: 'B', glossary: '', languageMode: 'zh' })).not.toBe(a)
  expect(videoKey({ bvid: 'BV1x', cid: 5 })).toBe('BV1x:5')
  expect(DEFAULT_SETTINGS.translateModels[0]).toBe('qwen/qwen3.8-27b')
  expect(DEFAULT_SETTINGS.styleText).toBe(STYLE_PRESETS.natural.text)
  ```
- [ ] **Step 4: Chạy `npx vitest run tests/settings.test.ts`.** Kỳ vọng: FAIL vì module chưa có.
- [ ] **Step 5: Viết `types.ts` và `settings.ts`.** Chữ chính xác của các preset như sau:
  - natural (“Tự nhiên”): `Tự nhiên, đời thường như người Việt nói chuyện. Xưng hô hợp ngữ cảnh.`
  - young (“Trẻ trung”): `Trẻ trung, dí dỏm kiểu giới trẻ Việt, được dùng tiếng lóng phổ biến khi hợp lý.`
  - formal (“Trang trọng”): `Trang trọng, chuẩn mực, xưng tôi/bạn, không dùng tiếng lóng.`
  - game (“Game”): `Giữ nguyên tên nhân vật, kỹ năng và thuật ngữ game theo cách cộng đồng game Việt hay gọi (boss, buff, skill…).`

  `HALLUCINATION_PATTERNS = ['请不吝点赞', '订阅转发', '打赏支持明镜', '明镜与点点', '字幕by', '字幕由', '中文字幕志愿者', 'Amara.org']`. Mẫu được so sau khi bỏ hết khoảng trắng.

  `loadSettings` và `saveSettings` gộp với `DEFAULT_SETTINGS` qua `chrome.storage.local` (key `settings`).
- [ ] **Step 6: Viết `messages.ts`** gồm các kiểu sau:
  - Request isolated world → SW: `{type:'getSettings'}`, `{type:'loadCache'; key: string}`, `{type:'stt'; key: string; plan: ChunkPlan; offset: number; audioB64: string}`, `{type:'testStyle'; styleText: string; glossary: string}`.
  - Tên port dịch là `'translate'`. Gửi lên `TranslateReq {key: string; cues: {id: string; zh: string}[]; context: {zh: string; vi: string}[]}`. Nhận về `{id: string; vi: string} | {done: true} | {error: string}`.
  - Kết quả STT: `SttResult = {cues: Cue[]} | {error: 'quota'; retryAt: number} | {error: 'http'; message: string}`.
  - Kết quả loadCache: `{cues: Cue[]; covered: [number, number][]}`.
  - Cầu nối MAIN ↔ isolated: `{source: 'blt-iso'; id: number; method: string; args: unknown[]}` / `{source: 'blt-main'; id: number; result?: unknown; error?: string}` / `{source: 'blt-main'; event: 'navigate'; video: VideoInfo | null}`.
- [ ] **Step 7: Chạy `npm test && npm run typecheck && npm run build`.** Kỳ vọng: test PASS, `dist/manifest.json` tồn tại.
- [ ] **Step 8: Commit** `chore: scaffold MV3 extension with shared types and settings`.

---

### Task 2: Đọc sidx và ghép đoạn âm thanh

**Files:** Create `src/core/sidx.ts`. Test `tests/sidx.test.ts`.

**Interfaces:**
- Produces:
  - `parseSidx(box: Uint8Array, boxFileOffset: number): Fragment[]`. Tham số `box` là toàn bộ box `sidx` (bắt đầu bằng 4 byte size và 4 byte `'sidx'`). `boxFileOffset` là vị trí box trong file. Offset fragment đầu tiên = `boxFileOffset + box.length + first_offset`.
  - `buildChunkBytes(init: Uint8Array, body: Uint8Array): Uint8Array` (nối hai mảng).

- [ ] **Step 1: Viết test thất bại.** Thêm helper `makeSidx(version: 0|1, timescale: number, ept: number, firstOffset: number, refs: [size: number, dur: number][]): Uint8Array` dựng box theo ISO/IEC 14496-12. Bố cục: size(4) 'sidx'(4) version(1) flags(3) reference_ID(4) timescale(4), sau đó ept và first_offset (mỗi trường 4 byte nếu v0, 8 byte nếu v1), reserved(2) reference_count(2), rồi mỗi ref gồm [type(1 bit) + size(31 bit)](4) duration(4) sap(4).
  ```ts
  const box = makeSidx(0, 48000, 0, 0, [[1000, 240640], [1200, 240640], [900, 120000]])
  const f = parseSidx(box, 837)
  expect(f.map(x => x.index)).toEqual([0, 1, 2])
  expect(f[0]).toEqual({ index: 0, start: 0, dur: 240640 / 48000, offset: 837 + box.length, size: 1000 })
  expect(f[1].offset).toBe(837 + box.length + 1000)
  expect(f[2].start).toBeCloseTo(481280 / 48000)
  expect(parseSidx(makeSidx(1, 1000, 500, 16, [[10, 1000]]), 0)[0]).toMatchObject({ start: 0.5, offset: expect.any(Number) })
  expect(buildChunkBytes(new Uint8Array([1, 2]), new Uint8Array([3]))).toEqual(new Uint8Array([1, 2, 3]))
  ```
  Thêm case v1 kiểm `offset === box.length + 16`.
- [ ] **Step 2: Chạy `npx vitest run tests/sidx.test.ts`.** Kỳ vọng: FAIL.
- [ ] **Step 3: Viết `parseSidx` và `buildChunkBytes`** bằng `DataView`. v1 đọc `getBigUint64` rồi chuyển sang `Number`. `size = u32 & 0x7fffffff`.
- [ ] **Step 4: Chạy test.** Kỳ vọng: PASS.
- [ ] **Step 5: Commit** `feat: parse DASH sidx into fragments`.

---

### Task 3: Bộ lập lịch

**Files:** Create `src/core/scheduler.ts`. Test `tests/scheduler.test.ts`.

**Interfaces:**
- Consumes: `Fragment`, `ChunkPlan`, `SCHED_DEFAULTS`.
- Produces:
  ```ts
  export interface SchedConfig { lookaheadSec: number; firstChunkFrags: number; chunkFrags: number; overlapFrags: number; maxInFlight: number; urgentWindowSec: number }
  export class Scheduler {
    constructor(frags: Fragment[], cfg: SchedConfig)
    markCovered(start: number, end: number): void  // fragment nằm trọn trong [start, end] (dung sai 0.05 s) → 'done'
    next(currentTime: number): ChunkPlan | null    // đánh dấu các fragment trong own range là 'inflight'
    complete(plan: ChunkPlan): void                // inflight → done
    fail(plan: ChunkPlan): void                    // inflight → pending
    inFlight(): number                             // số plan đang chạy
    aheadSeconds(currentTime: number): number      // độ dài đoạn 'done' liền mạch tính từ currentTime
  }
  ```
- Thuật toán `next(t)`:
  1. Nếu `inFlight() >= maxInFlight` thì trả `null`.
  2. `f` = chỉ số fragment chứa `t` (nếu `t` vượt cuối video thì lấy fragment cuối).
  3. Tìm `g` = fragment `pending` đầu tiên có chỉ số `≥ f` và `frags[g].start < t + lookaheadSec`. Không có thì trả `null`.
  4. `size = frags[g].start <= t + urgentWindowSec ? firstChunkFrags : chunkFrags`.
  5. `ownTo` = mở rộng từ `g` qua các fragment `pending` liên tiếp, tối đa `size` fragment.
  6. `audioTo = min(ownTo + overlapFrags, n)`, `ownStart = frags[g].start`, `ownEnd = ownTo === n ? Infinity : frags[ownTo].start`.

- [ ] **Step 1: Viết test thất bại.** Dùng 60 fragment, mỗi fragment 5 s (`start = 5i`), `cfg = SCHED_DEFAULTS`.
  ```ts
  const s = new Scheduler(frags, cfg)
  expect(s.next(0)).toEqual({ ownFrom: 0, ownTo: 1, audioTo: 2, ownStart: 0, ownEnd: 5 })
  expect(s.next(0)).toEqual({ ownFrom: 1, ownTo: 7, audioTo: 8, ownStart: 5, ownEnd: 35 })
  expect(s.next(0)).toBeNull()            // maxInFlight = 2
  // lookahead: mọi plan đều có ownStart < 90
  // seek: scheduler mới, next(100) → ownFrom 20, ownTo 21 (urgent)
  // markCovered(0, 30) rồi next(0) → ownFrom 6, ownTo 12 (start 30 > 0 + 2 nên không urgent)
  // fail(p) đưa own range về pending: next(0) lại trả cùng ownFrom
  // complete rồi aheadSeconds(0) === 5 sau khi plan đầu xong
  // fragment cuối: plan có ownTo === 60 thì ownEnd === Infinity và audioTo === 60
  // Review Focus #3: tua 10 lần liên tiếp (t = 0, 50, 100, …) không complete, inFlight() không bao giờ > 2
  ```
- [ ] **Step 2: Chạy test.** Kỳ vọng: FAIL.
- [ ] **Step 3: Viết `Scheduler`** theo thuật toán trên. Trạng thái mỗi fragment lưu trong `Array<'pending'|'inflight'|'done'>`. Đếm in-flight theo số plan, không theo số fragment.
- [ ] **Step 4: Chạy test.** Kỳ vọng: PASS.
- [ ] **Step 5: Commit** `feat: lookahead chunk scheduler`.

---

### Task 4: WBI, phụ đề Bilibili và cầu nối MAIN world

**Files:** Create `src/core/wbi.ts`, `src/core/bili-subs.ts`, `src/content/main-world.ts`, `src/content/bridge.ts`. Test `tests/wbi.test.ts`, `tests/bili-subs.test.ts`, `tests/main-world-audio.test.ts`.

**Interfaces:**
- Produces (`wbi.ts`):
  - `getMixinKey(imgKey: string, subKey: string): string`. Áp bảng `MIXIN = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52]` lên `imgKey + subKey`, rồi lấy 32 ký tự đầu.
  - `signWbi(params: Record<string, string | number>, imgKey: string, subKey: string, wts: number): string`. Thêm `wts`, sắp key theo thứ tự, bỏ các ký tự `!'()*` khỏi value, `encodeURIComponent`, nối bằng `&`, rồi `w_rid = md5(query + mixinKey)`. Trả về query đã có `&w_rid=…`.
- Produces (`bili-subs.ts`):
  - `pickSubtitle(list: {lan: string; subtitle_url: string}[]): {url: string; lan: string; translate: boolean} | null`. Ưu tiên `lan` bắt đầu bằng `vi` (`translate: false`), sau đó `zh*` không phải AI, sau đó `ai-zh`. URL bắt đầu bằng `//` thì thêm `https:`. Mục có `subtitle_url` rỗng thì bỏ qua.
  - `bodyToCues(body: {from: number; to: number; content: string}[], translate: boolean): Cue[]`. `id = String(Math.round(from * 100))`. Nếu `translate === false` thì `vi = content` và `zh = ''`.
- Produces (`main-world.ts`): RPC qua `window.postMessage` theo khung trong `messages.ts`. Các method:
  - `getVideo(): Promise<VideoInfo | null>`. `bvid` lấy từ URL `/video/(BV\w+)`, `p` từ `?p=` (mặc định 1). `cid`, `duration` và `title` lấy từ `https://api.bilibili.com/x/web-interface/view?bvid=` (chọn trong `pages[p-1]`).
  - `getAudioTrack(bvid: string, cid: number): Promise<AudioTrack>`. Nếu có `window.__playinfo__` và `base_url` của track chứa `/${cid}-` thì dùng nó. Nếu không, gọi `https://api.bilibili.com/x/player/wbi/playurl?` + `signWbi({bvid, cid, fnval: 16, fourk: 0}, …)`. Key WBI lấy từ `x/web-interface/nav` (`wbi_img.img_url`, `sub_url`: tên file bỏ đuôi) và lưu trong bộ nhớ. Chọn track `dash.audio` có `bandwidth` nhỏ nhất. Trường `segment_base` hoặc `SegmentBase` có thể được viết theo hai kiểu chữ.
  - `getFragments(track: AudioTrack): Promise<{frags: Fragment[]; init: ArrayBuffer}>`. Fetch `bytes=0-{indexRange[1]}`, rồi cắt ra init và box sidx.
  - `fetchChunk(track: AudioTrack, init: ArrayBuffer, frags: Fragment[], from: number, to: number): Promise<ArrayBuffer>`. Fetch một byte range liền mạch `[frags[from].offset, frags[to-1].offset + size - 1]`, rồi gọi `buildChunkBytes`. Trả về dạng transferable.
  - `getSubtitle(bvid: string, cid: number): Promise<Cue[] | null>`. Gọi `x/player/wbi/v2?bvid=&cid=` với `credentials: 'include'`, rồi `pickSubtitle`, fetch JSON và `bodyToCues`. Ghi `console.debug('[BLT] subtitle', lan | 'none', need_login_subtitle)`.
  - Theo dõi điều hướng: mỗi 500 ms kiểm `location.href`. Khi đổi thì phát sự kiện `navigate` kèm `await getVideo()`. Phát một lần khi trang đã load.
- Thử lại khi URL hết hạn: hàm `fetchRange(track, start, end)` thử lần lượt `url`, rồi từng `backupUrls`. Nếu tất cả trả 403/404 hoặc lỗi mạng thì ném `TrackExpiredError`. Khi gặp lỗi này, `fetchChunk` và `getFragments` gọi lại `getAudioTrack` một lần với cache playinfo đã xóa, rồi thử lại.
- Produces (`bridge.ts`): `callMain<T>(method: string, ...args: unknown[]): Promise<T>` (timeout 30 s) và `onMainEvent(cb: (video: VideoInfo | null) => void): () => void`. Chỉ nhận message có `source === 'blt-main'` và `id` khớp.

- [ ] **Step 1: Viết test thất bại** `tests/wbi.test.ts`:
  ```ts
  expect(signWbi({ foo: '114', bar: '514', zab: 1919810 }, '7cd084941338484aae1ad9425b84077c', '4932caff0ff746eab6f01bf08b70ac45', 1702204169))
    .toBe('bar=514&foo=114&wts=1702204169&zab=1919810&w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4')
  expect(signWbi({ a: "x!'()*y" }, 'k'.repeat(32), 'k'.repeat(32), 1)).toContain('a=xy&')
  ```
  Vector trên là ví dụ trong tài liệu bilibili-API-collect (`docs/misc/sign/wbi.md`). Nếu test không khớp, đối chiếu lại tài liệu đó trước khi sửa code.
- [ ] **Step 2: Viết test thất bại** `tests/bili-subs.test.ts`:
  ```ts
  const list = [{ lan: 'ai-zh', subtitle_url: '//aisubtitle.hdslb.com/a.json' }, { lan: 'zh-CN', subtitle_url: '//x/b.json' }]
  expect(pickSubtitle(list)).toEqual({ url: 'https://x/b.json', lan: 'zh-CN', translate: true })
  expect(pickSubtitle([list[0]])!.lan).toBe('ai-zh')
  expect(pickSubtitle([{ lan: 'vi', subtitle_url: '//v' }, ...list])).toMatchObject({ lan: 'vi', translate: false })
  expect(pickSubtitle([{ lan: 'ai-zh', subtitle_url: '' }])).toBeNull()
  expect(bodyToCues([{ from: 1.234, to: 2, content: '你好' }], true)).toEqual([{ id: '123', start: 1.234, end: 2, zh: '你好' }])
  expect(bodyToCues([{ from: 1, to: 2, content: 'Xin chào' }], false)[0]).toMatchObject({ zh: '', vi: 'Xin chào' })
  ```
- [ ] **Step 3: Viết test thất bại** `tests/main-world-audio.test.ts` cho `fetchRange`, với `fetch` giả. Từ `main-world.ts` export `fetchRange` và `TrackExpiredError` (Review Focus #2):
  ```ts
  // url chính trả 403, backup trả 206 → nhận byte của backup
  // tất cả url trả 403 → reject với TrackExpiredError
  // header Range đúng `bytes=${start}-${end}`
  ```
- [ ] **Step 4: Chạy `npx vitest run tests/wbi.test.ts tests/bili-subs.test.ts tests/main-world-audio.test.ts`.** Kỳ vọng: FAIL.
- [ ] **Step 5: Viết `wbi.ts`, `bili-subs.ts`, `main-world.ts`, `bridge.ts`** theo phần Interfaces ở trên. `main-world.ts` chỉ đăng ký listener khi chạy trong trình duyệt (`typeof window !== 'undefined' && location.host.endsWith('bilibili.com')`), để test import được.
- [ ] **Step 6: Chạy test.** Kỳ vọng: PASS. Sau đó chạy `npm run typecheck`.
- [ ] **Step 7: Commit** `feat: bilibili page bridge (WBI, subtitles, DASH audio ranges)`.

---

### Task 5: Groq Whisper, lọc segment và ModelPool

**Files:** Create `src/core/segments.ts`, `src/core/model-pool.ts`, `src/background/groq.ts` (phần `transcribe`). Test `tests/segments.test.ts`, `tests/model-pool.test.ts`, `tests/groq-stt.test.ts`.

**Interfaces:**
- Produces (`segments.ts`):
  - `interface WhisperSegment { start: number; end: number; text: string; avg_logprob: number }`
  - `isHallucination(text: string, patterns: string[]): boolean`. So khớp chuỗi con sau khi bỏ khoảng trắng.
  - `segmentsToCues(segs: WhisperSegment[], plan: ChunkPlan, offset: number, patterns: string[]): Cue[]`. Thời gian tuyệt đối = `offset + seg.start`. Chỉ giữ segment có `plan.ownStart - 0.05 <= abs < plan.ownEnd`. Bỏ segment có text rỗng sau trim, khớp mẫu ảo giác, hoặc có (`avg_logprob < -1.0` và độ dài ≤ 2 ký tự). Nếu cùng một text xuất hiện ≥ 3 lần liên tiếp thì chỉ giữ lần đầu. `id = String(Math.round(abs * 100))`.
- Produces (`model-pool.ts`):
  - `class HttpError extends Error { status: number; retryAfterSec: number | null }`
  - `class ModelPool { constructor(models: string[], now?: () => number); current(): string | null; report429(model: string, retryAfterSec: number): 'retry' | 'switched' | 'exhausted'; earliestRetry(): number }`. Quy tắc: `retryAfterSec <= 30` thì trả `'retry'`. Ngược lại chặn model đó đến `now + retryAfterSec*1000`, rồi trả `'switched'` nếu còn model khác, hoặc `'exhausted'` nếu không còn. Model hết hạn chặn thì được dùng lại.
  - `withModelPool<T>(pool: ModelPool, fn: (model: string) => Promise<T>, sleep?: (ms: number) => Promise<void>): Promise<T>`. Gặp `HttpError` 429 thì xử lý theo `report429`. `'exhausted'` thì ném `QuotaError { retryAt: number }`. Lỗi khác thì ném lại.
- Produces (`groq.ts`): `transcribe(opts: {fetchImpl: typeof fetch; baseUrl: string; apiKey: string; model: string; audio: Uint8Array; language: 'zh' | null}): Promise<WhisperSegment[]>`. POST multipart tới `${baseUrl}/audio/transcriptions` theo Global Constraints. Status khác 2xx thì ném `HttpError`, đọc header `retry-after`.

- [ ] **Step 1: Viết test thất bại** `tests/segments.test.ts`. Dữ liệu lấy từ spike thật:
  ```ts
  const plan = { ownFrom: 11, ownTo: 17, audioTo: 18, ownStart: 55.15, ownEnd: 85.2 }
  const segs = [
    { start: 0, end: 5.48, text: '那个', avg_logprob: -0.22 },
    { start: 29.84, end: 35.1, text: '我不知道', avg_logprob: -1.3 },   // abs 84.99 < 85.2 → giữ
    { start: 31, end: 35, text: '先生', avg_logprob: -0.2 },             // abs 86.15 ≥ ownEnd → bỏ
  ]
  expect(segmentsToCues(segs, plan, 55.15, HALLUCINATION_PATTERNS).map(c => c.zh)).toEqual(['那个', '我不知道'])
  expect(isHallucination('请不吝点赞 订阅 转发 打赏支持明镜与点点栏目', HALLUCINATION_PATTERNS)).toBe(true)
  expect(isHallucination('同学们早上好', HALLUCINATION_PATTERNS)).toBe(false)
  // Review Focus #5: 3 segment '啊啊啊' liên tiếp → còn 1. Segment 'a' với avg_logprob -1.5 → bị bỏ
  ```
- [ ] **Step 2: Viết test thất bại** `tests/model-pool.test.ts`:
  ```ts
  let t = 0; const p = new ModelPool(['a', 'b'], () => t)
  expect(p.report429('a', 10)).toBe('retry'); expect(p.current()).toBe('a')
  expect(p.report429('a', 3600)).toBe('switched'); expect(p.current()).toBe('b')
  expect(p.report429('b', 3600)).toBe('exhausted'); expect(p.current()).toBeNull()
  t = 3600_001; expect(p.current()).toBe('a')
  // withModelPool: fn ném HttpError(429, 3600) với 'a' rồi thành công với 'b' → trả kết quả của 'b'
  // withModelPool: mọi model đều 429 dài → reject với QuotaError
  ```
- [ ] **Step 3: Viết test thất bại** `tests/groq-stt.test.ts` với `fetchImpl` giả:
  - URL là `…/audio/transcriptions`, header `Authorization: Bearer k`.
  - FormData có `model`, `language=zh`, `response_format=verbose_json`, không có `prompt`.
  - `language: null` thì không gửi `language`.
  - Lỗi 429 kèm `retry-after: 120` thì ném `HttpError` có `status 429` và `retryAfterSec 120`.
- [ ] **Step 4: Chạy test.** Kỳ vọng: FAIL.
- [ ] **Step 5: Viết ba module trên.**
- [ ] **Step 6: Chạy test.** Kỳ vọng: PASS.
- [ ] **Step 7: Commit** `feat: whisper transcription with segment filtering and model fallback`.

---

### Task 6: Dịch theo luồng

**Files:** Create `src/core/translate.ts`, thêm `streamChat` vào `src/background/groq.ts`. Test `tests/translate.test.ts`.

**Interfaces:**
- Produces (`translate.ts`):
  - `SYSTEM_PROMPT: string`. Chữ chính xác:
    ```
    Bạn dịch phụ đề video Bilibili sang tiếng Việt. Mỗi dòng đầu vào có dạng `số|câu gốc`. Trả về mỗi dòng một bản dịch dạng `số|bản dịch`, giữ nguyên số và thứ tự, không thêm giải thích hay dòng nào khác. Câu gốc là kết quả nhận dạng giọng nói tự động nên có thể sai chữ đồng âm và thiếu dấu câu: dịch theo nghĩa hợp ngữ cảnh. Bản dịch ngắn gọn, dễ đọc trên phụ đề.
    ```
  - `buildTranslateBody(model: string, items: {zh: string}[], context: {zh: string; vi: string}[], s: Pick<Settings, 'styleText' | 'glossary'>): object`. Trả `{model, stream: true, temperature: 0.3, ...reasoningParams(model), messages}`.
    - System message = `SYSTEM_PROMPT`, cộng thêm `\n\nVăn phong: ${styleText}` nếu `styleText` khác rỗng, cộng thêm `\n\nThuật ngữ bắt buộc (gốc = dịch):\n${glossary}` nếu `glossary` khác rỗng.
    - User message = (nếu có context) `Ngữ cảnh trước đó, không dịch lại:\n` + các dòng `${zh} → ${vi}` + `\n\n`, sau đó `Dịch:\n` + các dòng `${i+1}|${zh}`.
  - `class NumberedLineParser { constructor(count: number); push(delta: string): {n: number; text: string}[]; end(): {n: number; text: string}[] }`. Chỉ trả về những dòng khớp `/^\s*(\d+)\s*[|｜]\s*(.+)$/` với `1 ≤ n ≤ count`, và mỗi `n` chỉ trả một lần. Dòng cuối chưa có `\n` thì để `end()` trả.
  - `parseSse(chunk: string, carry: {buf: string}): string[]`. Tách các dòng `data:`, bỏ qua `[DONE]`, trả về các `choices[0].delta.content` khác rỗng.
- Produces (`groq.ts`): `streamChat(opts: {fetchImpl: typeof fetch; baseUrl: string; apiKey: string; body: object; signal?: AbortSignal}): AsyncGenerator<string>`. Lỗi trả về là `HttpError` như ở Task 5.

- [ ] **Step 1: Viết test thất bại** `tests/translate.test.ts`:
  ```ts
  const b: any = buildTranslateBody('qwen/qwen3.8-27b', [{ zh: '你好' }, { zh: '再见' }], [{ zh: '早', vi: 'Chào buổi sáng' }], { styleText: 'Trẻ trung', glossary: 'UP主 = UP chủ' })
  expect(b.reasoning_effort).toBe('none'); expect(b.stream).toBe(true)
  expect(b.messages[0].content).toContain('Văn phong: Trẻ trung')
  expect(b.messages[0].content).toContain('UP主 = UP chủ')
  expect(b.messages[1].content).toContain('早 → Chào buổi sáng')
  expect(b.messages[1].content.endsWith('Dịch:\n1|你好\n2|再见')).toBe(true)
  const p = new NumberedLineParser(3)
  expect(p.push('1|Xin ')).toEqual([])
  expect(p.push('chào\n2｜Tạm biệt\n7|thừa\nrác\n')).toEqual([{ n: 1, text: 'Xin chào' }, { n: 2, text: 'Tạm biệt' }])
  expect(p.push('2|lặp\n3|Cuối')).toEqual([])
  expect(p.end()).toEqual([{ n: 3, text: 'Cuối' }])
  const carry = { buf: '' }
  expect(parseSse('data: {"choices":[{"delta":{"content":"A"}}]}\n\ndata: {"choi', carry)).toEqual(['A'])
  expect(parseSse('ces":[{"delta":{"content":"B"}}]}\n\ndata: [DONE]\n\n', carry)).toEqual(['B'])
  ```
  Test `streamChat` với `fetchImpl` giả trả `ReadableStream` SSE: gom lại thành `['A', 'B']`. Status 429 thì ném `HttpError`.
- [ ] **Step 2: Chạy test.** Kỳ vọng: FAIL.
- [ ] **Step 3: Viết code.**
- [ ] **Step 4: Chạy test.** Kỳ vọng: PASS.
- [ ] **Step 5: Commit** `feat: streaming numbered-line translation`.

---

### Task 7: Cache trong IndexedDB

**Files:** Create `src/background/cache.ts`. Test `tests/cache.test.ts` (`import 'fake-indexeddb/auto'`).

**Interfaces:**
- Produces:
  ```ts
  export interface VideoCache {
    load(key: string, promptHash: string): Promise<{ cues: Cue[]; covered: [number, number][] }>  // cue đã gắn vi theo promptHash, sắp theo start
    addTranscript(key: string, cues: Cue[], range: [number, number]): Promise<void>               // gộp cue theo id, gộp các range chồng nhau hoặc liền kề (dung sai 0.05)
    addTranslations(key: string, promptHash: string, map: Record<string, string>): Promise<void>
    prune(maxVideos: number): Promise<void>                                                       // LRU theo lastAccess, xóa cả transcript lẫn bản dịch
  }
  export function openCache(dbName?: string): Promise<VideoCache>
  ```
  Dùng DB `blt-cache` với các store: `transcripts` (key: videoKey, value `{cues, covered, lastAccess}`) và `translations` (key `${videoKey}|${promptHash}`, value `Record<id, vi>`). Mỗi lần `load` cập nhật `lastAccess`. Cue sub Bilibili có `translate: false` được lưu `zh: ''` kèm `vi`; khi `load`, bản `vi` có sẵn trong cue được giữ nếu không có bản dịch nào khác.

- [ ] **Step 1: Viết test thất bại:**
  - `addTranscript('v:1', [cueA, cueB], [0, 35])` rồi `addTranscript('v:1', [cueC], [35, 70])`. Khi `load('v:1', 'h1')` thì `covered` là `[[0, 70]]`, có 3 cue, chưa cue nào có `vi`.
  - `addTranslations('v:1', 'h1', {[cueA.id]: 'A'})`. Khi `load('v:1', 'h1')` thì `cueA.vi === 'A'`. Khi `load('v:1', 'h2')` thì `cueA.vi` là `undefined` (acceptance #8: đổi văn phong thì không dùng bản dịch cũ, nhưng transcript vẫn còn).
  - Có 3 video, `prune(2)` thì video ít dùng nhất bị xóa.
- [ ] **Step 2: Chạy test.** Kỳ vọng: FAIL.
- [ ] **Step 3: Viết code bằng `idb`.**
- [ ] **Step 4: Chạy test.** Kỳ vọng: PASS.
- [ ] **Step 5: Commit** `feat: indexeddb transcript and translation cache`.

---

### Task 8: Bộ định tuyến trong service worker

**Files:** Modify `src/background/service-worker.ts`. Test `tests/sw-handlers.test.ts`.

**Interfaces:**
- Consumes: `transcribe`, `streamChat`, `segmentsToCues`, `ModelPool`, `withModelPool`, `buildTranslateBody`, `NumberedLineParser`, `parseSse`, `openCache`, `loadSettings`, `promptHash`.
- Produces: `createHandlers(deps: {fetchImpl: typeof fetch; getSettings: () => Promise<Settings>; cache: VideoCache; now?: () => number})`, trả về:
  - `getSettings(): Promise<PublicSettings>`
  - `loadCache(key: string): Promise<{cues: Cue[]; covered: [number, number][]}>`
  - `stt(req: {key: string; plan: ChunkPlan; offset: number; audioB64: string}): Promise<SttResult>`. Chạy STT qua `ModelPool(settings.sttModels)`, rồi `segmentsToCues`, rồi `cache.addTranscript(key, cues, [plan.ownStart, min(plan.ownEnd, offset + duration của audio)])`. Khi `ownEnd === Infinity`, đầu mút phải của range là `offset + end của segment cuối`, hoặc `ownStart` nếu không có segment nào. `QuotaError` thì trả `{error: 'quota', retryAt}`.
  - `translate(req: TranslateReq, emit: (m: {id: string; vi: string} | {done: true} | {error: string}) => void, signal: AbortSignal): Promise<void>`. Chạy qua `ModelPool(settings.translateModels)` và stream. Mỗi dòng parse được thì `emit({id: cues[n-1].id, vi})`. Kết thúc thì `cache.addTranslations(key, promptHash(settings), map)` rồi `emit({done: true})`.
  - `testStyle(styleText: string, glossary: string): Promise<string>`. Dịch câu mẫu cố định `兄弟们，今天我们来测评一下这款新出的游戏，真的太离谱了！`, không ghi cache.

  Mỗi loại ModelPool (STT, dịch) có một instance sống suốt vòng đời SW, tạo lại khi danh sách model trong settings đổi. Phần nối: `chrome.runtime.onMessage` (trả `true` để phản hồi bất đồng bộ), `chrome.runtime.onConnect` cho port `'translate'` (abort khi port ngắt kết nối), `chrome.runtime.onInstalled` thì mở trang options nếu chưa có `apiKey`. Gọi `cache.prune(200)` một lần mỗi khi SW khởi động.

- [ ] **Step 1: Viết test thất bại** với `fetchImpl` giả (định tuyến theo URL) và cache `fake-indexeddb`:
  - `stt` gặp 429 dài ở `whisper-large-v3` rồi thành công ở turbo: trả cue, và `loadCache` sau đó có range đó.
  - `stt` khi cả hai model đều 429 dài: trả `{error: 'quota'}`.
  - `translate` khi LLM trả `'1|A\n2|B'` cho 2 cue: emit `{id, vi: 'A'}`, `{id, vi: 'B'}`, `{done: true}`, rồi `loadCache` có `vi`.
  - `getSettings` không bao giờ chứa `apiKey`.
- [ ] **Step 2: Chạy test.** Kỳ vọng: FAIL.
- [ ] **Step 3: Viết `createHandlers` và phần nối chrome.** `audioB64` decode bằng `Uint8Array.from(atob(b), c => c.charCodeAt(0))`. Ngôn ngữ là `settings.languageMode === 'zh' ? 'zh' : null`.
- [ ] **Step 4: Chạy test, sau đó `npm run typecheck`.** Kỳ vọng: PASS.
- [ ] **Step 5: Commit** `feat: service worker routing for stt, translation and cache`.

---

### Task 9: Kho cue và lớp phụ đề

**Files:** Create `src/core/cue-store.ts`, `src/content/overlay.ts`. Test `tests/cue-store.test.ts`, `tests/overlay.test.ts` (môi trường `happy-dom`: `npm i -D happy-dom`, đặt `// @vitest-environment happy-dom` ở đầu file).

**Interfaces:**
- Produces (`cue-store.ts`): `class CueStore { upsert(cues: Cue[]): void; setVi(id: string, vi: string): void; at(t: number): Cue | null; missingVi(from: number, limit: number): Cue[]; contextBefore(t: number, n: number): {zh: string; vi: string}[]; clear(): void; size(): number }`.
  - `at(t)` tìm nhị phân theo `start`, trả cue thỏa `start <= t < end`.
  - `missingVi(from, limit)` trả các cue có `zh` khác rỗng, chưa có `vi`, `end > from`, sắp theo `start`.
  - `contextBefore(t, n)` trả n cue có `vi` đứng ngay trước `t`.
  - `upsert` trùng id thì giữ `vi` đang có.
- Produces (`overlay.ts`):
  - `findPlayerHost(doc: Document): HTMLElement | null`. Thử `.bpx-player-container`, sau đó `#bilibili-player`, sau đó `video.parentElement`.
  - `class Overlay { constructor(host: HTMLElement); render(cue: Cue | null, mode: DisplayMode, fontSize: number): void; setStatus(text: string | null): void; destroy(): void }`.
  - Root là `div.blt-root`, gắn `position: absolute; left: 0; right: 0; bottom: 14%; pointer-events: none; z-index: 30; text-align: center`, có shadow DOM để CSS của Bilibili không lọt vào.
  - Dòng tiếng Việt cỡ `fontSize` px, chữ trắng, viền đen (`text-shadow` 4 hướng). Dòng tiếng Trung cỡ `0.7×`, chỉ hiện khi `mode === 'bilingual'` và `zh` khác rỗng. Cue chưa có `vi` thì hiện `zh` ở dòng chính.
  - Status là `div` nhỏ ở góc trên phải của host, cỡ 12 px, nửa trong suốt.
  - `render` chỉ chạm DOM khi cue hoặc mode thay đổi.

- [ ] **Step 1: Viết test thất bại:**
  ```ts
  const s = new CueStore(); s.upsert([{ id: '0', start: 0, end: 2, zh: 'a' }, { id: '200', start: 2, end: 4, zh: 'b' }])
  expect(s.at(1)!.id).toBe('0'); expect(s.at(2)!.id).toBe('200'); expect(s.at(5)).toBeNull()
  s.setVi('0', 'A'); s.upsert([{ id: '0', start: 0, end: 2, zh: 'a' }]); expect(s.at(1)!.vi).toBe('A')
  expect(s.missingVi(0, 10).map(c => c.id)).toEqual(['200'])
  expect(s.contextBefore(3, 4)).toEqual([{ zh: 'a', vi: 'A' }])
  ```
  Overlay (happy-dom):
  - `render(cue có vi, 'bilingual', 22)` hiện cả hai dòng. Mode `'vi'` thì dòng tiếng Trung bị ẩn.
  - `render(null)` để trống.
  - `destroy()` gỡ root khỏi host.
  - `findPlayerHost` tìm được `.bpx-player-container`.
- [ ] **Step 2: Chạy test.** Kỳ vọng: FAIL.
- [ ] **Step 3: Viết code.**
- [ ] **Step 4: Chạy test.** Kỳ vọng: PASS.
- [ ] **Step 5: Commit** `feat: cue store and subtitle overlay`.

---

### Task 10: Session: điều phối một video

**Files:** Create `src/content/session.ts`, `src/content/index.ts`. Test `tests/session.test.ts`.

**Interfaces:**
- Consumes: `callMain`, `onMainEvent` (Task 4), `Scheduler` (Task 3), `CueStore` và `Overlay` (Task 9), các message SW (Task 8).
- Produces:
  ```ts
  export interface SessionDeps {
    main: { getAudioTrack(b: string, c: number): Promise<AudioTrack>; getFragments(t: AudioTrack): Promise<{ frags: Fragment[]; init: ArrayBuffer }>; fetchChunk(t: AudioTrack, init: ArrayBuffer, f: Fragment[], from: number, to: number): Promise<ArrayBuffer>; getSubtitle(b: string, c: number): Promise<Cue[] | null> }
    sw: { getSettings(): Promise<PublicSettings>; loadCache(key: string): Promise<{ cues: Cue[]; covered: [number, number][] }>; stt(r: { key: string; plan: ChunkPlan; offset: number; audioB64: string }): Promise<SttResult>; translate(r: TranslateReq, onLine: (id: string, vi: string) => void): Promise<void> }
    video: HTMLVideoElement; overlay: Pick<Overlay, 'render' | 'setStatus' | 'destroy'>; isVisible(): boolean; now(): number
  }
  export class Session { constructor(info: VideoInfo, deps: SessionDeps); start(): Promise<void>; tick(): void; destroy(): void }
  ```
- Hành vi `start()`:
  1. Lấy settings. Nếu `!enabled` hoặc `disabledVideos` có `bvid` thì không làm gì.
  2. `loadCache`, rồi `store.upsert(cues)`.
  3. `getSubtitle`. Có sub thì upsert, đánh dấu `mode = 'subtitle'`, dịch các cue thiếu `vi`, không bao giờ gọi STT (acceptance #3).
  4. Không có sub thì lấy track và fragments, tạo `Scheduler`, rồi `markCovered` cho từng range trong cache.
  5. Đặt status `"Đang chuẩn bị…"`.
- Hành vi `tick()` (index.ts gọi mỗi 250 ms và khi có sự kiện `seeked`):
  - **Cổng khởi động:** cộng dồn thời gian phát. Chỉ bắt đầu STT khi `isVisible()` và đã phát `autostartPlayedSec` giây. Không có cổng này cho cache hay sub.
  - Ẩn tab thì không lấy job mới.
  - Lặp `while (job = scheduler.next(video.currentTime)) runJob(job)`.
  - `runJob`: `fetchChunk(ownFrom, audioTo)`, base64, gọi `sw.stt` với `offset = frags[ownFrom].start`, rồi upsert cue và `scheduler.complete`, rồi `translateMissing()`.
    - `{error: 'quota'}` thì status `"Hết quota nghe hôm nay"` và dừng STT đến `retryAt`.
    - Lỗi khác thì `scheduler.fail` và tạm dừng 3 s.
  - `translateMissing()`: mỗi lần chạy tối đa 1 request dịch. Lấy `store.missingVi(currentTime - 5, 40)` cùng `contextBefore(cue đầu, 4)`.
  - Status: `"Đang nghe…"` khi có STT đang chạy, `"Đang dịch…"` khi có request dịch, còn lại là `"Trước {n}s"`. Bằng 0 thì ẩn.
- Có một vòng `requestAnimationFrame` gọi `overlay.render(store.at(video.currentTime), displayMode, fontSize)`.
- `destroy()` đặt cờ `dead`. Mọi kết quả async trả về sau khi `dead === true` đều bị bỏ qua (Review Focus #1). Ngoài ra hủy rAF và gọi `overlay.destroy()`.
- `index.ts`: dùng `onMainEvent(video => …)` để hủy session cũ, đợi có thẻ `<video>` và player host (thử lại trong tối đa 15 s), rồi tạo session mới. Hiện thực `sw.translate` bằng `chrome.runtime.connect({name: 'translate'})`.

- [ ] **Step 1: Viết test thất bại** với mọi deps đều giả và `video` là object giả `{currentTime, paused}`:
  - Có sub: `start()` rồi `tick()` nhiều lần, `sw.stt` không bao giờ được gọi, và `translate` được gọi với cue của sub.
  - Không có sub, tab hiển thị, đã phát 2 s: `tick()` gọi `fetchChunk(…, 0, 2)` và `stt` với `offset 0`.
  - Chưa phát đủ 2 s, hoặc `isVisible() === false`: không gọi `stt`.
  - Cache đã có `covered [[0, 300]]` đủ cả video: không gọi `stt`, cue có sẵn được dịch nếu thiếu `vi` (acceptance #5 và #8).
  - `stt` trả quota: status là `'Hết quota nghe hôm nay'`, các tick sau không gọi `stt` nữa.
  - Review Focus #1: `destroy()` khi `stt` còn chờ, sau đó resolve: `store.size()` không đổi, `overlay.render` không được gọi thêm.
- [ ] **Step 2: Chạy test.** Kỳ vọng: FAIL.
- [ ] **Step 3: Viết `session.ts` và `index.ts`.**
- [ ] **Step 4: Chạy `npm test && npm run typecheck && npm run build`.** Kỳ vọng: PASS.
- [ ] **Step 5: Commit** `feat: per-video session orchestration`.

---

### Task 11: Popup và Options (gồm văn phong)

**Files:** Create hoặc modify `src/popup/popup.html`, `src/popup/popup.ts`, `src/options/options.html`, `src/options/options.ts`.

**Interfaces:**
- Consumes: `loadSettings`, `saveSettings`, `STYLE_PRESETS`, message `testStyle`.
- Popup:
  - Công tắc `Bật dịch` (`enabled`).
  - Nếu tab đang mở là `/video/BV…`, có công tắc `Tắt cho video này` (thêm hoặc bớt bvid trong `disabledVideos`, tối đa 500, bỏ cái cũ nhất).
  - Link `Cài đặt`.
  - Nếu chưa có key, hiện dòng đỏ `Chưa có API key`.
- Options, các trường:
  - API key (`input type=password`, nút hiện/ẩn).
  - Base URL.
  - Model dịch chính và dự phòng.
  - Model nghe chính và dự phòng.
  - Ngôn ngữ nói (`Tiếng Phổ thông` / `Tự nhận diện`).
  - Hiển thị (`Song ngữ` / `Chỉ tiếng Việt`), cỡ chữ (14–40).
  - Văn phong: `select` gồm 4 preset và `Tùy chỉnh`. Chọn preset thì điền `styleText`. Sửa textarea thì preset chuyển thành `Tùy chỉnh`.
  - Bảng thuật ngữ: textarea, placeholder `UP主 = UP chủ`.
  - Nút `Thử văn phong`: gửi `testStyle` và hiện kết quả hoặc lỗi bên dưới.
  - Lưu tự động khi thay đổi, hiện chữ `Đã lưu`.

- [ ] **Step 1: Viết code popup và options** theo phần trên. Không có unit test vì đây là UI mỏng gọi các hàm đã test.
- [ ] **Step 2: Chạy `npm run build`.** Nạp `dist/` vào Chrome (Developer mode → Load unpacked), mở Options, dán key, chọn `Trẻ trung`, bấm `Thử văn phong`. Kỳ vọng: hiện một câu tiếng Việt kiểu trẻ trung trong khoảng 2 s.
- [ ] **Step 3: Commit** `feat: popup and options with style presets and glossary`.

---

### Task 12: Smoke test và nghiệm thu

**Files:** Create `scripts/smoke.mjs`, `README.md` (cách cài đặt và dùng, viết tiếng Việt).

- [ ] **Step 1: Viết `scripts/smoke.mjs`:**
  - `chromium.launchPersistentContext` với profile tạm và các tham số `--disable-extensions-except=dist`, `--load-extension=dist`.
  - Đọc `GROQ_API_KEY` từ env. Không có thì thoát với thông báo lỗi.
  - Ghi settings qua trang options của extension (`chrome-extension://<id>/src/options/options.html`, lấy id từ service worker target).
  - Mở `https://www.bilibili.com/video/BV1BUCiztE9z`, tắt tiếng, gọi `video.play()`.
  - Đợi tối đa 20 s cho đến khi shadow root của `.blt-root` có chữ Latin có dấu tiếng Việt (`/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i`). In ra `PASS` kèm thời gian xuất hiện câu đầu tiên.
  - `video.currentTime = 600`, đo thời gian đến khi có câu dịch mới. Kỳ vọng ≤ 5 s cộng thời gian buffer của player. In ra `PASS seek`.
- [ ] **Step 2: Chạy `npm run build && GROQ_API_KEY=… node scripts/smoke.mjs`.** Kỳ vọng: in `PASS` và `PASS seek`. Ghi lại hai mốc thời gian đo được.
- [ ] **Step 3: Nghiệm thu thủ công trên Chrome thật của người dùng (đã đăng nhập),** theo §6 của spec:
  - (1) Video không có sub.
  - (2) Tua.
  - (3) Video có sub AI. DevTools Console có `[BLT] subtitle ai-zh`, tab Network không có request `audio/transcriptions`.
  - (4) Đổi P và đổi video.
  - (5) Mở lại video đã xem.
  - (6) Tạm dừng 5 phút, không có request mới.
  - (7) Toàn màn hình và web全屏.
  - (8) Đổi văn phong rồi mở lại video.
- [ ] **Step 4: Commit** `test: playwright smoke test and README`.
