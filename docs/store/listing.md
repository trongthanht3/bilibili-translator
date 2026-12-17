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

Shows translated subtitles on Bilibili video pages. The extension gets the original subtitles of the video being watched (from Bilibili's own subtitles, by transcribing the audio, or by reading the subtitles drawn in the video frames), translates them with the AI service the user configures, and displays them on the Bilibili player.

## Permission justifications

**storage:** Saves the user's settings in the browser: their own API key and base URL, chosen models, target language, style profiles and subtitle position. Nothing is stored outside the browser.

**activeTab:** The popup reads the URL of the current tab only when the user opens it, to tell whether it is a Bilibili video page and which video it is, so it can show the on/off switch and the style for that video.

**Host permissions:** https://www.bilibili.com/video/* and https://www.bilibili.com/*/video/* (content scripts): read the video's subtitle and media information on the page and draw the translated subtitles on the player. The extension runs on no other site. https://api.groq.com/* : the default AI provider; the background service worker sends audio clips and subtitle text there for speech-to-text and translation, using the user's own API key.

**Remote code:** No. All code is bundled in the package.

## Data usage (privacy practices form)

Tick:
- Authentication information: the user's own API key, stored locally and sent only to the API the user configures.
- Website content: audio, a few video frames, subtitle text and the title of the Bilibili video being watched, sent to the configured API for transcription and translation.

Leave the other categories unticked. Certify all three statements.

Privacy policy URL: https://github.com/trongthanht3/bilibili-translator/blob/main/PRIVACY.md
