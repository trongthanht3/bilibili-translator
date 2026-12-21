import { defineManifest } from '@crxjs/vite-plugin'
import { VIDEO_PAGES } from './src/shared/pages.ts'
import pkg from './package.json'

export default defineManifest({
  manifest_version: 3,
  name: 'Bilibili Subtitle Translator',
  version: pkg.version, // release: bump package.json, then push tag v<version>

  description: 'Translated subtitles for Bilibili videos, from Bilibili subtitles, by listening to the audio, or by reading on-screen text.',
  icons: { 16: 'icons/icon16.png', 32: 'icons/icon32.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' },
  permissions: ['storage', 'activeTab'],
  host_permissions: ['https://api.groq.com/*'],
  background: { service_worker: 'src/background/service-worker.ts', type: 'module' },
  content_scripts: [
    { matches: VIDEO_PAGES, js: ['src/content/main.iife.ts'], run_at: 'document_start', world: 'MAIN' },
    { matches: VIDEO_PAGES, js: ['src/content/isolated.iife.ts'], run_at: 'document_start' },
  ],
  action: { default_popup: 'src/popup/popup.html', default_icon: { 16: 'icons/icon16.png', 32: 'icons/icon32.png' } },
  options_page: 'src/options/options.html',
})
