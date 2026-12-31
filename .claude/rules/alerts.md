---
paths:
  - "src/main/services/alerts/**"
  - "src/main/helper/preview.ts"
  - "src/common/util/alerts.ts"
  - "src/renderer/src/pages/Alerts/**"
  - "src/renderer/src/components/AlertItem/index*"
  - "src/renderer/src/components/SoundPicker/**"
  - "src/renderer/src/components/MediaPicker/**"
  - "src/renderer/src/components/GiftSelect/**"
  - "src/renderer/src/components/EmoteSelect/**"
  - "src/renderer/src/hooks/useAlertTest.ts"
  - "src/renderer/src/helper/alerts.ts"
  - "src/main/services/server/alert.html"
  - "src/renderer/src/pages/Library/**"
---

# Alerts

The trigger rows, their matching, minimums and roles are in `.claude/rules/triggers.md`.

## Firing

- Music change alerts fire once each time a song starts (`MusicService.onSongChange`), not for one that fails to start, is skipped while it loads, or was already playing when a request came. Overlays get every `MUSIC_CHANGE`, queue changes too, but `MusicQueue.clear` sends one only when the queue held songs, since it runs on every chat while music is off.
- Gift alerts fire once per combo, on `repeatEnd`, or with `every_gift` once per gift, at most `queue_length` times per event.
- While Home's Alerts switch is off, `dispatchAlert` still counts each event in the `GiftStreaks` (`skip`), and switching off keeps them (`clear({ streaks: false })`), as Pause does (`.claude/rules/controls.md`): alerts turned back on mid-combo play only the gifts sent after.
- `handle` takes the first row that matches (`triggersOf(alert).find`): it decides `every_gift`'s repeat, and `onError` gets it, so a notice names the row that fired.
- With `simultaneous`, on by default, each alert has its own queue, and they can overlap (the user's call; not one queue per trigger: a viewer's streak on **Every gift** held up every other gift for minutes). Off, they take turns in one. Only `queue_length` skips alerts, the streamer's to set and 10,000 by default, with no limit of its own for likes or chats (the user's call). A profile saved with the old defaults, off and 100, takes these once (`withOwnQueues`; the user's call). The window says when one plays `LATE_SECONDS` after its event (`ALERT_PROBLEM`), and which alert fills the queue.
- An alert's `group` gives it that group's queue instead, so the group's alerts take turns while the others overlap them (the user's call). A group is only the name its alerts share, so it lasts while one has it. One on **Every gift** holds up its group for each gift, which the late notice says (`main.alerts.lateGroup`).

- An alert turned off or deleted drops what it still has waiting, the message main is making too, and the play that's on ends (the user's call). Only one with a queue of its own: in a group's queue, or the shared one, its plays go on, as other alerts' are among them. `UPDATE_ALERTS_SETTINGS` does it, for the page and an AI, and only when the save is the active profile's (`AlertsService.drop`, `AudioQueue.dropWaiting`).

## Gifts

- Only a profile with TikTok asks TikTok for its gift list (the user's call). `refreshTikTokGifts` (`src/main/helper/gifts.ts`) fetches it once a run, at startup or when TikTok first joins the active profile, unawaited by those handlers, and pushes `GET_GIFTS`, since pages ask only when they open. A failed fetch is tried again by the next trigger. Startup without a saved list awaits TikTok, and a profile without TikTok then loads none, with no warning.
- TikTok's list (`extra/gifts.json`) misses some, like other regions' gifts. `OverlayService.recordGift` saves the ones viewers send that aren't on it to `extra/custom-gifts.json`, shared by all profiles.
  - It saves nothing while TikTok's list is empty, since every gift would look missing.
  - After a failed save it writes nothing for `LOAD_RETRY_MS`, as emote saves do, so a file that can't be written isn't tried and logged on every gift.
  - A gift TikTok drops from its list is kept there too when a Studio element shows it or a Studio trigger picks it, the active profile's alerts, game actions, polls or wheel pick it (`pickedGifts`), or an overlay's settings do, or it would lose its name and picture.
  - What shows gifts reads both lists through `allGifts` (`services/overlay/common`), where TikTok's entry wins.
  - A file that's there but doesn't read is never written over, and a gift's details count as compared once a run only after their save went through.

## Page

- The row's summary is one sentence per trigger (`triggerSummary`), joined by `ROWS` (" · "), not "or": a trigger's conditions already hold commas and "or". A new condition goes in the editor and the sentence, never a column.
- No arrows between the row's columns, and sound and media aren't stacked in one column (the user's call). A long sentence wraps rather than hide a condition.
- The list has each group's alerts under its name, a field that renames it for all of them, then the ones in none: a new alert has to land by the bottom add button. A name that differs from another group's only by case joins that group (`groupNamed`).
- The editor's **Group** is beside **Name**: a row of its own would push a gift alert's dialog past the default window.
- A row without media keeps its **Copy overlay URL** slot, hidden and disabled, so the rows' actions line up.
- An empty `name` shows its place's default (`alertName`), counted when made, so after a delete two alerts can share one. The search keeps each alert's list index for that, and adding an alert clears it, since it would hide the new one.
- The alert's `volume` is the sound's or message's; a video has its own (`AlertMediaSchema.volume`), and another file keeps it. The duration carries over only from an image to an image, or the image after a video would show for the video's length.
- `AlertEditor`'s panel `min-height` is the gift Trigger tab's, the tallest, so the dialog doesn't move between tabs. The pickers render after it, so they open over it and Escape closes the picker first. With more rows than it holds, the Trigger tab scrolls inside it (`.scrolls`).
- A space between a picker tile's name and its length keeps the button's name "Clip 12s".

## Sounds

- The sound and media libraries are managed on **Alerts → Library** (`pages/Library`), not in Settings (the user's call), a tab each, newest first (the user's call); the pickers keep the stored order.
- The sound library is shared by all profiles (`settings.sounds`). Files in the `sounds` folder are named by a hash of their content (uploads) or URL (MyInstants); alerts store only the basename.
- Imports go through `importFile` (`src/main/helper/library.ts`), shared with the Minecraft pictures. Read sounds through `AlertsService.readSound`, which keeps paths inside the folder. The `upload` loop imports every file, then lists them with one store save.
- `handle` only checks that a library sound's file is there, without reading it.
- Sounds are up to `CACHE_MAX_FILE_BYTES`, so every sound added now is served from memory: `importSound` and `fetchSound` refuse bigger ones (`fetchSound` counts the bytes as they come). A bigger one saved before is read from disk only on `GET_SOUND_DATA`, one read shared by concurrent requests.
- MyInstants has no API; `AlertsService` scrapes its result list (`resultInstants`, which counts div tags so the trending list after it stays out). Only fetch `www.myinstants.com` URLs.
- `ALERT_AUDIO` carries a `key` (the file, or a `tts:` cache key), `repeat` and the cut. The window asks for a library sound's bytes (`GET_SOUND_DATA`) only for a key it hasn't decoded (Audio in `.claude/rules/renderer-state.md`); messages carry `data`.
- Queues: `alerts`, or with `simultaneous` `alerts:<alert id>` and `alerts:group:<group>`. `ALERT_CLEAR` stops every `alerts*` queue, or with an alert's `id` drops what waits in its own. Tests and previews (`useAlertTest`) use `alert-test`, so clearing never cuts them.

## Request numbering

- The page applies a `SET_ALERT_SOUND` reply only while that alert waits for one (`asked`, set by `onRequest` from a Browse or MyInstants download), even after the picker closed, so a library or TTS pick made since wins over a late reply. Media does the same with `askedMedia` and `appliedMedia`.
- `onRequest` numbers each request: `DOWNLOAD_SOUND`, `IMPORT_SOUND` and `IMPORT_MEDIA` carry it as `request`, and `SET_ALERT_SOUND` and `SET_ALERT_MEDIA` echo it, failures included. A reply applies only if newer than the last one applied for that alert (`applied`), and the picker shows only the newest request's failure.
- When the library's store file can't be written, the file still goes to the alert: the success reply comes first, then the `saveFailure()` one with the same `request`, which the page ignores and the picker shows. `upload` adds a listed file again for the same reason, counting only new ones.
- The counter is module-level (`requests` in `pages/Alerts`), one for sounds and media, so a reply from before leaving the page can't beat a newer request.
- `asked` and `askedMedia` are cleared on `useEditableSettings`'s `switched`, since a cloned profile has the same alert ids.
- `useAlertTest` numbers `TEST_ALERT` with its own module-level counter, so a late reply for a test restarted on the same id, or one from before the page left, is dropped.

## Removing sounds and media

- `REMOVE_SOUND` and `REMOVE_MEDIA` take the file out of its library, then off every alert in every profile (`StoreManagerService.removeFromAlerts`, `.claude/rules/store.md`) and every Overlay Studio element (`.claude/rules/studio.md`), then delete it. A failed write keeps the file.
- Main sends `ALERT_FILE_REMOVED`, and the Alerts page and Studio's editor clear the file from what they show, so their next save doesn't bring it back.
- A sound whose file can't be deleted still leaves the library, with a warning (`SOUND_REMOVE_FAILED`).

## Cuts

- An alert's sound is `AlertClipSchema`: the library's `{ name, file }` plus `start` and `end` (null plays to the end, and an end at the sound's end saves null). The library and the games overlay's pictures stay `AlertSound`.
- A library pick or a `SET_ALERT_SOUND` reply goes through `soundClip`: another file plays whole, the alert's own file keeps its cut. Files are never changed.
- The part is `cutPart`'s. Lengths shown for a cut go through it too, so they match what plays.
- `AudioQueue` passes `start / speed` and `(end − start) / speed` to `GrainPlayer.start`, which reads the offset in played seconds, so the part starts at its cut at any speed.
- A cut end fades over `CUT_FADE` on its own `Gain` node, so `setItemGain`'s ramps can't cancel it. A cut start needs nothing, as the grains fade in.
- Videos are cut the same way (`AlertMediaSchema` spreads `CUT`; images ignore it). `setMedia` keeps or drops the cut as `soundClip` does.
- The overlay page loads the video at `#t=<start>` but ends it by its own `currentTime`: a fragment's end is checked only every 250 ms. The `duration` timer hides only media that isn't playing, since a video starts after its turn begins, which ended cuts early.
- It draws the playing video into a canvas no one sees (`keepDrawn`), or its picture freezes on a page the browser counts as hidden (`.claude/rules/studio-stage.md`, Video and sound).
- The waveform (`SoundCut`) decodes `GET_SOUND_DATA { file }`'s bytes under the file's name, `ALERT_AUDIO`'s key, so the editor and the alert share one decode. A decode that ends after the tab's sound changed is dropped, its failure too.

## Text-to-speech

- `tts` wins over `sound` if both are set.
- `TTSService.prepareText`'s third argument limits an alert message's banned words to the event's values. A message that reads `{comment}` or `{translation}` is skipped when that value is over **Max message length**, as in chat TTS (`.claude/rules/tts.md`), Overlay Studio's messages too. `AlertsService.speak` caches the audio in the sound LRU under a `tts:` key. Live alerts make their messages on a `TaskQueue` per window queue, with the TTS page's cooldown and the alerts' own queue length: one for all held a gift's message behind a busy chat's.
- A viewer on the TTS page's block list loses only the message (the user's call), checked with `isBlocked` on `eventUser`. The alert plays its sound, or its media alone; one with only a message plays nothing. Banned words still skip the whole alert. The allow list and the roles stay chat-only.
- What's said leaves out the variables its event lacks (`formatAlertMessage`'s `spoken`): on an Or row the voice read “{gift}” out.
- Alert queues are shared, so speed and pitch travel per sound on `ALERT_AUDIO.filters`, overriding the queue's.
- `{translation}` (Chat and Emote) is the chat's translation, or what the viewer typed without one (`messageValues`); when it's offered: `.claude/rules/translation.md`.
- `{count}` in a gift alert's message is the streak's total, not TikTok's `comboCount`. It isn't offered on every gift; a message that has it gets the count so far. One event that adds several gifts makes the message once and sends one `ALERT_AUDIO` with `repeat`.
- `_generate(..., false)` doesn't log a live alert's failed message; previews (`speak`) log their own, which `speakTest` counts on. `speak`'s `live` (Overlay Studio's messages) speaks as a live alert: unlogged, cached, failed at once by a paused engine.
- A TTS test (`TEST_ALERT`'s `tts` branch) fills the message with a sample from the `platform` it carries, which every caller resolves: the row's own, else the profile's first that sends its event (`samplePlatform`). Without one it's TikTok's (Music change).
- `AlertsService.clear` runs wherever `ALERT_CLEAR` is sent. It forgets the gift streaks too, since their ends may be missed, except where Firing says.

## Media

- The media library is shared by all profiles (`settings.media`), files in the `media` folder named by a hash of their content, up to `MEDIA_MAX_BYTES`.
- No SVG: opened from the overlay server, its scripts would run there.
- **Add from URL** (`ADD_MEDIA_URL`, `AlertsService.downloadMedia`) takes only links `isWebPageURL` takes, so never one to Tokio's own server port.
  - It goes by the file's first bytes (`sniffMedia`), not the link's extension or content type, so a page, an SVG or a script never reaches the folder. An MP4's brand is read too: AVIF and HEIC photos and M4A audio start like one and would show nothing as `.mp4`.
  - `_download`, shared with `fetchSound`, counts the bytes as they come and cancels the body on any refusal, or it would hold its connection until the timeout.
  - The reply carries the link, so the Library's modal ignores another's (MCP's `add_to_library` sends them too). The modal shows the failure, with `notify: false`: every refusal shares one code, so a second notice within `DEDUPE_MS` would be dropped.
- Media is never cached or sent over IPC.
- Each alert's overlay (`getAlertOverlayURL(id)`) is one page (`services/server/alert.html`) at every id. Nothing is stored for it, so deleting, cloning or importing alerts needs no cleanup, and cloned profiles share their alerts' overlays.
- Embedded in an Overlay Studio page, it also shows the `tokio:alert:media` that page posts (a Studio Test, `.claude/rules/studio-stage.md`), only from its parent and its own origin.
- The media folder is mounted at `/alerts/media/` (`express.static`, so videos get byte ranges), and the sounds folder at `/alerts/sounds/`, only for Overlay Studio's sound elements (`.claude/rules/studio.md`), never as a browser-source link.
- The window's queue times the media, so it shows with the alert's sound and waits its turn: the item's place lasts `max(sound length / speed, duration)` (`minDuration`), and a media-only alert holds a silent place (`AudioQueue.wait`). `queueAlert` emits `SHOW_ALERT_MEDIA` with the delay as the alert's player is built, never as it's queued: main keeps the timers, which would go on alone if the window died. `clear` drops the ones still running.
- Migration: `withSavedMedia` gives media saved without a volume the alert's, and cuts a video saved before cuts at its old `duration` unless its old `match_video` was on.
- Media shows without its alert's sound when that's missing or can't be decoded, and when its voice fails or has nothing to say (`showAlone`). Only a message the TTS settings block skips it too. Its own file missing on disk (a profile from another computer) shows nothing.
- A video's place lasts `VIDEO_START` past it: it loads and seeks only once its turn comes, and the next alert cut its end off.
- When no page gets an alert's media, `onMediaUnseen` has `init.ts` say so: at once on a Test (an AI's too, told by its `alert-test` queue), now and then on a LIVE, as some never put it on stream. A Test with media lasts until its place ends, not its sound, and hides it when it's stopped or replaced, or its page is left (`HIDE_ALERT_MEDIA`).
- An HEVC video, as phones record them, plays only its sound in a streaming app, with no error, while Tokio's windows show it. So `hevcOf` reads each new MP4 for one and warns.
- A GIF asks for its file under another query each time: `.claude/rules/studio-stage.md`, The stage.
- The **Image or video** tab sets a video's duration to `cutPart` of the length its preview read, so a file browsed while the tab isn't shown shows for `MEDIA_DURATION` until it is. A video of unknown length (some recordings don't say it) can't be cut and keeps a typed Duration.

## tokio-media:

- The windows load library files from `tokio-media:` URLs (`getMediaPreviewURL`, `getSoundPreviewURL`). `mediaFile` (`src/main/helper/preview.ts`) serves only a library's own kinds of file, right in its folder.
- Videos and sounds come in the parts their players ask for (`videoResponse`): Chromium seeks only in media served in parts, and net.fetch of a `file:` URL answers a Range with the whole file, so cuts couldn't seek nor a thumbnail's `#t=0.1` show its frame.
