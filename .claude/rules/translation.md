---
paths:
  - "src/main/services/translation/**"
  - "src/renderer/src/pages/Settings/sections/TranslationSection.tsx"
  - "src/renderer/src/hooks/useVariables.ts"
  - "src/renderer/src/hooks/useTranslationLanguage.ts"
---

# Chat translation

## The user's calls

- Each chat message is translated once, as it arrives, before any listener gets it. Only that message waits; the others go on at once.
- Only TikTok's chat is translated: letting Google detect Twitch's messages would spend its rate limit on the streamer's own language.
- Google's free endpoint only. DeepL was built and taken out: its free API plan is now a one-time 1,000,000 characters, then a paid plan streamers wouldn't pay for.
- One picker, **Settings → Chat translation** (`settings.translation.language`, `""` is off), for every feature. An English voice may end up reading Spanish.
- `{comment}` stays as the viewer typed it. `comment.translation` and `{translation}` carry the translation, and the windows offer `{translation}` only while a language is picked and the profile has TikTok (`useVariables`, `shownVariables`). TTS's **Read translations** (`tts.format.translate`), shown only with TikTok, puts the translation in `{comment}`'s place.
- Commands stay as typed: music controls' (the song name after one too), overlays' (`.claude/rules/overlays.md`), the giveaway's and the wheel's, and the keywords of chat triggers and the timer. The TTS trigger stays at the start and the rest is translated. TTS's own `triggerPrefix` and `startsWithTrigger` find it, since TTS cuts the translation where it cuts the comment.
- Mentions never reach the engine.
- A tester in Settings (`TEST_TRANSLATION`).

## The pipe

- `ConnectorProvider.emitChat` runs the stage `init.ts` sets (`setChatStage`, `TranslationService.forChat`).
- `forChat` returns null synchronously for a chat it won't translate, which then goes out in the same tick, keeping its order with the batch's other events. Keep that null synchronous.
- A staged chat goes out alone when its promise settles, if its connection is still current: a stopped connection's is dropped, like a combo's end (`.claude/rules/connector.md`). The promise never rejects; a failure gives back the chat as typed.
- Fake chats on the connector's inner emitter (drive-app's RECIPES) skip the stage, so the real app's tester is the end-to-end check.

## What's translated

- Only messages TikTok tagged (`comment.lang` not empty) with another base language than the target's, with a letter, while translation isn't paused. `chatCommands` (`commands.ts`) is read only past that gate.
- `chatCommands` counts only what's on: enabled music commands and Chat triggers (never Emote's, whose keyword `matchesTrigger` doesn't read), the timer's keyword while chat adds time, the open giveaway's and the shown wheel's. Those last two match with `startsWithCommand`, since `hasKeyword` would also match `!join` inside a sentence.
- Mentions at the ends are cut and put back; middle ones become `<n>` stand-ins, swapped back. A lost stand-in, or typed text that looks like one, drops the translation. A handle confuses detection: Google read `@kenji hi` as Japanese.
- A translation is dropped when Google detects the target language.

## Google

- Its endpoint is undocumented, so the reply's shape is checked.
- A failure pauses translation for `PAUSE_MS`, and chat goes on as typed meanwhile.
- Requests take turns (the user's call): `RATE_PER_SECOND` after a burst of `RATE_BURST`, and a message that would wait over `MAX_WAIT_MS` goes on as typed, with no request and no notice. Measured on 2026-11-15: Google answered 429 ("Sorry...") to 3 requests a second after about 60, recovered within 20 s, and took 1 a second for minutes, bursts of 10 included. Measure again before raising them, with rising steady rates, stopping at the first refusal.

## Errors

`TranslationError` holds only the status and a code: never a cause, the request or the chat text, which Google's URL carries.

## Contract

`ChatEvent.comment.translation` (`{ text, from, to }`, lowercase BCP 47 tags) is public. The overlay SDK's `ChatData` and the website's events docs describe it, and emotes' `index` still points into `content`. Change them together.
