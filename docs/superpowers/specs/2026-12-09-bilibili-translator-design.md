# Bilibili Live Translator — Design

Date: 2026-12-09
Status: Draft — chờ duyệt

## 1. Mục đích

Extension trình duyệt để **xem video Bilibili cho vui**, hiện phụ đề tiếng Việt ngay trên player. Phần lớn video người dùng xem **không có sub CC**, nên extension phải tự nghe âm thanh, nhưng **độ trễ phải thấp**: bản dịch phải khớp lời nói, không lệch vài giây như dịch realtime kiểu thu âm.

Ý tưởng cốt lõi: **không dịch theo thời gian thực mà dịch trước**. Bilibili phát theo DASH (tiếng tách riêng với hình), nên extension tự tải luồng âm thanh, xử lý **chạy trước** vị trí đang xem, rồi hiện đúng mốc thời gian. Kết quả giống như video có sẵn phụ đề.

## 2. Mục tiêu / Ngoài phạm vi / Thất bại

**Mục tiêu**
- Mở một video không có sub: câu dịch đầu tiên hiện sau ≤ ~4 giây, sau đó bám đúng lời nói (lệch ≤ ~0,5 giây so với mốc Whisper).
- Tua: bản dịch ở vị trí mới hiện lại sau ≤ ~3 giây.
- Video có sub AI hoặc CC của Bilibili: dùng luôn sub đó, bỏ bước nghe.
- Chạy được bằng gói miễn phí của Groq (khoảng 8 giờ âm thanh/ngày).

**Ngoài phạm vi (bản này)**
- Livestream (live.bilibili.com): không tải trước được, nên làm sau thành phần riêng.
- Video trả phí/DRM, 番剧 có DRM. Trang bangumi không DRM thì nếu chạy được là thêm, không bắt buộc.
- Đăng lên Chrome Web Store, Firefox.
- Ngôn ngữ đích khác tiếng Việt (để sẵn tham số, không làm UI).

**Coi là thất bại dù chạy được**
- Phụ đề lệch tiếng rõ rệt, hoặc người xem phải ngồi đợi thường xuyên.
- API key lộ ra page context (script của Bilibili đọc được) hoặc nằm trong source code.
- Đốt hết quota miễn phí vì xử lý cả video dài trong khi chỉ xem vài phút.

## 3. Ràng buộc

- Chrome/Edge, Manifest V3. Lập trình bằng TypeScript + Vite (lựa chọn của builder, xem §7).
- Gói miễn phí Groq (số liệu từ nguồn thứ ba, cần kiểm lại ở console):
  - `whisper-large-v3`: 20 request/phút, 2.000 request/ngày, 7.200 giây âm thanh/giờ, 28.800 giây âm thanh/ngày. Mỗi request tính tối thiểu 10 giây, file tối đa 25 MB.
  - Model chat miễn phí: khoảng 30 request/phút, khoảng 200k token/ngày **cho mỗi model**.
- Đã kiểm thực tế với key của người dùng (2026-12-09): key thấy được `whisper-large-v3`, `whisper-large-v3-turbo`, `qwen/qwen3.8-27b`, `openai/gpt-oss-20b`, `openai/gpt-oss-120b`.
  - `qwen3.8-27b` với `reasoning_effort: "none"`: TTFT khoảng 0,4 giây, dịch tự nhiên.
  - `gpt-oss-20b` với `reasoning_effort: "low"`: TTFT khoảng 0,3 giây, dịch tốt.
  - `gpt-oss-120b`: TTFT khoảng 1,3 giây, chậm hơn, không dùng làm mặc định.
- CDN video của Bilibili (`*.bilivideo.com`, `*.bilivideo.cn`) yêu cầu header Referer là `https://www.bilibili.com`. URL luồng có hạn dùng.

### Kết quả spike (2026-12-09, trình duyệt thật, chưa đăng nhập)
- `window.__playinfo__.data.dash.audio[]` có `segment_base: { initialization: "0-836", index_range: "837-1488" }`. Mỗi fragment dài khoảng **5,01 giây** (timescale 48000). Luồng 64 kbps của video 255 giây nặng khoảng 2 MB.
- Fetch theo byte range từ trang `bilibili.com` sang CDN (`*.akamaized.net`, `*.bilivideo.com`) chạy được, không lỗi CORS.
- **Groq Whisper nhận thẳng file fMP4 ghép từ init segment + fragment** (Content-Type `audio/mp4`). Duration trả về đúng. Độ trễ 0,8–1,2 giây với đoạn 10–35 giây (turbo khoảng 0,75 giây). Không cần dùng đường dự phòng decode WAV.
- **Không gửi `prompt` cho Whisper.** Có prompt thì Whisper ảo giác ("请不吝点赞 订阅 转发…") trên đoạn nhạc, và segment bị gộp thành câu dài. Không có prompt thì nhận dạng đúng, segment ngắn từ 1–3 giây, vừa vặn cho phụ đề, chỉ thiếu dấu câu.
- `no_speech_prob` **không đáng tin**: có lúc 0,99 trên lời nói thật. Không lọc theo chỉ số này. Chỉ lọc theo danh sách câu ảo giác, và segment có `avg_logprob` < -1,0 **kèm** text ngắn ≤ 2 ký tự.
- `x/player/wbi/v2` khi chưa đăng nhập trả `need_login_subtitle: true` và danh sách sub rỗng. Sub AI cần đăng nhập, nên kiểm trên Chrome thật của người dùng.
- Request trực tiếp không có cookie bị lỗi HTTP 412 (chống bot). Mọi gọi API Bilibili phải đi từ ngữ cảnh trang, kèm cookie.

## 4. Các cách đã cân nhắc

| Cách | Ưu | Nhược | Kết luận |
|---|---|---|---|
| **A. Thu âm thanh lúc đang phát (tabCapture), nhận dạng realtime** | Chạy với mọi nguồn | Luôn trễ 1–3 giây. Không chạy trước được | Loại |
| **B. Nhận dạng giọng nói ngay trên máy (Whisper WebGPU)** | Miễn phí, không cần key | Nặng máy, chậm, model nhỏ nhận tiếng Trung kém, không theo kịp để chạy trước | Loại |
| **C. Tải trước luồng tiếng DASH + Whisper trên mạng, kèm ưu tiên sub Bilibili** | Gần như không trễ, rẻ, video có sub thì càng nhanh | Phải xử lý cắt luồng fMP4, URL hết hạn, chuyển trang kiểu SPA | **Chọn** |

Người dùng chọn hướng C, kèm theo dùng sub AI của Bilibili khi có. Ưu tiên **tốc độ**: chọn LLM có TTFT thấp và tắt reasoning.

## 5. Thiết kế

### 5.1 Chọn nguồn (theo thứ tự)
1. **Sub của Bilibili**: lấy danh sách sub qua API player (`/x/player/wbi/v2?bvid=&cid=`, gọi từ ngữ cảnh trang để có cookie và chữ ký WBI, hoặc đọc từ state của player).
   - Có sub `vi` thì hiện thẳng, không dịch.
   - Không có thì ưu tiên sub zh do người làm, sau đó đến `ai-zh`.
   - Sub AI có thể cần đăng nhập. Không lấy được thì sang bước 2.
2. **Luồng âm thanh**: lấy từ `window.__playinfo__.data.dash.audio`, chọn luồng bitrate thấp nhất (đủ cho nhận dạng giọng nói, nhẹ nhất). Có `backup_url` để dự phòng.

Cả hai nguồn ra cùng một định dạng chung:
`Cue { start: number; end: number; zh: string; vi?: string }`

### 5.2 Luồng xử lý âm thanh
- **Cắt đoạn**: file m4a của DASH là fMP4 có `sidx`. Đọc `sidx` (theo byte range trong `SegmentBase.indexRange`) để biết vị trí từng fragment. Mỗi đoạn được tạo bằng cách ghép init segment với các fragment liền nhau, thành một file mp4 nhỏ gửi thẳng cho Whisper, không cần decode.
  - **Spike bắt buộc trước khi làm tiếp**: xác nhận Groq Whisper nhận được file fMP4 ghép như vậy và trả mốc thời gian đúng (tương đối với đầu đoạn).
  - Nếu không nhận: decode bằng WebAudio (trong offscreen document), resample sang WAV 16 kHz mono rồi gửi.
- **Kích thước đoạn**: đoạn đầu tiên (và đoạn đầu sau mỗi lần tua) khoảng **8–10 giây**, để có kết quả nhanh. Các đoạn sau khoảng **30 giây**, để tiết kiệm request (mỗi request tính tối thiểu 10 giây).
  - Ranh giới đoạn bám theo ranh giới fragment, nên độ dài là xấp xỉ.
  - Chống cắt giữa câu: các đoạn chồng lên nhau khoảng 1–2 giây, và bỏ các segment trùng theo mốc thời gian. Builder chọn cách cụ thể.
- **Whisper**: `whisper-large-v3`, `language: "zh"`, `response_format: "verbose_json"` (lấy theo segment), **không gửi prompt** (xem kết quả spike).
  - Lọc ảo giác theo danh sách câu quen thuộc ("请不吝点赞 订阅 转发", "字幕by…", "谢谢观看"… để trong config), và theo `avg_logprob` thấp đi kèm text rất ngắn. Không dùng `no_speech_prob`.
  - Mốc thời gian của segment cộng với offset đầu đoạn để ra thời gian thật trong video.
- **Dịch**: API chuẩn OpenAI, có streaming.
  - Mặc định `qwen/qwen3.8-27b` với `reasoning_effort: "none"`. Dự phòng `openai/gpt-oss-20b` với `reasoning_effort: "low"`.
  - Mỗi request dịch một mẻ cue (các câu của một đoạn), đánh số từng dòng để map lại. Kèm 3–5 câu ngay trước đó (bản gốc và bản dịch) làm ngữ cảnh, để dịch liền mạch và thống nhất cách xưng hô.
  - Streaming: dòng nào về xong thì gán ngay vào cue đó.
- **Khởi động** *(người dùng chọn)*: tự chạy trên mọi video, **không tạm dừng video**. 3–4 giây đầu có thể chưa có phụ đề, chấp nhận được.
  - Chống tốn quota: chỉ bắt đầu gọi Whisper khi tab đang hiển thị (`document.visibilityState === "visible"`) và video đã thực sự phát khoảng 2 giây.
  - Tab bị ẩn thì không xử lý thêm, chỉ để nốt các request đang chạy.
  - Video có sub Bilibili hoặc có cache thì hiện ngay, không cần chờ điều kiện trên, vì không tốn quota.
  - Popup có công tắc tắt nhanh: tắt toàn bộ, hoặc tắt cho video hiện tại.
- **Lập lịch**:
  - Giữ một cửa sổ **chạy trước khoảng 90 giây** so với `video.currentTime`. Không xử lý xa hơn. Đây là cách chống đốt quota.
  - Khi video tạm dừng, xử lý nốt cửa sổ hiện tại rồi dừng.
  - Khi tua: bỏ hàng đợi cũ, ưu tiên vị trí mới với đoạn ngắn. Đoạn nào đã có kết quả thì không gọi lại.
  - Giới hạn đồng thời (ví dụ 2 request Whisper cùng lúc). Gặp lỗi 429 thì backoff theo `retry-after` và hiện trạng thái cho người dùng.
  - Hết quota một model dịch thì tự chuyển sang model dự phòng.
  - Hết quota Whisper (`whisper-large-v3`): tự chuyển sang `whisper-large-v3-turbo`, nếu Groq tính quota turbo riêng. Hết cả hai thì dừng nghe, hiện trạng thái rõ ("hết quota nghe hôm nay"), nhưng vẫn dùng sub Bilibili và cache. Quota được theo dõi riêng cho từng model STT. *(Lựa chọn của mình.)*
- **Ngôn ngữ nói**: mặc định tiếng Phổ thông (`language: "zh"` cùng prompt giản thể). Trang Options có lựa chọn "Tự nhận diện" (bỏ tham số `language` và prompt), dùng cho video tiếng Quảng, tiếng Nhật… Khi đó prompt dịch ghi "dịch sang tiếng Việt" mà không giả định nguồn là tiếng Trung. *(Lựa chọn của mình.)*
- **Văn phong tùy chỉnh** *(người dùng yêu cầu)*: trang Options có ô "Hướng dẫn văn phong" (textarea). Nội dung ô này được **chèn thêm** vào system prompt dịch, không thay thế cả prompt. Phần prompt lo định dạng (đánh số dòng, chỉ trả bản dịch) do code giữ cố định, để người dùng sửa văn phong mà không làm hỏng việc map dòng.
  - Có vài mẫu chọn nhanh: Tự nhiên (mặc định), Trẻ trung/gen Z, Trang trọng, Giữ nguyên tên riêng và thuật ngữ game. Chọn mẫu sẽ điền sẵn vào textarea, người dùng sửa tiếp được.
  - Có thêm ô "Bảng thuật ngữ" (mỗi dòng `gốc = dịch`, ví dụ `UP主 = UP chủ`) để giữ cách dịch tên riêng nhất quán.
  - Có nút "Thử": dịch một câu mẫu bằng prompt hiện tại để xem trước văn phong.
  - Đổi văn phong hoặc thuật ngữ áp dụng cho các cue dịch từ thời điểm đó. Cache có tính cả hash của prompt, nên mở lại video sẽ dịch lại theo văn phong mới. Kết quả Whisper (bản gốc tiếng Trung) vẫn dùng lại từ cache, không tốn thêm quota nghe.
- **Cache**: lưu cue đã dịch theo `bvid + cid` (mỗi P là một cid) trong IndexedDB. Mở lại video thì không tốn quota. Có giới hạn dung lượng hoặc tuổi, và xóa bớt theo LRU.

### 5.3 Hiển thị
- Lớp phụ đề nằm trong container của player Bilibili, nên vẫn hiện khi toàn màn hình hoặc ở chế độ "web全屏". Không che thanh điều khiển.
- Mặc định **song ngữ**: tiếng Việt to ở trên, tiếng Trung nhỏ ở dưới. Có tùy chọn chỉ hiện tiếng Việt. *(Lựa chọn của mình, người dùng chưa chốt.)*
- Đồng bộ theo `timeupdate` và `requestAnimationFrame` dựa trên `video.currentTime` và `playbackRate`.
- Chỉ báo trạng thái nhỏ ở góc: đang nghe, đang dịch, chạy trước bao nhiêu giây, lỗi hoặc quota.
- Khi Bilibili đang bật sub gốc của nó, extension không tự tắt sub đó. Vị trí hai lớp không được đè lên nhau.

### 5.4 Kiến trúc extension
- **Content script (MAIN world, phần nhỏ)**: đọc `__playinfo__` và state của player, theo dõi điều hướng SPA (đổi video hoặc đổi P mà không tải lại trang), gửi dữ liệu sang isolated world. **Không bao giờ chạm vào API key.**
- **Content script (isolated world)**: phụ trách lớp phụ đề, đồng bộ thời gian và bộ lập lịch.
- **Service worker**: giữ key và gọi Groq (Whisper và chat). Key lưu trong `chrome.storage.local`. Builder tự chọn cách tải âm thanh: service worker tự fetch CDN (thêm luật `declarativeNetRequest` để đặt Referer), hoặc content script fetch rồi chuyển byte sang. Điều kiện: không để key lộ ra trang.
- **Offscreen document**: chỉ dùng nếu phải decode WAV (đường dự phòng).
- **Popup/Options**: API key, base URL (mặc định Groq), model dịch chính và dự phòng, model Whisper (v3 hoặc turbo), chế độ hiển thị, cỡ chữ, bật/tắt theo tab.
- **Lớp provider**: interface `SpeechToText` và `Translator`. Bản đầu có OpenAI-compatible (Groq, OpenRouter, Cerebras…). Adapter Gemini (Flash-Lite, `thinkingBudget: 0`) là tùy chọn, làm nếu dư thời gian.

### 5.5 Bảo mật key
- Không ghi key vào source, test hay file commit. Khi phát triển, nhập key qua trang Options.
- Key người dùng đã dán vào cuộc trò chuyện nên coi như đã lộ. Nên tạo key mới sau khi xong.

## 6. Tiêu chí nghiệm thu
1. Video không có sub (ví dụ vlog hoặc game) có tiếng Việt khớp lời. Câu đầu tiên xuất hiện ≤ ~4 giây sau khi điều kiện khởi động thỏa (tab hiển thị và đã phát khoảng 2 giây). Video không bị tạm dừng.
2. Tua tới phút giữa video: có bản dịch lại sau ≤ ~3 giây.
3. Video có sub AI hoặc CC: không gọi Whisper (kiểm bằng log hoặc network).
4. Chuyển video hoặc chuyển P trong cùng tab: lớp phụ đề reset đúng, không còn cue của video cũ.
5. Mở lại video đã xem: hiện ngay từ cache, không gọi API.
6. Tạm dừng 5 phút: không còn request nào chạy sau khi đã lấp đầy cửa sổ 90 giây.
7. Toàn màn hình và web全屏: phụ đề vẫn hiện đúng chỗ.
8. Đổi văn phong (ví dụ sang "Trẻ trung") rồi mở lại một video đã xem: bản dịch đổi giọng, không có request Whisper nào.

## 7. Để builder tự quyết
- Bộ công cụ build (đề xuất Vite + CRXJS hoặc tương đương), cấu trúc thư mục, test framework.
- Thuật toán parse `sidx` và ghép fragment, cách chống trùng ở vùng chồng lấn.
- Prompt dịch cụ thể, định dạng đánh số dòng.
- Style chi tiết của lớp phụ đề (viền chữ, bóng), vị trí mặc định.
- Giá trị cụ thể của các ngưỡng (`no_speech_prob`, độ chồng lấn, số request đồng thời). Để trong config.
