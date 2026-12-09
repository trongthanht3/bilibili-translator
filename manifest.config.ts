import { defineManifest } from '@crxjs/vite-plugin'

// Bilibili có thể chuyển hướng sang /en/video/… theo ngôn ngữ trình duyệt.
const VIDEO_PAGES = ['https://www.bilibili.com/video/*', 'https://www.bilibili.com/en/video/*']

export default defineManifest({
  manifest_version: 3,
  name: 'Bilibili Dịch Phụ Đề',
  version: '0.1.0',
  description: 'Dịch video Bilibili sang tiếng Việt: dùng sub của Bilibili hoặc tự nghe âm thanh.',
  permissions: ['storage', 'activeTab'],
  host_permissions: ['https://api.groq.com/*'],
  background: { service_worker: 'src/background/service-worker.ts', type: 'module' },
  content_scripts: [
    { matches: VIDEO_PAGES, js: ['src/content/main.iife.ts'], run_at: 'document_start', world: 'MAIN' },
    { matches: VIDEO_PAGES, js: ['src/content/isolated.iife.ts'], run_at: 'document_start' },
  ],
  action: { default_popup: 'src/popup/popup.html' },
  options_page: 'src/options/options.html',
})
