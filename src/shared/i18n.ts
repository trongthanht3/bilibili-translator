/**
 * Ngôn ngữ giao diện (trang cài đặt, popup, chữ trên player). Lưu trong Settings.uiLang, mặc định English;
 * mỗi trang đọc settings rồi gọi setUiLang. Thêm ngôn ngữ: thêm một entry vào UI_LANGS và một bảng vào DICT;
 * key thiếu sẽ rơi về tiếng Anh.
 */
export const UI_LANGS = [
  { code: 'en', name: 'English' },
  { code: 'vi', name: 'Tiếng Việt' },
] as const
export type UiLang = (typeof UI_LANGS)[number]['code']

const en = {
  appName: 'Bilibili Subtitle Translator',
  settingsTitle: 'Settings',
  tagline: 'Translate Bilibili videos into Vietnamese or any language you choose, using the existing subtitles or by listening to the audio.',
  uiLang: 'Interface language',
  connection: 'Connection',
  show: 'Show',
  hide: 'Hide',
  apiKeyHint: 'Get one free at console.groq.com. The key is stored only in this browser.',
  baseUrl: 'Base URL (OpenAI-compatible)',
  ownConn: 'Separate connection for translating / listening (optional)',
  trBaseUrl: 'Translate: Base URL',
  trApiKey: 'Translate: API key',
  sttBaseUrl: 'Listen: Base URL',
  sttApiKey: 'Listen: API key',
  useAbove: 'Empty = use the one above',
  ownConnHint: "Example: listen with Groq's Whisper, translate with another LLM. A separate Base URL needs its own key: the key above is never sent there.",
  tr0: 'Translate (LLM): main',
  tr1: 'Translate (LLM): fallback',
  stt0: 'Listen (speech-to-text): main',
  stt1: 'Listen (speech-to-text): fallback',
  reload: 'Reload',
  spokenLang: 'Spoken language',
  mandarin: 'Mandarin',
  autoDetect: 'Auto-detect (Cantonese, Japanese…)',
  display: 'Display',
  targetLang: 'Translate to',
  targetLangHint: 'Pick from the list or type any language (for example: Italiano, Tagalog).',
  subStyle: 'Subtitles',
  bilingual: 'Bilingual',
  translationOnly: 'Translation only',
  fontSize: 'Font size (px)',
  profiles: 'Style profiles',
  add: '+ Add',
  delete: 'Delete',
  profilesHint: 'Each video uses the default profile, or the one you pick for it in the popup (click the extension icon). The popup can also edit style instructions and create new profiles.',
  profileName: 'Profile name',
  styleText: 'Style instructions',
  glossary: 'Glossary',
  glossaryHint: 'One pair per line:',
  glossaryFormat: 'source = translation',
  makeDefault: 'Make default',
  isDefault: '★ Default',
  testStyle: 'Try this style',
  saved: 'Saved',
  unnamed: 'Untitled',
  loadingModels: 'Loading model list…',
  modelsLoaded: '{tr} translation models and {stt} speech models available. Type to filter, clear the box to see all, or type any name.',
  modelsFailed: 'Could not load the model list ({err}). You can still type a model name.',
  translating: 'Translating…',
  error: 'Error: {err}',
  // popup
  noKey: 'No API key yet',
  enable: 'Translate',
  disableVideo: 'Off for this video',
  defaultStyle: 'Default style',
  videoStyle: 'Style for this video',
  stylePlaceholder: 'Write your own style instructions, e.g. funny, casual…',
  save: 'Save',
  saveAsNew: 'Save as new profile',
  openOptions: 'Settings and profiles',
  followDefault: 'Default ({name})',
  saveHint: '“Save” edits profile “{name}” (used by every video that uses it).',
  customProfile: 'Custom {n}',
  // player
  preparing: 'Preparing…',
  listening: 'Listening…',
  ahead: '{s}s ahead',
  sttQuota: 'Speech-to-text quota used up for today',
  trQuota: 'Translation quota used up, retrying later',
  taskStt: 'Speech-to-text',
  taskTr: 'Translation',
  errKey: '{task}: API key rejected (HTTP {status}). Check the key in Settings.',
  errCredit: '{task}: out of credits at the provider (HTTP 402)',
  errDenied: '{task}: this key is not allowed to use {model} (HTTP 403)',
  errModel: '{task}: model {model} is no longer available. Pick another model in Settings.',
  errServer: '{task}: provider error (HTTP {status}), retrying',
  sttError: 'Speech-to-text error: {err}',
  trError: 'Translation error: {err}',
  trTimeout: 'Translation error: timed out',
  redo: '↻ Re-translate',
  redoTitle: "Drop this video's saved subtitles, then transcribe and translate it again with the current model and style",
  subLang: 'Subtitle language',
}
type Key = keyof typeof en

const vi: Partial<Record<Key, string>> = {
  appName: 'Bilibili Dịch Phụ Đề',
  settingsTitle: 'Cài đặt',
  tagline: 'Dịch video Bilibili sang tiếng Việt hoặc ngôn ngữ bạn chọn, bằng sub có sẵn hoặc bằng cách nghe âm thanh.',
  uiLang: 'Ngôn ngữ giao diện',
  connection: 'Kết nối',
  show: 'Hiện',
  hide: 'Ẩn',
  apiKeyHint: 'Lấy miễn phí tại console.groq.com. Key chỉ lưu trong trình duyệt này.',
  baseUrl: 'Base URL (chuẩn OpenAI)',
  ownConn: 'Kết nối riêng cho dịch / nghe (tùy chọn)',
  trBaseUrl: 'Dịch: Base URL',
  trApiKey: 'Dịch: API key',
  sttBaseUrl: 'Nghe: Base URL',
  sttApiKey: 'Nghe: API key',
  useAbove: 'Trống = dùng ở trên',
  ownConnHint: 'Ví dụ nghe bằng Whisper của Groq, dịch bằng LLM khác. Có Base URL riêng thì phải nhập key riêng: key ở trên không bao giờ bị gửi sang đó.',
  tr0: 'Dịch (LLM): chính',
  tr1: 'Dịch (LLM): dự phòng',
  stt0: 'Nghe (speech-to-text): chính',
  stt1: 'Nghe (speech-to-text): dự phòng',
  reload: 'Tải lại',
  spokenLang: 'Ngôn ngữ nói',
  mandarin: 'Tiếng Phổ thông',
  autoDetect: 'Tự nhận diện (tiếng Quảng, tiếng Nhật…)',
  display: 'Hiển thị',
  targetLang: 'Dịch sang',
  targetLangHint: 'Chọn trong danh sách hoặc gõ tên ngôn ngữ bất kỳ (ví dụ: Italiano, Tagalog).',
  subStyle: 'Kiểu phụ đề',
  bilingual: 'Song ngữ',
  translationOnly: 'Chỉ bản dịch',
  fontSize: 'Cỡ chữ (px)',
  profiles: 'Profile văn phong',
  add: '+ Thêm',
  delete: 'Xóa',
  profilesHint: 'Mỗi video dùng profile mặc định, hoặc profile bạn chọn riêng trong popup (bấm icon extension). Popup cũng sửa được hướng dẫn văn phong và tạo profile mới.',
  profileName: 'Tên profile',
  styleText: 'Hướng dẫn văn phong',
  glossary: 'Bảng thuật ngữ',
  glossaryHint: 'Mỗi dòng một cặp',
  glossaryFormat: 'gốc = dịch',
  makeDefault: 'Đặt làm mặc định',
  isDefault: '★ Đang là mặc định',
  testStyle: 'Thử văn phong',
  saved: 'Đã lưu',
  unnamed: 'Không tên',
  loadingModels: 'Đang tải danh sách model…',
  modelsLoaded: 'Có {tr} model dịch, {stt} model nghe để chọn. Gõ vài chữ để lọc, xóa trống ô để xem hết, hoặc gõ tên bất kỳ.',
  modelsFailed: 'Không tải được danh sách model ({err}). Vẫn gõ tên model được.',
  translating: 'Đang dịch…',
  error: 'Lỗi: {err}',
  noKey: 'Chưa có API key',
  enable: 'Bật dịch',
  disableVideo: 'Tắt cho video này',
  defaultStyle: 'Văn phong mặc định',
  videoStyle: 'Văn phong cho video này',
  stylePlaceholder: 'Tự viết hướng dẫn văn phong, ví dụ: hài hước, xưng mày/tao…',
  save: 'Lưu',
  saveAsNew: 'Lưu thành profile mới',
  openOptions: 'Cài đặt và quản lý profile',
  followDefault: 'Theo mặc định ({name})',
  saveHint: '“Lưu” sửa profile “{name}” (mọi video dùng nó).',
  customProfile: 'Tùy chỉnh {n}',
  preparing: 'Đang chuẩn bị…',
  listening: 'Đang nghe…',
  ahead: 'Trước {s}s',
  sttQuota: 'Hết quota nghe hôm nay',
  trQuota: 'Hết quota dịch, thử lại sau',
  taskStt: 'Nghe',
  taskTr: 'Dịch',
  errKey: '{task}: API key bị từ chối (HTTP {status}). Kiểm tra key trong Cài đặt.',
  errCredit: '{task}: tài khoản nhà cung cấp hết tiền (HTTP 402)',
  errDenied: '{task}: key này không được dùng {model} (HTTP 403)',
  errModel: '{task}: model {model} không còn dùng được. Chọn model khác trong Cài đặt.',
  errServer: '{task}: nhà cung cấp đang lỗi (HTTP {status}), đang thử lại',
  sttError: 'Lỗi nghe: {err}',
  trError: 'Lỗi dịch: {err}',
  trTimeout: 'Lỗi dịch: quá thời gian',
  redo: '↻ Dịch lại',
  redoTitle: 'Bỏ phụ đề đã lưu của video này, nghe và dịch lại bằng model, văn phong hiện tại',
  subLang: 'Ngôn ngữ phụ đề',
}

const DICT: Record<UiLang, Partial<Record<Key, string>>> = { en, vi }
const isUiLang = (v: unknown): v is UiLang => UI_LANGS.some((l) => l.code === v)
let current: UiLang = 'en'

export const uiLang = (): UiLang => current

/** Mã lạ hoặc thiếu thì về English. */
export function setUiLang(code: string | undefined) {
  current = isUiLang(code) ? code : 'en'
}

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  const s = DICT[current][key] ?? en[key]
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
}

/** Điền chữ vào các phần tử có data-i18n (textContent) và data-i18n-ph (placeholder). */
export function applyI18n(root: ParentNode = document) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as Key)
  for (const el of root.querySelectorAll<HTMLInputElement>('[data-i18n-ph]')) el.placeholder = t(el.dataset.i18nPh as Key)
  document.documentElement.lang = current
}
