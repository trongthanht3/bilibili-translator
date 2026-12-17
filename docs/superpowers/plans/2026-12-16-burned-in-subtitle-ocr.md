# Đọc phụ đề in cứng (OCR) để sửa lời Whisper — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nhiều video Bilibili có sẵn phụ đề tiếng Trung in cứng trên hình, và phụ đề đó đúng hơn lời Whisper nghe được. Extension tải trước luồng hình độ phân giải thấp (giống cách đang tải luồng tiếng), gửi cho một model đọc được video, lấy các dòng chữ kèm mốc thời gian, rồi dùng chúng thay chữ Whisper trước khi dịch. Đây là tùy chọn, mặc định tắt.

**Trạng thái:** đã làm (17/12/2026) theo cách khác plan: không gửi video cho model mà cắt dải dưới khung hình (2 khung/giây) từ luồng hình 360p, xếp thành ảnh đánh số, gửi `seed-2.0-mini` đọc. OCR là một nguồn phụ đề ngang hàng với nghe giọng nói (`Settings.source`, chọn trong cài đặt, popup hoặc trên player), không ghép với Whisper (`mergeOcr`). Xem `src/content/frames.ts`, `readSubtitles` trong `src/background/advanced.ts`. Phần dưới giữ làm tham khảo.

## Kết quả khảo sát (16/12/2026)

Một đoạn 30 giây, 360p AVC, có tiếng, của video BV1QoMwzhEB3, được gửi qua OpenRouter (`video_url`, `data:video/mp4;base64`). Đáp án là 9 dòng phụ đề in cứng đọc bằng mắt.

| Model | Đọc đúng | Thời gian | Giá / 30s | Ước tính / giờ |
|---|---|---|---|---|
| `bytedance-seed/seed-2.0-mini` | 9/9 | 18s | $0.0012 | ~$0.14 |
| `qwen/qwen3.8-omni-flash` | 9/9 | 98s | $0.0017 | ~$0.20 |
| `google/gemini-3.1-flash-lite` | ~6/9 | 10s | $0.0016 | ~$0.19 |
| `xiaomi/mimo-v2.6-flash` | 6/9 | 30s | $0.0024 | ~$0.29 |
| `meta/muse-ember-1.1` (reasoning low) | 5/9 | 8s | $0.0006 | ~$0.07 |

- Whisper nghe "打个暗号" thành "打個號"; chữ trên hình thì đúng.
- Model có reasoning phải gửi `reasoning.effort` thấp, nếu không sẽ dùng hết `max_tokens` để suy nghĩ và trả về rỗng.
- Mới thử 1 video, 1 đoạn, mỗi model 1 lần. Trước đây `qwen3.8-omni-flash` cho kết quả lúc tốt lúc tệ giữa các lần chạy.
- Đoạn thử đã được ffmpeg ghép lại thành mp4 thường. Chưa biết gửi thẳng fMP4 (init + fragment) lấy từ Bilibili thì có chạy không.

## Architecture

- **MAIN world:** thêm `getVideoTrack(bvid, cid)`, chọn luồng hình AVC thấp nhất (≤ 360p) trong `__playinfo__` / `playurl`. `getFragments` và `fetchChunk` đang dùng cho luồng tiếng cũng chạy được cho luồng hình (cùng là DASH có `sidx`), nên chỉ cần tổng quát hóa kiểu `AudioTrack` thành `DashTrack`.
- **Session (isolated world):** khi bật OCR và có luồng hình, mỗi chunk âm thanh đã nghe xong sẽ sinh thêm một job OCR cho cùng khoảng thời gian. Fragment của luồng hình có ranh giới khác luồng tiếng, nên phải đổi khoảng thời gian sang chỉ số fragment hình. Job OCR có hàng đợi riêng (`maxInFlight` 1) và không chặn việc dịch.
- **Service worker:** handler `ocr({ key, from, to, videoB64 })` gọi chat completions với `video_url`, parse JSON `[{ "t": giây, "zh": "..." }]`, đổi sang thời gian tuyệt đối, lưu `ocrLines` vào cache IndexedDB của video. Dùng kết nối dịch (`endpointFor(s, 'translate')`), vì Groq không nhận video.
- **Core (thuần, có test):** `mergeOcr(cues, ocrLines)`:
  - Với mỗi cue Whisper, tìm dòng OCR có `t` trong khoảng `[start - 1.5s, end + 1.5s]` và giống chữ đủ nhiều (so từng ký tự, sau khi đổi phồn thể sang giản thể và bỏ dấu câu). Ngưỡng đặt ở Phase 0.
  - Có dòng khớp thì thay `zh` bằng chữ OCR và giữ mốc thời gian của Whisper.
  - Dòng OCR không khớp cue nào và không nằm trong ngoặc (chú thích cảnh như "(细品剩饭中)") thì thêm thành cue mới. Thời gian kéo tới dòng OCR kế tiếp, tối đa 4s.
  - Cue bị đổi chữ sau khi đã dịch thì xóa bản dịch cũ và đặt lại `attempts`, để session dịch lại.
- **Tự tắt khi video không có phụ đề in cứng:** nếu 2 job OCR đầu tiên không trả dòng nào, tắt OCR cho video đó (lưu vào cache) để khỏi tốn tiền.
- **Cài đặt:** `ocrModel: string` (rỗng = tắt), ô chọn model trong mục Model, gợi ý từ các model có `input_modalities` chứa `video` của `GET /models`. Thêm `ocrModel` vào `RESTART_KEYS`.
- **Trạng thái trên player:** thêm `Reading on-screen text…` / `Đang đọc chữ trên hình…` khi đang chạy job OCR. Báo lỗi theo cách hiện có (`errorText`), với task mới là `ocr`.

## Global Constraints

- Mặc định tắt, vì tốn thêm khoảng $0.07–0.3 cho mỗi giờ video.
- Không chặn đường nghe → dịch hiện có: OCR là lượt sửa thứ hai. Câu đầu tiên vẫn ra nhanh như cũ.
- Tải luồng hình ≤ 360p, khoảng 1,1 MB cho 30 giây. Mã hóa base64 trong service worker, không giữ lâu trong bộ nhớ.
- API key vẫn chỉ nằm trong service worker.
- Mọi chữ hiển thị đi qua `t()` trong `src/shared/i18n.ts`, có cả English và Tiếng Việt.

## Phase 0: Xác nhận giả định (spike, chưa sửa extension)

- [ ] Chọn 4–5 video có phụ đề in cứng, thuộc nhiều kiểu (game, vlog, hoạt hình, video có nhiều người nói), cộng 1 video không có phụ đề in cứng.
- [ ] Gửi thẳng fMP4 (init + vài fragment hình lấy bằng byte range) cho `seed-2.0-mini` và `gemini-3.1-flash-lite`. Ghi lại model nào nhận được, model nào cần ghép lại.
- [ ] Mỗi video chạy 3 lần với 2–3 model ứng viên. Đo: tỉ lệ đọc đúng, độ lệch `t` so với thời điểm phụ đề xuất hiện thật, độ ổn định giữa các lần, thời gian, giá.
- [ ] Thử chỉ gửi hình, không gửi tiếng (luồng hình riêng): đọc có kém đi không, có rẻ hơn không.
- [ ] Viết bản nháp `mergeOcr` trong harness, chạy trên kết quả thật, chọn ngưỡng giống chữ. Đo tỉ lệ câu Whisper được sửa đúng và tỉ lệ bị sửa sai.
- [ ] Kiểm tra video không có phụ đề in cứng: model có bịa ra dòng nào không.
- [ ] Chốt model mặc định gợi ý, prompt và ngưỡng. Ghi kết quả vào mục "Kết quả khảo sát".

Chỉ làm tiếp khi Phase 0 cho thấy bản ghép đúng hơn Whisper rõ rệt và hiếm khi sửa sai.

## Task 1: Tổng quát hóa luồng DASH, thêm luồng hình

**Files:** `src/shared/types.ts`, `src/content/main-world.ts`, `src/content/index.ts`, `tests/main-world-audio.test.ts`

- [ ] Đổi `AudioTrack` thành `DashTrack` (giữ alias `AudioTrack` nếu đỡ churn).
- [ ] Thêm `getVideoTrack`: chọn AVC thấp nhất ≤ 360p; không có AVC thì lấy luồng thấp nhất.
- [ ] Test: chọn đúng luồng từ một `__playinfo__` mẫu; `fetchChunk` trên luồng hình ra init + đúng các fragment.

## Task 2: `mergeOcr` (core, thuần)

**Files:** `src/core/ocr-merge.ts`, `tests/ocr-merge.test.ts`

- [ ] Chuẩn hóa chữ: phồn thể → giản thể (bảng nhỏ các chữ hay gặp, hoặc `Intl` nếu đủ), bỏ dấu câu và khoảng trắng.
- [ ] Chấm độ giống bằng LCS theo ký tự chia cho độ dài dài hơn.
- [ ] Test: thay đúng (`打個號` → `打个暗号`), không thay khi lệch thời gian, thêm cue cho dòng chỉ có trên hình, bỏ chú thích trong ngoặc, không tạo cue trùng ở ranh giới chunk.

## Task 3: Handler OCR trong service worker

**Files:** `src/background/handlers.ts`, `src/core/translate.ts` (hoặc `src/core/ocr.ts`), `src/shared/messages.ts`, `src/background/cache.ts`, `tests/sw-handlers.test.ts`, `tests/cache.test.ts`

- [ ] `buildOcrBody(model, videoB64, durationSec)`: prompt yêu cầu chỉ trả JSON. Model có reasoning thì gửi `reasoning.effort` thấp (dùng lại reasoning ladder hiện có).
- [ ] Parse JSON chịu lỗi: chấp nhận khối code markdown, bỏ dòng thiếu `t` hoặc `zh`, kẹp `t` trong độ dài đoạn.
- [ ] Cache: `ocrLines` và cờ `ocrOff` cho mỗi video; `clearVideo` xóa cả hai.
- [ ] Lỗi dùng chung `HttpError` / `withModelPool` (có fallback khi model không còn).

## Task 4: Hàng đợi OCR trong Session

**Files:** `src/content/session.ts`, `src/core/scheduler.ts` (nếu cần), `tests/session.test.ts`

- [ ] Chunk âm thanh nghe xong (`runJob` thành công) thì đưa khoảng thời gian của nó vào hàng đợi OCR.
- [ ] Job OCR: đổi thời gian sang fragment hình, `fetchChunk`, gửi SW, `mergeOcr`, rồi `store.upsert` các cue đã sửa và đặt lại `attempts` để dịch lại.
- [ ] 2 job đầu trả rỗng thì đặt `ocrOff`.
- [ ] Test: cue được sửa trước khi dịch; cue đã dịch được dịch lại; tự tắt khi rỗng; lỗi OCR không làm dừng nghe và dịch.

## Task 5: Cài đặt, trạng thái, tài liệu

**Files:** `src/shared/types.ts`, `src/shared/settings.ts`, `src/options/*`, `src/shared/i18n.ts`, `README.md`, `docs/guide.md`, `docs/huong-dan.md`

- [ ] `ocrModel` (rỗng = tắt), thêm vào `RESTART_KEYS`; ô chọn trong mục Model, gợi ý model nhận video.
- [ ] Chuỗi i18n cho trạng thái và lỗi.
- [ ] Tài liệu: khi nào nên bật, chi phí, model gợi ý.

## Câu hỏi còn mở

- Chỉ gửi hình hay gửi cả tiếng? Gửi cả tiếng thì model có thể làm luôn việc của Whisper, nhưng mốc thời gian theo giây sẽ thô hơn Whisper.
- Có nên cho model OCR làm luôn phần hiểu bối cảnh (nhân vật, giới tính) trong cùng một lượt gọi để đỡ tiền không? Xem khảo sát T2.
- Video dài: chỉ OCR trong cửa sổ chạy trước (như dịch) hay OCR cả video?
