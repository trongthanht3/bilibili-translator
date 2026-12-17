# Chrome Web Store listing

## Name

Bilibili Subtitle Translator

## Summary (max 132 characters)

Translated subtitles for Bilibili videos, from Bilibili subtitles, by listening to the audio, or by reading on-screen text.

## Category

Accessibility (Make Chrome Yours → Accessibility)

## Language

English

## Description

Watch any Bilibili video with subtitles in your own language, even when the video has no subtitles at all.

Bilibili Subtitle Translator shows translated subtitles right on the Bilibili player. It picks the best source available for each video:

• Bilibili's own subtitles (CC or AI-generated): translated directly.
• No subtitles: it listens to the audio with speech recognition (Whisper) and translates what is said.
• Chinese subtitles drawn into the picture: it reads them from the video frames (OCR) and translates them. Usually more accurate than listening.

Subtitles appear on time instead of lagging behind: the extension works about 90 seconds ahead of where you are watching, and the first line shows up a few seconds after you press play.

FEATURES

• Any target language: English, Vietnamese, Indonesian, Thai, Japanese, Korean, Spanish, Portuguese, French, German, Russian, or type any language name.
• Bilingual (original + translation) or translation-only display, with adjustable font size.
• Drag the subtitles anywhere on the player, or lock them in place.
• Optional blurred background behind the subtitles, with adjustable blur: easier to read on bright scenes, and it can cover the video's own subtitles.
• Context-aware translation: the video title and surrounding lines are sent along, so sentences split across lines and pronouns stay consistent.
• Style profiles: set the tone (casual, formal, ...) and a glossary for names and terms; choose a default profile or override it per video.
• Optional advanced features: video context (a model looks at a few frames to know who appears) and speaker recognition (so pronouns match each speaker).
• Local cache: reopening a video costs nothing; changing the style re-translates without listening again.
• Status line in the player corner: listening, translating, how far ahead it is, and clear error messages.
• Interface in English or Vietnamese.

BRING YOUR OWN API KEY

The extension does not run its own servers. It uses your API key:
• Works out of the box with the free tier of Groq (console.groq.com).
• Works with any OpenAI-compatible API, such as OpenRouter, for more models (needed for OCR and the advanced features).
• If your main model hits a rate limit, it falls back to a backup model automatically.

PRIVACY

• Your API key is stored only in your browser and is never readable by web pages.
• Audio clips, video frames and subtitle text of the video you are watching are sent only to the API you configure, for transcription and translation.
• No account, no analytics, no tracking. Translations are cached locally on your device.

Open source (MIT): https://github.com/trongthanht3/bilibili-translator

## Single purpose

Show translated subtitles on Bilibili video pages.

## Permission justifications

- storage: Saves the user's settings (API key, models, target language, style profiles, subtitle position) in the browser.
- activeTab: The popup reads the URL of the current tab to know whether it is a Bilibili video page and which video it is, so it can show per-video options.
- Host permission (https://api.groq.com/*): The service worker calls the Groq API (the default provider) for speech-to-text and translation.
- Content scripts on bilibili.com/video pages: Read the video's subtitle and media information and draw the translated subtitles on the player.
- Remote code: No. All code is bundled in the package.

## Data usage (privacy practices form)

- Collected: Authentication information (the user's own API key, stored locally, sent only to the API the user configures). Website content (audio, video frames and subtitle text of the current Bilibili video, sent to the configured API for transcription and translation).
- Not sold to third parties. Not used for purposes unrelated to the single purpose. Not used for creditworthiness or lending.
