# Bilibili Translator

<p align="center"><img src="docs/images/logo.png" alt="BiliSub" width="200" /></p>

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/ahbnogcjgdoeeehnogihlbojfkkgmigp?label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/bilibili-subtitle-transla/ahbnogcjgdoeeehnogihlbojfkkgmigp)
[![CI](https://github.com/trongthanht3/bilibili-translator/actions/workflows/ci.yml/badge.svg)](https://github.com/trongthanht3/bilibili-translator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)

A Chrome / Edge extension that shows **real-time translated subtitles** on [bilibili.com](https://www.bilibili.com) videos, even when the video has no subtitles at all. It translates into Vietnamese by default, or into any language you choose.

- **Video has Bilibili subtitles** (CC or AI-generated): the extension translates them directly.
- **Video has no subtitles**: it prefetches the audio ahead of the playhead, transcribes it with Whisper, and translates it with a fast LLM. It works about 90 seconds ahead of where you are watching, so subtitles appear on time instead of lagging behind.

It runs on the free tier of [Groq](https://console.groq.com) by default, and works with any OpenAI-compatible API.

<p align="center">
  <a href="https://chromewebstore.google.com/detail/bilibili-subtitle-transla/ahbnogcjgdoeeehnogihlbojfkkgmigp"><img src="docs/images/btn-store.svg" alt="Available in the Chrome Web Store" height="64"></a>
  &nbsp;
  <a href="https://github.com/trongthanht3/bilibili-translator/releases/latest"><img src="docs/images/btn-download.svg" alt="Download .crx / .zip from the latest GitHub release" height="64"></a>
</p>

![Translated subtitles on a Bilibili video, with the status, re-translate button and language picker in the top-right corner](docs/images/player-en.png)

**User guide:** [English](docs/guide.md) · [Tiếng Việt](docs/huong-dan.md). It covers installation, getting API keys, recommended setups, troubleshooting and costs.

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
- **Or reads the subtitles drawn into the picture (OCR).** Many videos have burned-in Chinese subtitles, which are more accurate than speech recognition. Pick the source (Bilibili subtitles, speech or OCR) in the settings, the popup or right on the player.
- **Uses Bilibili's own subtitles when available**, including AI subtitles (these require a logged-in account), so no audio quota is spent.
- **Low latency.** The first line appears about 2–4 s after playback starts, and about 1–5 s after seeking.
- **Low-TTFT models with reasoning as low as the model allows.** The extension asks for no reasoning first and steps up (`none` → `minimal` → `low` → provider default) only if the model rejects it, remembering the level per model. Works with OpenRouter's `reasoning.effort` and OpenAI-style `reasoning_effort`. If the primary model hits a rate limit, the extension falls back to a backup model automatically.
- **Context-aware translation.** Each batch of about 40 lines is sent with the video title, the 10 previously translated lines and the next 6 source lines. The following lines are numbered after the batch and marked as context only, so a sentence cut at the end of a batch is still translated as a whole, and pronouns stay consistent across batches.
- **Sentence-level timing.** Whisper often merges several sentences into one 10–30 s segment. The extension splits those into short lines of about 16 characters. It prefers punctuation, spaces and sentence-final particles (啊, 吧, 了…) as break points, uses `Intl.Segmenter` so it only cuts at word boundaries, and spreads timestamps across the lines by character count.
- **Style profiles.** Each profile has a name, style instructions and a glossary. You can set a default profile and override it per video from the popup.
- **Any target language.** Pick Vietnamese, English, Indonesian, Thai, Japanese, Korean, Spanish, Portuguese, French, German or Russian, or type any language name. If Bilibili already has a human-made track in that language, it is shown directly.
- **Optional advanced features**, each with its own switch: *video context* (a model looks at a few preview frames to tell the translator who appears and where) and *speaker recognition* (a model listens to each chunk to tell who says each line to whom, so pronouns match each person's gender). They need a model that accepts images and audio, such as `meta/muse-ember-1.1` on OpenRouter.
- **Bilingual or translation-only display**, with an adjustable font size. Drag the subtitles anywhere on the player (or lock them in place), and add an optional blurred background that makes them easier to read and hides the video's own subtitles.
- **Local cache (IndexedDB).** Reopening a video costs no quota. Changing the style re-translates the cached transcript without re-transcribing the audio (switching back reuses the earlier translation). Changing the model keeps existing translations; press **↻ Re-translate** at the top right of the player to re-transcribe and re-translate the current video with the current models and style.
- **Status indicator** in the player corner: listening, translating, how far ahead it is, and quota or error messages.
- **Interface in English or Vietnamese.** English by default; switch the settings page, popup and player text to Tiếng Việt from the settings page.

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
3. The service worker sends each chunk to Whisper (`verbose_json`), filters hallucinations and repeated lines, and splits long segments into sentence-sized lines. A chunk keeps only the lines that start inside the range it owns, so nothing is lost or duplicated at chunk seams. The translation is streamed as numbered lines (`n|text`), so each line appears as soon as it is ready.
4. An overlay in a Shadow DOM inside the player renders the current cue.

The API key never leaves the extension's service worker. Page scripts cannot read it.

## Installation

**Chrome Web Store (recommended):** install it from the [store page](https://chromewebstore.google.com/detail/bilibili-subtitle-transla/ahbnogcjgdoeeehnogihlbojfkkgmigp). It updates automatically. Edge can install it from the same page (allow extensions from other stores when Edge asks).

**From a GitHub release:** download `bilibili-translator-<version>.zip` from the [latest release](https://github.com/trongthanht3/bilibili-translator/releases/latest), unzip it, then follow the "Then load it" steps below with the unzipped folder instead of `dist/`.

**From source:**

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

Open any video at `bilibili.com/video/…`; locale paths such as `/en/video/…` and `/vi/video/…` work too. After about 2 seconds of playback, translated subtitles appear.

The extension never pauses the video. It starts processing only once the tab is visible and the video has actually played for about 2 seconds.

The top-right corner of the player shows the status, a **↻ Re-translate** button and a **language picker**: choosing another language there re-translates the current video right away and becomes the default.

**Popup** (click the extension icon):

<img src="docs/images/popup.png" alt="Extension popup" width="300">


- Turn the extension on or off globally.
- Turn it off for the current video only.
- Pick a style profile for the current video, or leave it on **Default** (on other pages: pick the default profile).
- Edit the style instructions right there: **Save** updates the selected profile, **Save as new profile** turns your text into a new custom profile used for this video.

## Configuration

All settings are on the options page (**Settings** in the popup), saved automatically.

<img src="docs/images/options.png" alt="Settings page" width="560">

| Setting | Default | Notes |
|---|---|---|
| API key | — | Stored in `chrome.storage.local` only. |
| Base URL | `https://api.groq.com/openai/v1` | Any OpenAI-compatible endpoint. |
| Translation models | `qwen/qwen3.8-27b` → `openai/gpt-oss-20b` | Primary → fallback on HTTP 429. |
| Speech-to-text models | `whisper-large-v3` → `whisper-large-v3-turbo` | Primary → fallback on HTTP 429. |
| Separate translation / speech-to-text connection | — | Optional Base URL and API key for each. Empty = use the main connection. A separate Base URL requires its own key; the main key is never sent to it. |
| Spoken language | Mandarin | Or auto-detect. |
| Translate to | Tiếng Việt | Pick from the list or type any language name. |
| Display | Bilingual, 22 px | Or translation only. |
| Interface language | English | Or Tiếng Việt. Box in the top-right corner of the settings page. |
| Style profiles | Tự nhiên, Trẻ trung, Trang trọng, Game | Written in Vietnamese. Name, instructions and glossary (`UP主 = UP chủ`); one is the default (★). Use **Try this style** to preview. |

**Switching providers.** Set *Base URL*, the model names and the API key to any OpenAI-compatible provider that offers chat completions. Audio-based subtitles also need `/audio/transcriptions`. To mix providers (e.g. Groq Whisper for speech, another LLM for translation), open *Separate connection for translating / listening* in the **Connection** section, fill in the translation Base URL and key, and keep the main one for speech. Model fields suggest the models listed by each connection's `GET /models`; you can still type any name.

**Recommended setup:** speech-to-text on Groq (free), translation on OpenRouter (e.g. `meta/muse-ember-1.1:free`, `qwen/qwen3.8-flash` or `google/gemini-3.1-flash-lite`). Step-by-step instructions are in the [user guide](docs/guide.md#3-choose-a-setup).

**Costs (measured December 2026, per hour of video):**

| Part | Option | Cost |
|---|---|---|
| Speech-to-text | Groq free tier | $0 (about 28,800 audio seconds per day ≈ 6 hours of video, as chunks overlap at seams) |
| Speech-to-text | OpenRouter `openai/whisper-large-v3-turbo` | ≈ $0.02 (about 3× cheaper than `openai/whisper-large-v3`, similar quality) |
| Translation | OpenRouter `meta/muse-ember-1.1:free` | $0 |
| Translation | OpenRouter `openai/gpt-oss-20b` | < $0.005 |
| Translation | OpenRouter `google/gemini-3.1-flash-lite` | $0.014–0.046 |

Groq bills each request at a minimum of 10 s of audio. Check your provider's limits page for current numbers.

## Privacy

- The extension only runs on Bilibili video pages and talks only to Bilibili and the API base URL you configure.
- Audio chunks, a few video frames (OCR and video context) and subtitle text are sent to that API (Groq by default) for transcription and translation. Nothing else is collected and there is no analytics.
- Transcripts and translations are cached locally in IndexedDB, and the oldest videos are pruned automatically.
- Full policy: [PRIVACY.md](PRIVACY.md).

## Limitations

- The interface is available in English and Vietnamese only. The built-in style profiles are written in Vietnamese for Vietnamese viewers; edit them when translating into another language.
- Bilibili AI subtitles require being logged in. Without login the extension falls back to audio.
- Speech accuracy depends on Whisper. Music, heavy background noise and overlapping speakers reduce quality.
- Subtitle timing comes from Whisper's segment timestamps, spread across split lines by character count. On noisy videos (games, loud music) lines can be 1–2 s early or late. Speech-to-text models that return only text (no timestamps), such as SenseVoice or `gpt-4o-transcribe`, are not supported.
- Bangumi and live streams are not supported, only regular `/video/` pages.
- Free-tier rate limits can delay subtitles. If this happens often, switch to another provider (see [Configuration](#configuration)).

## Development

```bash
npm run dev          # Vite dev build with HMR
npm test             # unit tests (Vitest)
npm run typecheck    # tsc --noEmit
npm run build        # production build into dist/
npm run package      # build, then zip dist/ into bilibili-translator-<version>.zip
GROQ_API_KEY=... npm run smoke   # end-to-end: load dist/ into Edge, play a real video, measure latency
npm run lab          # style lab at http://127.0.0.1:5174 (not part of the extension build): compare translation styles/models side by side on a real video
```

**Releasing:** bump `version` in `package.json` (the manifest reads it from there), commit, then push a tag `v<version>` (for example `git tag v0.2.0 && git push origin v0.2.0`). The CI workflow runs the tests, builds the zip, packs a `.crx` signed with the `CRX_PRIVATE_KEY` repository secret, and publishes both on a GitHub release. Upload the same zip to the Chrome Web Store dashboard.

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
  shared/       settings, types, message contracts, interface strings (i18n.ts)
tests/          Vitest unit tests
scripts/        smoke.mjs – Playwright end-to-end test
docs/           user guides (guide.md, huong-dan.md), design spec and implementation plan
lab/            style lab (npm run lab), not part of the extension build
```

## Contributing

Issues and pull requests are welcome. Before opening a PR:

1. Run `npm test`, `npm run typecheck` and `npm run build`, and make sure all three pass.
2. Add or update unit tests for behavior changes. Logic in `src/core/` should stay pure and testable.
3. Keep commits focused, using [Conventional Commits](https://www.conventionalcommits.org/) style (`feat:`, `fix:`, `test:`…).

Ideas that would be welcome: more interface languages (one table in `src/shared/i18n.ts`), a status message while waiting on rate limits, support for bangumi pages, and other STT/LLM providers presets.

## License

[MIT](LICENSE) © 2026 trongthanht3

This project is not affiliated with or endorsed by Bilibili or Groq. Use it for personal viewing and respect the content creators' rights.
