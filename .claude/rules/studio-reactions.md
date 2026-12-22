---
paths:
  - "src/main/services/studio/**"
  - "src/main/helper/studio*"
  - "src/main/events/pages/studio*"
  - "src/common/util/studio*"
---

# Overlay Studio's reactions

Builds on `.claude/rules/studio.md` (the data). How `StudioService` (`src/main/services/studio`) turns live events into reacts, numbers and views.

## Reactions

- Each element and group reacts on its own. Its `when` is `always`, `event` (hidden until its trigger, then `seconds` with its `entrance`, then its `exit`), `animate` (shown, plays its `animation` on each trigger) or `loop` (shown, plays its `idle` forever, no trigger). `reactsToEvents` is the one check for a trigger, so a loop never counts as reacting, nor does an embedded alert.
- `StudioService.handle` runs `streakOf` once per event, counts the counters, then `matchesTrigger` per reacting group and element, each group just before its elements, as alerts do (`.claude/rules/triggers.md`). The first of `triggersOf(item)` that matches wins; a goal never matches an event. A group's react carries only its id (`StudioReact.element` names either) and keeps nothing.
- On Like an element reacts each time the likes from every viewer pass another `likes_every`, the rest carried over, at most once per event, counted per element of each overlay, as game actions count them (the user's call). That counting applies only when the trigger that matched is a Like, the only kind that can match `LIKE`.
- A viewer's picture offers only the triggers a viewer sends (not Envelope, Super Fan Box or Music change) and the event Whens (the user's call).
- A gift or emote element shows one picked (an emote from the saved ones) or, with none (`gift: null`, `emote: null`, a new one's default), what its event sent; that choice offers only the Gift or Emote trigger and the event Whens, and sets both (the user's call). `sentPicture` reads the gift's `image`, or the emote its trigger names (else the first), for the react and, kept, for the view. Emote samples (`generateEmoteChatSample`) always hold an emote, in their platform's ids.
- It keeps each element's last event values and viewer until Tokio quits, so a reloaded page shows them. `kept(overlay, element)` returns them only while the type of the trigger that matched is still one of the element's triggers. What it keeps (values, Test samples, like counts) goes by overlay id, then element id: a duplicate holds its source's element ids. Before the first event, the trigger's variables read `""`.
- Hidden elements, and those of a hidden group, still react and keep their values: their page ignores reacts for elements it doesn't draw, and they have the latest event when they show again.
- **Delay** (`delay`, 0 to 10 s) waits in main, not on the stage: views come with every numbers push, so if main kept the event at once, a wait on the stage would show an animate text's new words before it moves. When it plays it keeps the event, sends the react and reads the numbers then.
  - A match during the wait changes the event it will show but never restarts the wait (the user's call: a busy chat would hold it back for good). A react with no event (a group's, a goal's) doesn't replace one waiting.
  - Its timer catches and logs its errors: services don't know the notifier.
- On stream, a react for an element or group that shows on an event, while it's on screen or leaving, waits its turn: it comes in with its own values once the one before has left (the user's call, replacing a restart on each, which kept a busy trigger's video on its first second). Each element and group has its own queue for all its triggers, and each page its own.
  - Its `queue_length` (**Max queue length**, 0 to `STUDIO_MAX_QUEUE`) caps the reacts waiting, newer ones dropped; 0, the default, is no limit, except that a Like's react is dropped while `LIKE_QUEUE` (10) wait (the user's call: likes come by the hundred). Main marks those (`like` on the react, from `handle()` only).
  - An `animate` element still plays its animation again from the start on each (the user's call). Sound elements and embedded alerts don't queue: an alert already queues its own media.
  - In the editor a react still restarts it, so a Test shows at once.
- `clear()` on `DISCONNECTED` drops the gift streaks, like counts, counters, goals reached, the lists' rows and the reacts waiting, not the kept values. `startLive()` on `CONNECTED` drops the counters, goals reached and the lists' rows. A drop the connector recovers from sends neither (`onReconnect`), so it keeps them.

## Sound messages

- A sound element's message is made in main when it plays, after the Delay (so a match during the wait still changes it), as a live alert's (`AlertsService.speak`'s `live`), and goes base64 in the react's `speech`; a library sound's react is the plain `{ element }`.
- A message plays only on the element's own event trigger (the user's call): never on a goal or its group's entrance, which have no values to fill. A sound's When is only always or event, a message's event alone (the editor's choice; MCP refuses the rest). Pause, Stop TTS and the Alerts switch don't touch it (the user's call).
- None is made while no page of the overlay is connected (`setSpeaker`'s `connected`; the user's call), or while the sound or its group is hidden in every view (`unseen`): a paid engine would bill what nobody hears.
- One is made at a time per overlay and element (`_saying`): a match meanwhile waits, the newest replacing it. `clear()` and `forget()` drop one being made.
- A viewer on the TTS block list, or banned words, make none (skipped, no react). A failure warns `main.init.studioSpeechFailed` per element once in `REPEAT_NOTICE_MS`.

## Embedded alerts

- An embedded alert shows its alert's image or video whenever the alert plays, whether the streamer uses the alert's own overlay or not: main sends an alert's media to every page connected with its id.
- It has no trigger of its own (the user's call): its When is always or event, which shows it as its alert's media shows. `AlertsService.showMedia` tells `init.ts` (`onMediaShow`), and `alertPlayed` reacts each embed of that alert set to event with `{ element, seconds }`, the media's `duration`, in place of its own seconds. Its triggers, goals and delay are ignored, and one saved moving or looping before shows always (`whenOf`, in the view and the editor), with nothing rewritten.
- A Studio Test, the whole overlay's or the embed's own, whatever its When, shows the media at once in that Studio overlay alone, without the alert's sound, which plays only when the alert itself fires (the user's call: Studio sounds are Sound elements). Main builds it with `mediaShow` (the checks an alert's turn uses) from the active profile's alert and sends it in the react's `media`.

## Test

- Test plays every reacting element and group once, elements with their first trigger's sample (a goal's has none), on the editor's stage and on stream too (`TEST_STUDIO_OVERLAY`, `StudioService.test`), like the Overlays page's and the games overlay's (the user's call).
- With an `item` (`testedItems`) it plays one group with its elements, or one element: with its group too when that group waits for an event, since on stream the group keeps it hidden until its own react. The reply stays `STUDIO`, with no item id: nothing reads it.
- A sound element plays its own Test whatever its When (`testPlays`), an Always one as a plain `{ element }`; the whole overlay's Test still plays only what reacts.
- `Samples` keeps one sample per trigger type and platform (`samplePlatform`), so the elements one event sets off show the same viewer. A gifters list samples its own platform's gifters; the other lists take turns among the profile's platforms that send their event.
- On stream it waits each item's delay like an event, so `onReact` sends its reacts, not the handler. The editor makes a sound's message itself (`spoken`): its `TEST_ALERT` hands the audio to `testSpeech`, which sends it after the item's delay while a page is connected. MCP's test sends neither, so main makes it, as on an event.
- Each element keeps its sample (`_tests`) for its seconds and a second for its exit, or until a real event reacts it (the user's call): views come on every numbers push, which would show the real last event at once. Then a reload shows the real last event.

## Lists

- `gifters`: this LIVE's top gifters on its `platform` (TikTok's by default, so older overlays stay as they were), in its money and only those who sent some (`historyService.topByPlatform()`). Each currency ranks on its own.
- `giftsubs`: its top sub gifters on Twitch, YouTube or Kick (`topSubGifters()`), money and gifted subs topped apart, as Home does.
- The newest followers, gifts or chat messages, which `StudioService.handle()` keeps, `STUDIO_MAX_LIST_ROWS` of each, one set for every overlay (they're the LIVE's). Not read from Home's feed, whose settings hide kinds of events. A gift goes in once, when its streak ends (`repeatEnd`), with the streak's total; a chat of emotes alone (blank `content`, as the connector sends it) doesn't. A viewer who follows again moves up instead of taking a second row, matched by the name shown, since TikTok's picture links change.
- Every list is empty while not LIVE.

## Live numbers

- Any text shows the LIVE's numbers (`STUDIO_NUMBERS`: `{coins}` is TikTok's, `{kicks}` Kick's `KICKS`, `{giftsubs}` Twitch's, YouTube's gifted memberships and Kick's), `{superchats}` as US dollars (a dash until the rates load). `fillStudioText` fills them, then the counters, then the event's values in one pass (names checked with `Object.hasOwn`), so a viewer's comment that says `{likes}` stays as typed.
- **Counters** (the user's call): up to 10 per overlay (`counters`, `{ name, trigger }`), which texts show as `{name}`. `handle()` counts them per overlay and name, in memory: a gift adds `added` with `every_gift`, else `total` (without it a streak matches only at its end, where `added` is just the last increment), a Like its likes, any other event 1. They read 0 while not LIVE, like `{coins}`.
- **Goals**: a `GOAL_TRIGGER` trigger (Studio's only) watches `number`, a LIVE number but uptime, else the overlay's counter of that name, else 0. `goals(overlays, numbers)` runs in the numbers throttle, before the views go: it reacts each item once per LIVE per overlay, item, number and goal (a changed goal can be reached again), the first time the number is at or past it, through the same delay. It takes a function, so a delayed goal reads the numbers when it plays. It shows the item's kept event again, so a `{username}` text doesn't empty.
- `registerStudio` (`src/main/events/init.ts`) is registered after `registerStats` and `registerSession`: the connector runs listeners in order, synchronously, so the stats and the LIVE session already hold the event when the studio reads them.
- One listener per trigger serves the reacts, the counters and the numbers (GIFT and CHAT have many listeners already; Node warns past 10). `MUSIC_CHANGE` comes from `music.onSongChange`, once per song as alerts take it.
- On every trigger (a counter can count any), `ROOM_USER` and `CONNECTED`, a throttle (`STATS_THROTTLE_MS`) runs the goals, then re-sends the views of the overlays that show a number, one of their counters or a list (`showsNumbers`), built when it fires. `history.onChange` does too, for a new top gifter. `DISCONNECTED` cancels it, so a late push can't show the LIVE's numbers over the zeros, and sends them at once.
- `{uptime}` ticks from main, once a second, only for the overlays whose texts show it (`showsUptime`). Not a clock on the page: OBS on another PC has its own.
- The editor shows `SAMPLE_NUMBERS`, never the LIVE's (`liveNumbers`).
- Views are also re-sent on `SAVE_STUDIO_OVERLAY` (even when the write failed), on `onLanguage`, after a gift refresh and after `recordGift` saves a gift TikTok's list misses, after `REMOVE_SOUND` and `REMOVE_MEDIA`, and after `REMOVE_OVERLAY` and `INSTALL_OVERLAY`, since an embed's resolution changes.

## Messages

- The page connects with the socket id `studio:<id>` (`studioSocketId`); `onConnect` sends it its view.
- `tokio:studio` (`{ view, other }`) and `tokio:studio:react` are private to the page like `tokio:timer` (not in `TokioPayload`). A react's `speech` reaches every page of the overlay; a long SAPI message is about 1 MB of base64.
- `other` is a two-view overlay's second view, built with the same deps from `otherView`, else null. Both views' pages share the socket id and get both: `onConnect`, the sends and the reacts need nothing per view, at the cost of a doubled payload for two-view overlays only.
- A removed overlay, or an id main doesn't hold, gets `{ view: null, other: null }`, which clears the page.
