# Bilibili Dịch Phụ Đề

[English](README.md) · **Tiếng Việt**

Extension Chrome/Edge hiện phụ đề đã dịch ngay trên video bilibili.com. Mặc định dịch sang tiếng Việt, đổi được sang English, 日本語, 한국어… hoặc gõ tên ngôn ngữ bất kỳ.

- Video có sub của Bilibili (sub CC hoặc sub AI, sub AI cần đăng nhập): dịch luôn sub đó, không phải nghe.
- Video không có sub: tự tải trước phần âm thanh, đưa qua Whisper (Groq) để ra chữ, rồi LLM dịch. Extension luôn xử lý trước khoảng 90 giây so với chỗ đang xem, nên phụ đề khớp lời mà không bị trễ.

![Phụ đề đã dịch trên video Bilibili, góc trên phải là trạng thái, nút Dịch lại và ô chọn ngôn ngữ](docs/images/player-en.png)

**Hướng dẫn chi tiết cho người dùng** (cài đặt, lấy key, cấu hình khuyên dùng, xử lý sự cố, chi phí): [Tiếng Việt](docs/huong-dan.md) · [English](docs/guide.md).

## Cài đặt

1. `npm install`, sau đó `npm run build`.
2. Mở `chrome://extensions` (hoặc `edge://extensions`), bật **Developer mode**, bấm **Load unpacked** và chọn thư mục `dist/`.
3. Trang Cài đặt sẽ tự mở. Dán API key Groq vào đó (lấy miễn phí tại [console.groq.com](https://console.groq.com), không cần thẻ).
4. Mở một video Bilibili bất kỳ. Sau khoảng 2 giây phát, phụ đề đã dịch sẽ hiện.

Sửa code xong thì chạy lại `npm run build`, rồi bấm nút ↻ của extension trong trang extensions.

## Dùng

<img src="docs/images/popup.png" alt="Popup của extension" width="300"> <img src="docs/images/options.png" alt="Trang Cài đặt" width="420">

- **Popup** (bấm icon extension): bật/tắt toàn bộ, tắt riêng cho video đang xem, chọn **profile văn phong cho video này** (ở trang khác: chọn profile mặc định), và sửa luôn hướng dẫn văn phong: **Lưu** sửa profile đang chọn, **Lưu thành profile mới** tạo profile tùy chỉnh từ nội dung bạn gõ và dùng nó cho video này.
- **Cài đặt**:
  - API key, base URL. Dùng được mọi API theo chuẩn OpenAI.
  - Model dịch (mặc định `qwen/qwen3.8-27b`, dự phòng `openai/gpt-oss-20b`). Reasoning luôn để thấp nhất mà model cho phép: thử tắt hẳn trước, model nào bắt buộc thì lên `minimal`, `low`, rồi mới để mặc định.
  - Model nghe (mặc định `whisper-large-v3`, dự phòng `whisper-large-v3-turbo`). Hết quota model chính thì tự chuyển sang model dự phòng.
  - Ô model gợi ý danh sách model lấy từ `GET /models` của Base URL, vẫn gõ tên bất kỳ được.
  - Tùy chọn (mục Kết nối, phần thu gọn): **Base URL / API key riêng cho dịch và cho nghe**, ví dụ nghe bằng Whisper của Groq nhưng dịch bằng LLM của nhà cung cấp khác. Để trống thì dùng kết nối chung. Có Base URL riêng thì phải có key riêng, key chung không bị gửi sang đó.
  - Ngôn ngữ nói: tiếng Phổ thông, hoặc tự nhận diện.
  - **Dịch sang**: ngôn ngữ đích, mặc định Tiếng Việt. Chọn trong danh sách hoặc gõ tên ngôn ngữ bất kỳ. Bilibili có sẵn sub do người làm bằng đúng ngôn ngữ đó thì dùng thẳng, không dịch.
  - Hiển thị: song ngữ hoặc chỉ bản dịch, cỡ chữ.
  - **Profile văn phong**: mỗi profile có tên, hướng dẫn văn phong và **bảng thuật ngữ** (`UP主 = UP chủ`). Có sẵn Tự nhiên / Trẻ trung / Trang trọng / Game, thêm được profile mới, chọn một profile làm **mặc định** (★). Nút **Thử văn phong** để xem trước.
- Dịch có ngữ cảnh: mỗi lô khoảng 40 câu gửi kèm tiêu đề video, 10 câu đã dịch ngay trước và 6 câu gốc ngay sau (đánh số nối tiếp, chỉ để hiểu ý, không dịch), nên câu bị cắt ở cuối lô vẫn dịch trọn ý và xưng hô giữ nhất quán.
- Whisper hay gộp nhiều câu vào một đoạn dài 10–30 giây. Extension tách các đoạn đó thành từng dòng ngắn khoảng 16 chữ: ưu tiên ngắt ở dấu câu, khoảng trắng và trợ từ cuối câu (啊, 吧, 了…), chỉ cắt ở ranh giới từ, rồi chia mốc thời gian theo số chữ.
- Góc trên phải của player có **ô chọn ngôn ngữ**: chọn ngôn ngữ khác là video đang xem được dịch lại ngay, và ngôn ngữ đó thành mặc định.
- Góc trên phải của player có dòng trạng thái nhỏ: `Đang nghe…`, `Đang dịch…`, `Trước 45s`, `Hết quota nghe hôm nay`.
- Trang cài đặt và popup có tiếng Việt và English, đổi ở ô góc trên trang cài đặt (mặc định theo ngôn ngữ trình duyệt).
- Phụ đề đã dịch được lưu lại, nên mở lại video đã xem thì không tốn quota. Đổi văn phong thì extension dịch lại, nhưng không phải nghe lại (đổi về văn phong cũ thì dùng lại bản dịch cũ). Đổi model thì bản dịch cũ vẫn giữ; muốn làm lại video đang xem bằng model và văn phong hiện tại thì bấm nút **↻ Dịch lại** ở góc trên bên phải player (nghe lại và dịch lại).

## Chi phí (đo tháng 12/2026)

- **Nghe**: free tier của Groq có khoảng 28.800 giây âm thanh mỗi ngày, đủ cho khoảng 6 giờ video vì các đoạn gửi đi có phần trùng nhau ở chỗ nối. Trên OpenRouter, `openai/whisper-large-v3-turbo` tốn khoảng 0,02 USD mỗi giờ video, rẻ hơn khoảng 3 lần so với `openai/whisper-large-v3` mà chất lượng tương đương.
- **Dịch**: `meta/muse-ember-1.1:free` trên OpenRouter miễn phí. Các model trả phí rẻ tốn từ dưới 0,005 USD (`openai/gpt-oss-20b`) đến khoảng 0,05 USD (`google/gemini-3.1-flash-lite`) mỗi giờ video.
- Cấu hình khuyên dùng: nghe bằng Groq (miễn phí), dịch bằng OpenRouter. Xem [hướng dẫn](docs/huong-dan.md#3-chọn-cấu-hình).

## Phát triển

```bash
npm test             # unit test (Vitest)
npm run typecheck
npm run build
GROQ_API_KEY=... npm run smoke   # nạp dist/ vào Edge, mở video thật, đo thời gian ra câu dịch
npm run lab          # trang thử văn phong ở http://127.0.0.1:5174
```

**Trang thử văn phong** (`lab/`, không nằm trong bản build extension): dán link video, lấy câu gốc của vài phút đầu (sub tiếng Trung của Bilibili nếu có, cần SESSDATA cho sub AI; không thì nghe bằng Whisper), rồi bấm **Dịch** nhiều lần với văn phong, thuật ngữ hoặc model khác nhau để so các cột cạnh nhau, kèm thời gian ra câu đầu và mức reasoning. Trang dùng lại đúng code dịch của extension. Key lưu trong localStorage của trang. Dev server có proxy chỉ cho đi tới domain của Bilibili.

Smoke test dùng Microsoft Edge đã cài trên máy. Chromium của Playwright thiếu codec H.264/AAC nên không phát được video Bilibili, còn Chrome bản thường chặn `--load-extension`. Muốn dùng trình duyệt khác thì đặt `BLT_CHANNEL=chromium|chrome|msedge`.

Cấu trúc:

- `src/content/main-world.ts`: chạy trong ngữ cảnh trang, gọi API Bilibili và tải âm thanh.
- `src/content/session.ts`: điều phối từng video.
- `src/background/`: giữ API key, gọi Groq, lưu cache IndexedDB.
- `src/core/`: logic thuần, có unit test.

Thiết kế: `docs/superpowers/specs/`. Kế hoạch: `docs/superpowers/plans/`.
