# Bilibili Translator

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)

**English** · [Tiếng Việt](README.vi.md)

A Chrome / Edge extension that shows **real-time Vietnamese subtitles** on [bilibili.com](https://www.bilibili.com) videos, even when the video has no subtitles at all.

- **Video has Bilibili subtitles** (CC or AI-generated): the extension translates them directly.
- **Video has no subtitles**: it prefetches the audio ahead of the playhead, transcribes it with Whisper, and translates it with a fast LLM. It works about 90 seconds ahead of where you are watching, so subtitles appear on time instead of lagging behind.

It runs on the free tier of [Groq](https://console.groq.com) by default, and works with any OpenAI-compatible API.

> The extension UI and the translation target are Vietnamese. Other target languages are not supported yet; see [Contributing](#contributing).

## Table of contents

- [Features](#features)
- [How it works](#how-it-works)
- [Installation](#installation)
- [Usage](#usage)
- [Configuration](#configuration)
- [Privacy](#privacy)
- [Limitations](#limitations)
- [Development](#development)
- [Project structure](#project-structure)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Works without subtitles.** Audio-based transcription for any video, with no need to log in.
- **Uses Bilibili's own subtitles when available**, including AI subtitles (these require a logged-in account), so no audio quota is spent.
- **Low latency.** The first line appears about 2–4 s after playback starts, and about 1–5 s after seeking.
- **Low-TTFT models with reasoning disabled.** If the primary model hits a rate limit, the extension falls back to a backup model automatically.
- **Style profiles.** Each profile has a name, style instructions and a glossary. You can set a default profile and override it per video from the popup.
- **Bilingual or Vietnamese-only display**, with an adjustable font size.
- **Local cache (IndexedDB).** Reopening a video costs no quota. Changing the style re-translates the cached transcript without re-transcribing the audio.
- **Status indicator** in the player corner: listening, translating, how far ahead it is, and quota or error messages (shown in Vietnamese).

## How it works

```
                ┌──────────────────────── content script (page) ────────────────────────┐
 bilibili.com → │ read playinfo / subtitles → schedule audio chunks → render overlay      │
                └──────────────┬───────────────────────────────────────▲─────────────────┘
                               │ audio chunk (fMP4 bytes) / lines       │ cues (zh + vi)
                ┌──────────────▼──────────── service worker ───────────┴─────────────────┐
                │ Groq Whisper (STT) → LLM translation (streamed) → IndexedDB cache      │
                └────────────────────────────────────────────────────────────────────────┘
```

1. A script in the page's main world reads `window.__playinfo__` (or calls the WBI-signed `playurl` API) to get the DASH audio track and its `sidx` index.
2. A scheduler fetches about 30 s chunks of audio by byte range, about 90 s ahead of the playhead. The first chunk is kept very short so the first line appears fast. Chunks overlap by one fragment, so sentences at chunk boundaries are not cut.
3. The service worker sends each chunk to Whisper (`verbose_json`), filters hallucinations and repeated lines, and streams the translation as numbered lines (`n|text`), so each line appears as soon as it is ready.
4. An overlay in a Shadow DOM inside the player renders the current cue.

The API key never leaves the extension's service worker. Page scripts cannot read it.

## Installation

The extension is not on the Chrome Web Store yet. Build it from source:

**Requirements:** Node.js 20+, and Chrome or Edge (any recent version).

```bash
git clone git@github.com:trongthanht3/bilibili-translator.git
cd bilibili-translator
npm install
npm run build
```

Then load it:

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.
4. The settings page opens automatically. Paste a Groq API key: it's free, no card needed, from [console.groq.com/keys](https://console.groq.com/keys).

## Usage

Open any video at `bilibili.com/video/…`; locale paths such as `/en/video/…` and `/vi/video/…` work too. After about 2 seconds of playback, Vietnamese subtitles appear.

The extension never pauses the video. It starts processing only once the tab is visible and the video has actually played for about 2 seconds.

**Popup** (click the extension icon):

- Turn the extension on or off globally.
- Turn it off for the current video only.
- Pick a style profile for the current video, or leave it on **Default**.

## Configuration

All settings are on the options page (**Settings** in the popup), saved automatically.

| Setting | Default | Notes |
|---|---|---|
| API key | — | Stored in `chrome.storage.local` only. |
| Base URL | `https://api.groq.com/openai/v1` | Any OpenAI-compatible endpoint. |
| Translation models | `qwen/qwen3.8-27b` → `openai/gpt-oss-20b` | Primary → fallback on HTTP 429. |
| Speech-to-text models | `whisper-large-v3` → `whisper-large-v3-turbo` | Primary → fallback on HTTP 429. |
| Spoken language | Mandarin | Or auto-detect. |
| Display | Bilingual, 22 px | Or Vietnamese only. |
| Style profiles | Natural, Young, Formal, Game | Name, instructions and glossary (`UP主 = UP chủ`); one is the default (★). Use **Try style** to preview. |

**Switching providers.** Set *Base URL*, the model names and the API key to any OpenAI-compatible provider that offers chat completions. Audio-based subtitles also need `/audio/transcriptions`.

**Groq free tier (approximate, check your console's Limits page):** about 28,800 audio seconds per day for Whisper (≈ 8 hours of video), and per-model token limits per minute and per day for translation. Each request is billed at a minimum of 10 s of audio.

## Privacy

- The extension only runs on Bilibili video pages and talks only to Bilibili and the API base URL you configure.
- Audio chunks and subtitle text are sent to that API (Groq by default) for transcription and translation. Nothing else is collected and there is no analytics.
- Transcripts and translations are cached locally in IndexedDB, and the oldest videos are pruned automatically.

## Limitations

- Translation target is Vietnamese only.
- Bilibili AI subtitles require being logged in. Without login the extension falls back to audio.
- Speech accuracy depends on Whisper. Music, heavy background noise and overlapping speakers reduce quality.
- Bangumi and live streams are not supported, only regular `/video/` pages.
- Free-tier rate limits can delay subtitles. If this happens often, switch to another provider (see [Configuration](#configuration)).

## Development

```bash
npm run dev          # Vite dev build with HMR
npm test             # unit tests (Vitest)
npm run typecheck    # tsc --noEmit
npm run build        # production build into dist/
GROQ_API_KEY=... npm run smoke   # end-to-end: load dist/ into Edge, play a real video, measure latency
```

The smoke test uses the locally installed Microsoft Edge. Playwright's bundled Chromium lacks H.264/AAC, so Bilibili videos won't play, and branded Chrome refuses `--load-extension`. Set `BLT_CHANNEL=chromium|chrome|msedge` to use another browser. Useful flags:

- `--video BVxxxx` tests a specific video.
- `--options-only` tests only the settings page.
- `--headed` shows the browser window.

Never commit API keys. Pass them via environment variables only.

## Project structure

```
src/
  content/      main-world.ts  – runs in the page: Bilibili APIs, audio byte ranges
                session.ts     – per-video orchestration (scheduler, STT, translation, status)
                overlay.ts     – Shadow-DOM subtitle overlay
  background/   service worker – holds the API key, calls the API, IndexedDB cache
  core/         pure logic with unit tests: sidx parser, scheduler, WBI signing,
                segment filtering, SSE/numbered-line parser, model fallback pool
  popup/  options/             – extension UI
  shared/       settings, types, message contracts
tests/          Vitest unit tests
scripts/        smoke.mjs – Playwright end-to-end test
docs/           design spec and implementation plan
```

## Contributing

Issues and pull requests are welcome. Before opening a PR:

1. Run `npm test`, `npm run typecheck` and `npm run build`, and make sure all three pass.
2. Add or update unit tests for behavior changes. Logic in `src/core/` should stay pure and testable.
3. Keep commits focused, using [Conventional Commits](https://www.conventionalcommits.org/) style (`feat:`, `fix:`, `test:`…).

Ideas that would be welcome: more target languages, a status message while waiting on rate limits, support for bangumi pages, and other STT/LLM providers presets.

## License

[MIT](LICENSE) © 2026 trongthanht3

This project is not affiliated with or endorsed by Bilibili or Groq. Use it for personal viewing and respect the content creators' rights.
