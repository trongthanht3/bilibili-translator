# Privacy Policy

_Bilibili Subtitle Translator (browser extension). Last updated: December 17, 2026._

This extension shows translated subtitles on Bilibili video pages. It has no servers of its own: the developer does not receive, store or see any of your data.

## What the extension handles

| Data | Why | Where it goes |
|---|---|---|
| **Your API key and settings** (API key, base URL, models, target language, style profiles, subtitle position) | To call the AI service you chose and remember your preferences | Stored only in your browser (`chrome.storage.local`). The API key is sent only to the API base URL you configured, as the authorization header. |
| **Content of the Bilibili video you are watching**: short audio clips, a few video frames, Bilibili subtitle text, the video title | To transcribe, read and translate the subtitles | Sent only to the API base URL you configured (Groq by default, or another OpenAI-compatible service such as OpenRouter). |
| **Transcripts and translations** | So reopening a video does not cost anything again | Cached only in your browser (IndexedDB). The oldest videos are removed automatically. |

The extension also requests the video's subtitle and media information from Bilibili itself (`bilibili.com`), the same way the Bilibili player does.

## What the extension does not do

- It does not collect personal information, browsing history, location or keystrokes.
- It does not use analytics, ads or tracking of any kind.
- It does not sell or transfer data to anyone. The only data that leaves your browser goes to the AI service you configure, for the purpose above.
- It does not run on any site other than Bilibili video pages.

## Third-party services

The AI service you configure processes the audio, frames and text under its own privacy policy. With the default setup that is Groq (see the privacy policy on [groq.com](https://groq.com)). If you set another base URL, check that provider's policy.

## Your control

- Clear the API key or any setting on the extension's settings page at any time.
- Use **↻ Re-translate** on the player to drop the cached copy of the current video.
- Removing the extension deletes all of its stored settings and cache.

## Contact

Questions or requests: open an issue at <https://github.com/trongthanht3/bilibili-translator/issues>.
