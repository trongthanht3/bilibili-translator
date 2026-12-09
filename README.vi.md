# Bilibili Dịch Phụ Đề

[English](README.md) · **Tiếng Việt**

Extension Chrome/Edge hiện phụ đề tiếng Việt ngay trên video bilibili.com.

- Video có sub của Bilibili (sub CC hoặc sub AI, sub AI cần đăng nhập): dịch luôn sub đó, không phải nghe.
- Video không có sub: tự tải trước phần âm thanh, đưa qua Whisper (Groq) để ra chữ, rồi LLM dịch. Extension luôn xử lý trước khoảng 90 giây so với chỗ đang xem, nên phụ đề khớp lời mà không bị trễ.

## Cài đặt

1. `npm install`, sau đó `npm run build`.
2. Mở `chrome://extensions` (hoặc `edge://extensions`), bật **Developer mode**, bấm **Load unpacked** và chọn thư mục `dist/`.
3. Trang Cài đặt sẽ tự mở. Dán API key Groq vào đó (lấy miễn phí tại [console.groq.com](https://console.groq.com), không cần thẻ).
4. Mở một video Bilibili bất kỳ. Sau khoảng 2 giây phát, phụ đề tiếng Việt sẽ hiện.

Sửa code xong thì chạy lại `npm run build`, rồi bấm nút ↻ của extension trong trang extensions.

## Dùng

- **Popup** (bấm icon extension): bật/tắt toàn bộ, tắt riêng cho video đang xem, và chọn **profile văn phong cho video này**.
- **Cài đặt**:
  - API key, base URL. Dùng được mọi API theo chuẩn OpenAI.
  - Model dịch (mặc định `qwen/qwen3.8-27b`, dự phòng `openai/gpt-oss-20b`).
  - Model nghe (mặc định `whisper-large-v3`, dự phòng `whisper-large-v3-turbo`). Hết quota model chính thì tự chuyển sang model dự phòng.
  - Ngôn ngữ nói: tiếng Phổ thông, hoặc tự nhận diện.
  - Hiển thị: song ngữ hoặc chỉ tiếng Việt, cỡ chữ.
  - **Profile văn phong**: mỗi profile có tên, hướng dẫn văn phong và **bảng thuật ngữ** (`UP主 = UP chủ`). Có sẵn Tự nhiên / Trẻ trung / Trang trọng / Game, thêm được profile mới, chọn một profile làm **mặc định** (★). Nút **Thử văn phong** để xem trước.
- Góc trên phải của player có dòng trạng thái nhỏ: `Đang nghe…`, `Đang dịch…`, `Trước 45s`, `Hết quota nghe hôm nay`.
- Phụ đề đã dịch được lưu lại, nên mở lại video đã xem thì không tốn quota. Đổi văn phong thì extension dịch lại, nhưng không phải nghe lại.

## Gói miễn phí Groq (tham khảo)

Whisper khoảng 28.800 giây âm thanh/ngày (≈ 8 giờ video). Model dịch khoảng 200k token/ngày cho mỗi model. Xem số liệu chính xác ở trang Limits trong console của Groq.

## Phát triển

```bash
npm test             # unit test (Vitest)
npm run typecheck
npm run build
GROQ_API_KEY=... npm run smoke   # nạp dist/ vào Edge, mở video thật, đo thời gian ra câu dịch
```

Smoke test dùng Microsoft Edge đã cài trên máy. Chromium của Playwright thiếu codec H.264/AAC nên không phát được video Bilibili, còn Chrome bản thường chặn `--load-extension`. Muốn dùng trình duyệt khác thì đặt `BLT_CHANNEL=chromium|chrome|msedge`.

Cấu trúc:

- `src/content/main-world.ts`: chạy trong ngữ cảnh trang, gọi API Bilibili và tải âm thanh.
- `src/content/session.ts`: điều phối từng video.
- `src/background/`: giữ API key, gọi Groq, lưu cache IndexedDB.
- `src/core/`: logic thuần, có unit test.

Thiết kế: `docs/superpowers/specs/`. Kế hoạch: `docs/superpowers/plans/`.
