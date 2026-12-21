# Hướng dẫn sử dụng Bilibili Dịch Phụ Đề

**Tiếng Việt** · [English](guide.md)

Extension cho Chrome/Edge, hiện phụ đề đã dịch ngay trên video bilibili.com, kể cả video không có phụ đề. Mặc định dịch sang tiếng Việt, đổi được sang English, 日本語, 한국어… hoặc ngôn ngữ bất kỳ.

- Video có phụ đề của Bilibili (CC hoặc AI): extension dịch luôn phụ đề đó. Nếu có sẵn phụ đề bằng đúng ngôn ngữ bạn chọn thì dùng thẳng, không cần dịch.
- Video không có phụ đề: extension tải trước phần âm thanh, nhận dạng giọng nói (speech-to-text, gọi tắt là "nghe") rồi dịch bằng LLM. Nó luôn chạy trước chỗ bạn đang xem khoảng 90 giây.

Mục lục:

1. [Cài đặt](#1-cài-đặt)
2. [Lấy API key](#2-lấy-api-key)
3. [Chọn cấu hình](#3-chọn-cấu-hình)
4. [Xem video](#4-xem-video)
5. [Văn phong và thuật ngữ](#5-văn-phong-và-thuật-ngữ)
6. [Dịch lại một video](#6-dịch-lại-một-video)
7. [Xử lý sự cố](#7-xử-lý-sự-cố)
8. [Chi phí](#8-chi-phí)
9. [Quyền riêng tư](#9-quyền-riêng-tư)

## 1. Cài đặt

Cách dễ nhất: cài từ **[Chrome Web Store](https://chromewebstore.google.com/detail/bilibili-subtitle-transla/ahbnogcjgdoeeehnogihlbojfkkgmigp)** rồi bấm **Thêm vào Chrome**. Extension tự cập nhật. Edge cũng cài được từ trang này. Sau đó làm tiếp bước 2.

Hoặc tải file zip ở [bản release mới nhất trên GitHub](https://github.com/trongthanht3/bilibili-translator/releases/latest), giải nén, rồi nạp thư mục vừa giải nén theo các bước 1–3 bên dưới.

Muốn tự build thì máy cần có [Node.js](https://nodejs.org) 20 trở lên.

```bash
git clone https://github.com/trongthanht3/bilibili-translator.git
cd bilibili-translator
npm install
npm run build
```

Sau đó nạp vào trình duyệt:

1. Mở `chrome://extensions` (Edge: `edge://extensions`).
2. Bật **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên.
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục `dist/` vừa build.
4. Trang cài đặt của extension tự mở, giao diện mặc định là tiếng Anh. Chọn **Tiếng Việt** ở ô góc trên bên phải để chuyển trang cài đặt, popup và chữ trên player sang tiếng Việt. Hướng dẫn này dùng tên các mục bằng tiếng Việt. Làm tiếp bước 2.

Nên ghim icon extension lên thanh công cụ (biểu tượng mảnh ghép → ghim) để mở popup nhanh.

**Cập nhật bản mới** (chỉ khi tự build; bản trên store tự cập nhật): chạy `git pull`, `npm install`, `npm run build`, rồi bấm nút ↻ (Reload) của extension trong trang `chrome://extensions`.

## 2. Lấy API key

Extension không có máy chủ riêng. Nó gọi thẳng tới nhà cung cấp AI bằng key của bạn. Key chỉ lưu trong máy, trang web Bilibili không đọc được.

**Groq (miễn phí, khuyên dùng cho phần nghe):**

1. Vào [console.groq.com/keys](https://console.groq.com/keys) và đăng nhập bằng Google hoặc GitHub. Không cần thẻ.
2. Bấm **Create API Key**, đặt tên tùy ý rồi copy key (dạng `gsk_...`).
3. Dán vào ô **API key** trong mục **Kết nối** ở trang Cài đặt.

**OpenRouter (tùy chọn, nhiều model dịch tốt, có model miễn phí):**

1. Vào [openrouter.ai/keys](https://openrouter.ai/keys), đăng nhập và tạo key (dạng `sk-or-v1-...`).
2. Model có đuôi `:free` thì không mất tiền. Muốn dùng model trả phí thì nạp vài USD vào tài khoản. Với extension này, vài USD dùng được rất lâu (xem [Chi phí](#8-chi-phí)).

## 3. Chọn cấu hình

<img src="images/options-vi.png" alt="Trang Cài đặt" width="560">

Mọi cài đặt đều tự lưu. Trong **Cài đặt**, mục **Kết nối** là kết nối chung. Phần thu gọn **Kết nối riêng cho dịch / nghe (tùy chọn)** cho phép dùng nhà cung cấp khác cho từng việc. Các ô model gợi ý danh sách model lấy từ nhà cung cấp, và bạn vẫn gõ tên bất kỳ được.

### Cách A: chỉ dùng Groq (miễn phí hoàn toàn)

Đây là cấu hình mặc định. Bạn chỉ cần dán key Groq.

| Ô | Giá trị |
|---|---|
| Base URL | `https://api.groq.com/openai/v1` |
| API key | key Groq |
| Dịch: chính / dự phòng | `qwen/qwen3.8-27b` / `openai/gpt-oss-20b` |
| Nghe: chính / dự phòng | `whisper-large-v3` / `whisper-large-v3-turbo` |

Free tier của Groq nghe được khoảng 6 giờ video mỗi ngày. Model dịch của Groq có giới hạn token theo ngày, nên xem nhiều có thể gặp "Hết quota dịch".

### Cách B: Groq để nghe, OpenRouter để dịch (khuyên dùng)

Phần nghe vẫn miễn phí trên Groq. Phần dịch dùng model mới, văn phong tốt hơn trên OpenRouter.

1. Mục **Kết nối**: Base URL `https://api.groq.com/openai/v1` và key Groq.
2. Mở **Kết nối riêng cho dịch / nghe**, điền:
   - **Dịch: Base URL**: `https://openrouter.ai/api/v1`
   - **Dịch: API key**: key OpenRouter
3. Mục **Model**, phần dịch, chọn một trong các model sau:
   - `meta/muse-ember-1.1:free`: miễn phí, nhanh, đủ tốt.
   - `google/gemini-3.1-flash-lite`: rất nhanh, khoảng 0,01–0,05 USD mỗi giờ video.
   - `qwen/qwen3.8-flash`: rẻ, hiểu tiếng Trung tốt.
   - Dự phòng: `openai/gpt-oss-20b`. Model này rẻ nhưng hay dịch tên riêng sang tiếng Anh.

Key Groq không bao giờ bị gửi sang OpenRouter và ngược lại.

### Cách C: chỉ dùng OpenRouter

| Ô | Giá trị |
|---|---|
| Base URL | `https://openrouter.ai/api/v1` |
| API key | key OpenRouter |
| Nghe: chính | `openai/whisper-large-v3-turbo` (rẻ hơn khoảng 3 lần so với `openai/whisper-large-v3`, chất lượng tương đương) |
| Dịch | như Cách B |

Cách này tốn khoảng 0,02–0,05 USD tiền nghe cho mỗi giờ video.

### Các ô khác

- **Dịch sang**: ngôn ngữ đích, mặc định Tiếng Việt. Chọn trong danh sách (English, Bahasa Indonesia, ไทย, 日本語, 한국어, Español, Português, Français, Deutsch, Русский) hoặc gõ tên ngôn ngữ bất kỳ, ví dụ `Italiano`, `Tagalog`. Các profile văn phong có sẵn viết cho tiếng Việt; dịch sang ngôn ngữ khác thì nên sửa hướng dẫn văn phong cho hợp (xem [mục 5](#5-văn-phong-và-thuật-ngữ)).
- **Nguồn phụ đề**:
  - **Phụ đề Bilibili (cả AI)** (mặc định): phụ đề sẵn có của video, kể cả phụ đề AI của Bilibili (phải đăng nhập bilibili.com mới có). Miễn phí, nhưng sub AI là Bilibili nghe giọng nên chép cả lời bài hát và chạy theo giọng nói chứ không theo chữ trên hình. Video không có phụ đề Bilibili thì chuyển sang nghe giọng nói.
  - **Nghe giọng nói**: Whisper nghe âm thanh, kể cả khi video có phụ đề Bilibili. Dùng được với mọi video.
  - **Đọc phụ đề trên hình (OCR)**: nhiều video Bilibili có sẵn phụ đề tiếng Trung in trên hình, đúng chữ hơn Whisper nghe (Whisper hay nghe nhầm chữ đồng âm và gộp lời nhiều người vào một dòng). Với mỗi đoạn, extension tải luồng hình độ phân giải thấp (360p) thay cho âm thanh, cắt dải dưới của 2 khung hình mỗi giây, xếp thành ảnh có đánh số rồi nhờ một model qua kết nối dịch đọc. Video không có phụ đề trên hình thì sẽ không có phụ đề, khi đó chuyển về nghe giọng nói. Khoảng 0,05 USD mỗi giờ, cộng thêm khoảng 200 MB tải video mỗi giờ.
  - Đổi được ngay trên player hoặc trong popup. Mỗi nguồn có bản chép lưu riêng, nên đổi qua đổi lại không phải làm lại.
- **Model đọc phụ đề trên hình**: phải nhận được ảnh và đọc tốt chữ Trung. Mặc định `bytedance-seed/seed-2.0-mini` trên OpenRouter.
- **Ngôn ngữ nói**: để "Tiếng Phổ thông". Chỉ chọn "Tự nhận diện" khi video nói tiếng Quảng, tiếng Nhật…
- **Kiểu phụ đề**: song ngữ (bản dịch kèm câu gốc) hoặc chỉ bản dịch.
- **Cỡ chữ**: tính bằng px.
- **Nền mờ sau phụ đề**: một khung tối, làm mờ, có khoảng đệm sau phụ đề. Dễ đọc hơn trên cảnh sáng, và che được phụ đề in sẵn của video nếu bạn kéo phụ đề của mình đè lên. Thanh **Độ mờ của nền** chỉnh mức làm mờ hình phía sau khung (từ không mờ tới rất mờ).
- **Khóa vị trí phụ đề**: khi chưa khóa, kéo phụ đề tới chỗ nào trên player cũng được; double-click vào phụ đề để đưa về chỗ mặc định (hoặc bấm **Đặt lại vị trí**). Đã khóa thì click xuyên qua phụ đề xuống player. Nút khóa này cũng có ngay trên player.
- **Ngôn ngữ giao diện**: ô ở góc trên bên phải trang cài đặt, mặc định English. Đổi ở đây thì trang cài đặt, popup và chữ trên player đổi theo.

Extension luôn tắt hoặc giảm reasoning của model xuống mức thấp nhất mà model cho phép, để phụ đề ra nhanh. Bạn không cần chỉnh gì.

### Tính năng nâng cao (tùy chọn)

<img src="images/advanced-vi.png" alt="Tính năng nâng cao" width="560">

Mặc định tắt, bật riêng từng cái ở cuối trang cài đặt.

- **Bối cảnh video**: khi mở video, extension gửi 6 khung hình xem trước (ảnh nhỏ Bilibili hiện trên thanh tua) và tiêu đề cho một model. Model mô tả ai xuất hiện (giới tính, ngoại hình, tên nếu nhận ra) và bối cảnh, rồi mô tả này đi kèm mọi lô dịch của video đó. Mỗi video gọi một lần, khoảng 0,002 USD, có lưu lại.
- **Nhận diện người nói**: một model nghe từng đoạn âm thanh và gắn cho mỗi dòng ai nói với ai, ví dụ `C2 (female) → C1 (male)`, để model dịch chọn xưng hô hợp với giới tính hai người. Whisper hay gộp lời nhiều người vào một đoạn, nên chỉ nhìn chữ thì không biết ai đang nói. Khoảng 0,02 USD mỗi giờ. Mỗi đoạn lâu thêm 8–15 giây nên phụ đề đầu tiên của video ra chậm hơn. Chỉ dùng cho video không có phụ đề Bilibili.
- **Model cho tính năng nâng cao**: phải nhận được ảnh và âm thanh. Model chạy qua kết nối dịch, nên kết nối này cần là OpenRouter hoặc nhà cung cấp khác có model như vậy. Mặc định `meta/muse-ember-1.1`; `google/gemini-3.1-flash-lite` cũng dùng được.

Gọi lỗi thì extension bỏ qua tính năng đó cho video hoặc đoạn đó và vẫn dịch như thường. Bật hay tắt một tính năng thì video có bộ bản dịch lưu riêng, tiện so sánh.

## 4. Xem video

Mở video bất kỳ dạng `bilibili.com/video/BV...`. Đường dẫn có `/vi/video/` hay `/en/video/` cũng chạy được. Sau khoảng 2 giây phát, phụ đề đã dịch hiện ở cuối khung video.

- Lúc mới mở, phụ đề cần vài giây mới có. Khi tua tới đoạn chưa xử lý, phụ đề cần 1–5 giây.
- Câu chưa dịch kịp thì tạm hiện câu gốc tiếng Trung, dịch xong sẽ tự thay.
- Extension không bao giờ tự dừng video. Nó chỉ bắt đầu xử lý khi tab đang hiện và video đã thực sự phát khoảng 2 giây, nên mở tab nền không tốn quota.

![Phụ đề đã dịch trên video Bilibili](images/player-vi.png)

Góc trên bên phải của player có năm thứ: dòng trạng thái, nút **↻ Dịch lại** (xem [mục 6](#6-dịch-lại-một-video)), **nguồn phụ đề** (Bilibili, Nghe hoặc OCR, xem [Các ô khác](#các-ô-khác)), **ô chọn ngôn ngữ** và **nút khóa** vị trí phụ đề. Khi chưa khóa, kéo phụ đề để đổi chỗ (ví dụ đè lên phụ đề gốc của video, kết hợp với nền mờ); double-click vào phụ đề để đưa về chỗ cũ. Chọn ngôn ngữ khác ở đây là video đang xem được dịch lại ngay mà không phải nghe lại, và ngôn ngữ đó được lưu làm ngôn ngữ mặc định. Ngôn ngữ bạn tự gõ trong Cài đặt cũng hiện trong danh sách này.

**Dòng trạng thái**:

| Trạng thái | Ý nghĩa |
|---|---|
| `Đang chuẩn bị…` | Đang lấy thông tin video và phụ đề có sẵn |
| `Đang nghe…` | Đang gửi âm thanh đi nhận dạng giọng nói |
| `Đang đọc chữ trên hình…` | Đang đọc phụ đề in trên hình (nguồn OCR) |
| `Đang dịch…` | Đang dịch |
| `Trước 45s` | Đã có phụ đề trước chỗ đang xem 45 giây, mọi thứ ổn |
| `Hết quota nghe hôm nay` | Hết hạn mức nghe của nhà cung cấp (xem [Xử lý sự cố](#7-xử-lý-sự-cố)) |
| `Hết quota dịch, thử lại sau` | Model dịch đang bị giới hạn; extension tự thử lại sau 1 phút |
| `Dịch: …` / `Nghe: …` | Lỗi ở phần đó; câu báo nói rõ lỗi gì (xem [Xử lý sự cố](#7-xử-lý-sự-cố)) |

**Popup** (bấm icon extension):

<img src="images/popup-vi.png" alt="Popup của extension" width="300">


- **Bật dịch**: bật/tắt toàn bộ extension.
- **Tắt cho video này**: chỉ tắt ở video đang xem.
- **Nguồn phụ đề**: phụ đề Bilibili, nghe giọng nói hoặc đọc phụ đề trên hình (OCR), xem [Các ô khác](#các-ô-khác).
- **Văn phong cho video này**: chọn profile văn phong riêng cho video. Để "Theo mặc định" thì dùng profile mặc định. Ở trang khác, ô này chọn profile mặc định.
- Ô chữ bên dưới là hướng dẫn văn phong của profile đang chọn, sửa được ngay tại đây:
  - **Lưu**: ghi đè profile đang chọn.
  - **Lưu thành profile mới**: tạo profile mới từ nội dung bạn gõ và dùng nó cho video này.
- **Cài đặt và quản lý profile**: mở trang Cài đặt.

## 5. Văn phong và thuật ngữ

Mỗi **profile văn phong** gồm tên, hướng dẫn văn phong và bảng thuật ngữ. Có sẵn bốn profile: Tự nhiên, Trẻ trung, Trang trọng, Game. Thêm hoặc sửa profile ở mục **Profile văn phong** trong Cài đặt, và bấm **Đặt làm mặc định** để chọn profile dùng cho mọi video.

**Hướng dẫn văn phong** là vài câu mô tả cách dịch, viết như dặn một người dịch. Ví dụ:

> Dịch kiểu streamer game Việt, xưng tao/mày giữa đồng đội, giữ nguyên tên súng, tên map và thuật ngữ game (loot, rush, camp).

Hướng dẫn văn phong viết bằng tiếng gì cũng được; bản dịch luôn ra đúng ngôn ngữ đã chọn ở ô **Dịch sang**. Ví dụ khi dịch sang tiếng Anh:

> Casual gamer talk, keep weapon and map names in English as players call them.

**Bảng thuật ngữ** viết mỗi dòng một cặp `gốc = dịch`. Bảng này dùng để giữ tên riêng nhất quán và sửa lỗi nghe sai đồng âm:

```
UP主 = UP chủ
三角洲行动 = Delta Force
威龙 = Uy Long
红狼 = Hồng Lang
```

Nút **Thử văn phong** dịch thử một câu mẫu để xem kết quả ngay.

Extension dịch theo lô khoảng 40 câu. Mỗi lô gửi kèm tiêu đề video, 10 câu đã dịch ngay trước và 6 câu gốc ngay sau, để giữ xưng hô và ý câu liền mạch.

## 6. Dịch lại một video

Phụ đề của video đã xem được lưu trong máy, nên mở lại không tốn quota.

- **Đổi văn phong hoặc ngôn ngữ đích**: video tự dịch lại mà không phải nghe lại. Đổi về như cũ thì dùng lại bản dịch cũ.
- **Đổi model**: bản dịch cũ vẫn được giữ. Muốn làm lại thì bấm nút **↻ Dịch lại** ở góc trên bên phải của player. Nút này xóa phụ đề đã lưu của video đó rồi nghe và dịch lại bằng model và văn phong hiện tại.

Mỗi lần bấm ↻ sẽ tốn lại quota nghe của video đó.

## 7. Xử lý sự cố

**Thấy phụ đề tiếng Anh hoặc tiếng Trung hiện trước.**
Đó là phụ đề CC/AI của chính trình phát Bilibili, không phải của extension. Bấm nút phụ đề (CC) trên thanh điều khiển của Bilibili và chọn tắt.

**Không thấy phụ đề nào.**
Kiểm tra lần lượt:

- Popup đang bật dịch, và video này không bị tắt riêng.
- Đã có API key: popup sẽ báo "Chưa có API key" nếu thiếu.
- Video thực sự đang phát và tab đang hiện.
- Đây là trang `/video/`. Bangumi (phim bộ) và livestream chưa được hỗ trợ.

Nếu vẫn không được, tải lại trang.

**Phụ đề lệch thời gian, hiện sớm hoặc muộn.**
Mốc thời gian do model nghe trả về. Với video ồn (game, nhạc nền to), lệch 1–2 giây là bình thường. Extension đã tách các đoạn dài thành từng câu ngắn. Nếu video được xử lý bằng bản extension cũ, bấm **↻ Dịch lại** để làm lại theo cách tách mới.

**`Hết quota nghe hôm nay`.**
Free tier của Groq có giới hạn khoảng 8 giờ âm thanh mỗi ngày. Bạn có thể đợi sang ngày, hoặc chuyển phần nghe sang OpenRouter với `openai/whisper-large-v3-turbo` (xem [Cách C](#cách-c-chỉ-dùng-openrouter)).

**`Hết quota dịch, thử lại sau`.**
Model dịch bị giới hạn tốc độ. Extension tự đổi sang model dự phòng và thử lại. Nếu gặp thường xuyên, chuyển phần dịch sang OpenRouter (xem [Cách B](#cách-b-groq-để-nghe-openrouter-để-dịch-khuyên-dùng)). Model `:free` của OpenRouter cũng có lúc quá tải; khi đó đặt một model trả phí rẻ làm dự phòng.

**Các thông báo lỗi trên player.** Mỗi câu bắt đầu bằng phần bị lỗi, `Dịch:` hoặc `Nghe:`, để biết cần kiểm tra kết nối và model nào.

| Thông báo | Cách xử lý |
|---|---|
| `API key bị từ chối (HTTP 401)` | Key sai hoặc đã bị thu hồi. Dán key mới trong Cài đặt. |
| `tài khoản nhà cung cấp hết tiền (HTTP 402)` | Nạp thêm tiền ở nhà cung cấp, hoặc đổi sang model miễn phí. |
| `key này không được dùng <model> (HTTP 403)` | Tài khoản không được dùng model đó. Chọn model khác. |
| `model <model> không còn dùng được` | Nhà cung cấp đã gỡ model, hoặc gõ sai tên. Chọn model trong danh sách gợi ý ở Cài đặt. |
| `nhà cung cấp đang lỗi (HTTP 5xx), đang thử lại` | Lỗi phía nhà cung cấp. Extension tự thử lại. |

Nếu model chính không còn, extension tự chuyển sang model dự phòng và không báo gì. Thông báo chỉ hiện khi không còn model nào dùng được.

**Video có phụ đề AI nhưng extension vẫn phải nghe.**
Phụ đề AI của Bilibili chỉ hiện khi bạn đã đăng nhập bilibili.com. Đăng nhập rồi tải lại trang. Kiểm tra thêm nguồn phụ đề đang là **Bilibili**: nguồn Nghe và OCR không bao giờ dùng phụ đề Bilibili.

**Tên nhân vật bị dịch lung tung hoặc mỗi chỗ một kiểu.**
Thêm các tên đó vào **Bảng thuật ngữ** của profile đang dùng, rồi bấm **↻ Dịch lại**.

## 8. Chi phí

Số liệu đo thực tế vào tháng 12/2026. Giá của nhà cung cấp có thể thay đổi.

| Phần | Lựa chọn | Mỗi giờ video |
|---|---|---|
| Nghe | Groq free tier | 0 USD (khoảng 6 giờ video mỗi ngày) |
| Nghe | OpenRouter `openai/whisper-large-v3-turbo` | khoảng 0,02 USD |
| Nghe | OpenRouter `openai/whisper-large-v3` | khoảng 0,05 USD |
| Dịch | OpenRouter `meta/muse-ember-1.1:free` | 0 USD |
| Dịch | OpenRouter `openai/gpt-oss-20b` | dưới 0,005 USD |
| Dịch | OpenRouter `qwen/qwen3.8-flash` | 0,005–0,016 USD |
| Dịch | OpenRouter `google/gemini-3.1-flash-lite` | 0,014–0,046 USD |
| Dịch | OpenRouter `deepseek/deepseek-v4.1-flash-1214` | khoảng 0,007 USD |
| Đọc phụ đề trên hình (nguồn OCR) | OpenRouter `bytedance-seed/seed-2.0-mini` | khoảng 0,05 USD |
| Bối cảnh video (nâng cao) | OpenRouter `meta/muse-ember-1.1` | khoảng 0,002 USD mỗi video |
| Nhận diện người nói (nâng cao) | OpenRouter `meta/muse-ember-1.1` | khoảng 0,02 USD |

Video có sẵn phụ đề Bilibili thì không tốn tiền nghe.

## 9. Quyền riêng tư

- Extension chỉ chạy trên trang video Bilibili, và chỉ gửi dữ liệu tới Bilibili cùng các nhà cung cấp AI bạn đã cấu hình.
- Đoạn âm thanh và chữ phụ đề được gửi tới nhà cung cấp đó để nghe và dịch. Ngoài ra không thu thập gì, không có analytics.
- API key và phụ đề đã dịch chỉ lưu trong trình duyệt của bạn. Các video cũ nhất tự bị xóa khỏi bộ nhớ đệm.
