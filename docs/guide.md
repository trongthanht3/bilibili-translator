# Bilibili Translator user guide

[Tiếng Việt](huong-dan.md) · **English**

A Chrome/Edge extension that shows translated subtitles on bilibili.com videos, even videos that have no subtitles. It translates into Vietnamese by default. You can switch to English, 日本語, 한국어 and others, or type the name of any language.

- **The video has Bilibili subtitles** (CC or AI): the extension translates them. If there is already a human-made track in your target language, it shows that track directly without translating.
- **The video has no subtitles**: the extension prefetches the audio, transcribes it with a speech-to-text model, then translates it with an LLM. It stays about 90 seconds ahead of where you are watching.

The interface (settings page, popup and the text on the player) is in English. You can switch it to Tiếng Việt in the settings.

Contents:

1. [Install](#1-install)
2. [Get an API key](#2-get-an-api-key)
3. [Choose a setup](#3-choose-a-setup)
4. [Watch a video](#4-watch-a-video)
5. [Style and glossary](#5-style-and-glossary)
6. [Re-translate a video](#6-re-translate-a-video)
7. [Troubleshooting](#7-troubleshooting)
8. [Costs](#8-costs)
9. [Privacy](#9-privacy)

## 1. Install

The easiest way: install it from the **[Chrome Web Store](https://chromewebstore.google.com/detail/bilibili-subtitle-transla/ahbnogcjgdoeeehnogihlbojfkkgmigp)** and click **Add to Chrome**. It updates on its own. Edge can install it from the same page. Then continue with step 2.

Or download the zip from the [latest GitHub release](https://github.com/trongthanht3/bilibili-translator/releases/latest), unzip it, and load the unzipped folder with steps 1–3 below.

To build it yourself instead, you need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/trongthanht3/bilibili-translator.git
cd bilibili-translator
npm install
npm run build
```

Then load it into your browser:

1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Turn on **Developer mode** in the top corner.
3. Click **Load unpacked** and select the `dist/` folder you just built.
4. The extension's settings page opens automatically. Continue with step 2.

Pin the extension icon to the toolbar (puzzle-piece icon, then the pin) so the popup is one click away.

**Updating** (only when built from source; the store version updates itself): run `git pull`, `npm install` and `npm run build`, then click the reload button ↻ on the extension's card in `chrome://extensions`.

## 2. Get an API key

The extension has no server of its own. It calls the AI provider directly with your key. The key is stored only in your browser, and Bilibili's pages cannot read it.

**Groq (free, recommended for speech-to-text):**

1. Go to [console.groq.com/keys](https://console.groq.com/keys) and sign in with Google or GitHub. No card is needed.
2. Click **Create API Key**, give it any name, and copy the key (it starts with `gsk_`).
3. Paste it into **API key** under **Connection** on the settings page.

**OpenRouter (optional; many good translation models, some free):**

1. Go to [openrouter.ai/keys](https://openrouter.ai/keys), sign in and create a key (it starts with `sk-or-v1-`).
2. Models ending in `:free` cost nothing. Paid models need a few dollars of credit, which lasts a long time with this extension (see [Costs](#8-costs)).

## 3. Choose a setup

<img src="images/options.png" alt="Settings page" width="560">

Every setting saves automatically. On the settings page:

- **Connection** is the shared connection.
- The collapsed part **Separate connection for translating / listening (optional)** lets you use a different provider for each task.
- Model fields suggest the models offered by the provider, and you can still type any model name.

### Setup A: Groq only (completely free)

This is the default. You only paste your Groq key.

| Field | Value |
|---|---|
| Base URL | `https://api.groq.com/openai/v1` |
| API key | your Groq key |
| Translate (LLM): main / fallback | `qwen/qwen3.8-27b` / `openai/gpt-oss-20b` |
| Listen (speech-to-text): main / fallback | `whisper-large-v3` / `whisper-large-v3-turbo` |

Groq's free tier transcribes about 6 hours of video per day. Groq's translation models have daily token limits, so heavy viewing may show "Translation quota used up, retrying later".

### Setup B: Groq for speech, OpenRouter for translation (recommended)

Speech-to-text stays free on Groq. Translation uses newer models on OpenRouter, which give better style.

1. Under **Connection**: Base URL `https://api.groq.com/openai/v1` and your Groq key.
2. Open **Separate connection** and fill in:
   - **Translate: Base URL**: `https://openrouter.ai/api/v1`
   - **Translate: API key**: your OpenRouter key
3. Under **Model**, pick one of these translation models:
   - `meta/muse-ember-1.1:free`: free, fast, good enough.
   - `google/gemini-3.1-flash-lite`: very fast, about $0.01–0.05 per hour of video.
   - `qwen/qwen3.8-flash`: cheap, strong Chinese understanding.
   - Fallback: `openai/gpt-oss-20b`. It is cheap but often renders names in English.

Your Groq key is never sent to OpenRouter, and the OpenRouter key is never sent to Groq.

### Setup C: OpenRouter only

| Field | Value |
|---|---|
| Base URL | `https://openrouter.ai/api/v1` |
| API key | your OpenRouter key |
| Listen (speech-to-text): main | `openai/whisper-large-v3-turbo` (about 3× cheaper than `openai/whisper-large-v3`, similar quality) |
| Translation | as in Setup B |

Speech-to-text then costs about $0.02–0.05 per hour of video.

### Other settings

- **Translate to**: the target language, Tiếng Việt by default.
  - Pick from the list: English, Bahasa Indonesia, ไทย, 日本語, 한국어, Español, Português, Français, Deutsch, Русский.
  - Or type any language name, e.g. `Italiano` or `Tagalog`.
  - The built-in style profiles are written for Vietnamese viewers, so edit the style instructions when you translate into another language (see [section 5](#5-style-and-glossary)).
- **Subtitle source**:
  - **Bilibili subtitles (incl. AI)** (default): the video's own subtitles, including Bilibili's AI subtitles (log in to bilibili.com to get those). Free, but AI subtitles are heard from the audio, so they also transcribe song lyrics and follow the voice rather than the text in the picture. Videos without Bilibili subtitles fall back to speech recognition.
  - **Speech recognition**: Whisper listens to the audio, even when the video has Bilibili subtitles. Works on every video.
  - **On-screen subtitles (OCR)**: many Bilibili videos have Chinese subtitles drawn into the picture, and these are more accurate than what Whisper hears (it often mishears homophones and merges several speakers into one line). For each chunk, the extension downloads the low-resolution (360p) video stream instead of the audio, cuts the bottom strip of 2 frames per second, stacks them into numbered images and asks a model on the translation connection to read them. Videos without subtitles in the picture get no subtitles, so switch back to speech recognition for those. About $0.05 per hour, plus about 200 MB of video download per hour.
  - You can also switch on the player or in the popup. Each source keeps its own saved transcript, so switching back does not redo the work.
- **Model for reading on-screen subtitles**: must accept images and read Chinese well. Default `bytedance-seed/seed-2.0-mini` on OpenRouter.
- **Spoken language**: keep "Mandarin". Choose "Auto-detect" only for videos in Cantonese, Japanese, etc.
- **Subtitles**: "Bilingual" (translation plus the original line) or "Translation only".
- **Font size**, in px.
- **Blurred background behind subtitles**: a dark, blurred box with some padding behind the subtitles. Easier to read on bright scenes, and it hides the video's own burned-in subtitles if you drag yours over them. **Background blur** sets how strongly the video behind the box is blurred (slider, from none to strong).
- **Lock subtitle position**: while unlocked, drag the subtitles anywhere on the player; double-click them to put them back at the default spot (or use **Reset position**). Locked subtitles let clicks through to the player. The same lock is on the player.
- **Interface language**: the box in the top-right corner of the settings page. English by default; Tiếng Việt is also available. It changes the settings page, the popup and the text on the player.

The extension always turns reasoning off, or down to the lowest level the model allows, so subtitles arrive quickly. There is nothing to configure.

### Advanced features (optional)

<img src="images/advanced.png" alt="Advanced features" width="560">

Off by default. Turn each one on separately at the bottom of the settings page.

- **Video context**: when a video opens, the extension sends 6 preview frames (the thumbnails Bilibili shows on the progress bar) and the title to a model. The model describes who appears (gender, looks, name if it recognizes them) and the setting, and every translation batch of that video gets this description. One call per video, about $0.002, cached.
- **Speaker recognition**: a model listens to each audio chunk and labels every line with who says it to whom, e.g. `C2 (female) → C1 (male)`. The translator then picks pronouns and forms of address that fit both people. Whisper often merges several speakers into one segment, so the text alone cannot tell who is talking. About $0.02 per hour. Each chunk takes 8–15 s longer, so the first subtitles of a video arrive later. Only for videos without Bilibili subtitles.
- **Model for advanced features**: must accept images and audio. It runs on the translation connection, so that connection needs to be OpenRouter or another provider with such models. Default `meta/muse-ember-1.1`; `google/gemini-3.1-flash-lite` also works.

If a call fails, the extension skips the feature for that video or chunk and keeps translating as usual. Turning a feature on or off gives the video a separate set of saved translations, so you can compare.

## 4. Watch a video

Open any `bilibili.com/video/BV...` page. Paths with a locale such as `/en/video/` or `/vi/video/` also work. After about 2 seconds of playback, translated subtitles appear at the bottom of the player.

- Right after opening a video, the first subtitles take a few seconds. Seeking to an unprocessed part takes 1–5 seconds.
- A line that is not translated yet shows the original Chinese for a moment, then switches to the translation.
- The extension never pauses the video. It starts working only when the tab is visible and the video has actually played for about 2 seconds, so background tabs use no quota.

![Translated subtitles on a Bilibili video](images/player-en.png)

The top-right corner of the player has five things: the status line, the **↻ Re-translate** button (see [section 6](#6-re-translate-a-video)), the **subtitle source** (Bilibili, Speech or OCR, see [Other settings](#other-settings)), the **language picker** and the **lock** for the subtitle position. While unlocked, drag the subtitles to move them (for example over the video's own subtitles, together with the blurred background); double-click them to reset. Picking another language there re-translates the current video right away (without transcribing it again) and saves it as your default target language. Languages you typed yourself in the settings also appear in this list.

**Status line**:

| Status | Meaning |
|---|---|
| `Preparing…` | Loading video info and existing subtitles |
| `Listening…` | Sending audio to speech-to-text |
| `Reading on-screen subtitles…` | Reading the subtitles drawn into the picture (OCR source) |
| `Translating…` | Translating |
| `45s ahead` | Subtitles are ready 45 seconds ahead of you; all good |
| `Speech-to-text quota used up for today` | See [Troubleshooting](#7-troubleshooting) |
| `Translation quota used up, retrying later` | The translation model is rate-limited; the extension retries after a minute |
| `Translation: …` / `Speech-to-text: …` | An error in that part; the message says what went wrong (see [Troubleshooting](#7-troubleshooting)) |

**Popup** (click the extension icon):

<img src="images/popup.png" alt="Extension popup" width="300">


- **Translate**: turn the whole extension on or off.
- **Off for this video**: disable it on the current video only.
- **Subtitle source**: Bilibili subtitles, speech recognition or on-screen subtitles (OCR), see [Other settings](#other-settings).
- **Style for this video**: pick a style profile for this video. "Default (…)" uses the default profile. On other pages this picks the default profile.
- The text box shows the selected profile's style instructions, and you can edit them right there:
  - **Save** overwrites the selected profile.
  - **Save as new profile** creates a new profile from your text and uses it for this video.
- **Settings and profiles** opens the settings page.

## 5. Style and glossary

Each **style profile** has a name, style instructions and a glossary. Four come built in, written in Vietnamese for Vietnamese viewers: Tự nhiên (natural), Trẻ trung (young), Trang trọng (formal) and Game. Add or edit profiles under **Style profiles** in the settings, and click **Make default** to choose the profile used for every video.

**Style instructions** are a few sentences describing how to translate, written as you would brief a human translator. They can be in any language; translations always come out in the language chosen in **Translate to**. For example, when translating into English:

> Casual gamer talk, keep weapon and map names in English as players call them.

**Glossary**: one `source = translation` pair per line. Use it to keep names consistent and to fix speech-recognition homophone errors:

```
UP主 = uploader
三角洲行动 = Delta Force
威龙 = Wei Long
红狼 = Red Wolf
```

**Try this style** translates a sample line so you can preview the result.

The extension translates in batches of about 40 lines. Each batch is sent with the video title, the 10 lines translated just before and the 6 original lines just after. This keeps pronouns and meaning consistent across batches.

## 6. Re-translate a video

Subtitles for videos you have watched are stored in your browser, so reopening a video costs no quota.

- **Changing the style or the target language** re-translates automatically without transcribing the audio again. Switching back reuses the earlier translation.
- **Changing the model** keeps existing translations. To redo a video, click **↻ Re-translate** in the top-right corner of the player. It deletes the stored subtitles for that video, then transcribes and translates it again with the current models and style.

Each click on ↻ uses that video's speech-to-text quota again.

## 7. Troubleshooting

**English or Chinese subtitles appear first.**
Those are Bilibili's own CC/AI subtitles, not the extension's. Turn them off with the subtitle (CC) button in Bilibili's player controls.

**No subtitles at all.**
Check in order:

- The popup has translation enabled, and this video is not turned off.
- An API key is set. If it is missing, the popup shows "No API key yet".
- The video is actually playing and the tab is visible.
- The page is a `/video/` page. Bangumi (series) and live streams are not supported yet.

If it still does not work, reload the page.

**Subtitles appear too early or too late.**
Timestamps come from the speech-to-text model. On noisy videos (games, loud music), being 1–2 seconds off is normal. The extension splits long segments into short lines. If the video was processed by an older version of the extension, click **↻ Re-translate** to redo it with the new splitting.

**`Speech-to-text quota used up for today`.**
Groq's free tier allows about 8 hours of audio per day. You can wait until the next day, or move speech-to-text to OpenRouter with `openai/whisper-large-v3-turbo` (see [Setup C](#setup-c-openrouter-only)).

**`Translation quota used up, retrying later`.**
The translation model is rate-limited. The extension switches to the fallback model and retries. If this happens often, move translation to OpenRouter (see [Setup B](#setup-b-groq-for-speech-openrouter-for-translation-recommended)). OpenRouter's `:free` models are sometimes overloaded too; set a cheap paid model as the fallback.

**Error messages on the player.** Each one starts with the part that failed, `Translation:` or `Speech-to-text:`, so you know which connection and model to check.

| Message | What to do |
|---|---|
| `API key rejected (HTTP 401)` | The key is wrong or revoked. Paste a new key in the settings. |
| `out of credits at the provider (HTTP 402)` | Top up your account at the provider, or switch to a free model. |
| `this key is not allowed to use <model> (HTTP 403)` | Your account cannot use that model. Pick another one. |
| `model <model> is no longer available` | The provider removed the model, or the name is wrong. Pick a model from the suggestions in the settings. |
| `provider error (HTTP 5xx), retrying` | A problem on the provider's side. The extension retries by itself. |

If the main model is no longer available, the extension switches to the fallback model on its own and shows nothing. The message appears only when no model is left.

**The video has AI subtitles but the extension still transcribes the audio.**
Bilibili shows AI subtitles only to logged-in users. Log in to bilibili.com and reload the page. Also check that the subtitle source is **Bilibili**: the Speech and OCR sources never use Bilibili subtitles.

**Character names are translated inconsistently.**
Add them to the **Glossary** of the profile you use, then click **↻ Re-translate**.

**Translations come out in the wrong language.**
Check **Translate to**. If you typed a custom language name, use its common English or native name, for example `Italiano` or `Italian`.

## 8. Costs

Measured in December 2026. Provider prices can change.

| Part | Option | Per hour of video |
|---|---|---|
| Speech-to-text | Groq free tier | $0 (about 6 hours of video per day) |
| Speech-to-text | OpenRouter `openai/whisper-large-v3-turbo` | about $0.02 |
| Speech-to-text | OpenRouter `openai/whisper-large-v3` | about $0.05 |
| Translation | OpenRouter `meta/muse-ember-1.1:free` | $0 |
| Translation | OpenRouter `openai/gpt-oss-20b` | under $0.005 |
| Translation | OpenRouter `qwen/qwen3.8-flash` | $0.005–0.016 |
| Translation | OpenRouter `google/gemini-3.1-flash-lite` | $0.014–0.046 |
| Translation | OpenRouter `deepseek/deepseek-v4.1-flash-1214` | about $0.007 |
| On-screen subtitles (OCR source) | OpenRouter `bytedance-seed/seed-2.0-mini` | about $0.05 |
| Video context (advanced) | OpenRouter `meta/muse-ember-1.1` | about $0.002 per video |
| Speaker recognition (advanced) | OpenRouter `meta/muse-ember-1.1` | about $0.02 |

Videos that already have Bilibili subtitles cost nothing for speech-to-text.

## 9. Privacy

- The extension runs only on Bilibili video pages, and sends data only to Bilibili and the AI providers you configured.
- Audio chunks and subtitle text go to those providers for transcription and translation. Nothing else is collected, and there is no analytics.
- Your API keys and translated subtitles stay in your browser. The oldest videos are pruned from the cache automatically.
