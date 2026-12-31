---
paths:
  - "src/renderer/src/hooks/**"
  - "src/renderer/src/context/**"
  - "src/renderer/src/helper/audio.ts"
  - "src/renderer/src/components/ProfileDropdown/**"
  - "src/renderer/src/router/Layout/**"
  - "src/renderer/src/pages/Settings/sections/ProfileSection.tsx"
---

# Renderer state, hooks and audio

## State

- If `LOAD_APP` fails, `AppProvider` still sends `SHOW_WINDOW`, showing only the title bar and "Tokio couldn't start". Toasts still work.

## Saving profile sections

- `useEditableSettings(section, onLoad?)` loads a profile section and saves it `SAVE_DELAY` after the last change, so quick changes go in one save.
- A change still waiting is sent on `pagehide` (not `beforeunload`, which can keep the window open), and dropped when another profile loads. A failed save reloads the profile.
- Nothing is saved before a profile has loaded, so the defaults it starts from never reach one.
- `onLoad(profile, switched)` runs on every load. `switched` is true for another profile than the last one (by `GET_PROFILE`'s `file`, so a rename isn't one), not a resync, so a page can drop what it waits for from the last profile.
- Each save names the profile it was made on (`file`), as an AI can switch profiles before the page hears of it. Main writes that profile's file, and does the rest only while it's the active one.
- What a field still holds until it's left (`useHeld`), and what a page saves only as it's left (`useClose`, Home's names), is saved by `closeSettings`: as the page (the router's `onBeforeNavigate`) or the window closes, or the user picks another profile. `dropHeld` drops what's held when another profile loads. `flushSettings()` leaves it alone: an AI's write calls it while someone types.
- Call `flushSettings()` before switching profiles: it sends the changes still waiting, which the new profile's load would drop, and the `useAutosave` fields still waiting, which main saves to whichever profile is active.

## Saving one field

`useAutosave(saved, save)` does the same for one field outside the profile, such as the keys in Settings.

- It saves `SAVE_DELAY` after the last change, and sends a change still waiting when the field unmounts, the window closes or `flushSettings()` runs (both hooks join one set through `useFlush`).
- It starts over when `saved` changes, except for main's echo of one of its own saves, which would undo what was typed since. Its fourth value counts those starts over: a version from elsewhere, or main's own copy after a failed save.
- It compares a change with the last value sent, not with `saved`: one undone before main answered was never sent.
- It keeps every value sent and not echoed yet, so several saves can be in flight: an echo settles that one and the ones before it.
- Its delay keys on `prevSaved`, which changes only when `saved` changes by value. So a parent that passes a new but equal object, like the countdown timer's pushes, doesn't keep restarting it.

## Audio

Audio plays through named `AudioQueue`s (`helper/audio.ts`) from `useAudio().getQueue(name)`.

- The context resumes on its own `statechange` (`context/audio`): Chromium stops the audio clock when its audio process dies, and what's queued, alerts' pictures too, would wait for good.
- `enqueue` adds a sound, `wait` a silent place that speed changes don't stretch. Both resolve to whether the item got its place.
- Items get their places in the order they came, however long each takes to decode; decoding starts at once.
- An item gets its time and its place when it's queued, but its player only `BUILD_AHEAD` before it starts: Chromium's audio thread processes every connected player, silent or not, and from about 2,000 waiting all of Tokio's sound broke up. So an item in `active` may have no `nodes` yet, and what changes a waiting item (volume, speed, pitch) must be kept on the item or the queue for `build` to read.
- A waiting item that came as bytes (a message) keeps them, not its decoded sound, which takes about 1 MB per 5 seconds and thousands can wait. `buildWaiting` decodes it again: never in a closure made in `enqueue`, which would hold the first decode too, nor with its `cacheKey`, or what's played would stay cached.
- The one build timer per queue reads `Tone.now()` again each time: timers go on while the audio clock stands still.
- A speed change never moves an item's time or its place, waiting or playing.
- `onScheduled(delay, duration)` runs as the player is built, so what it times, an alert's picture, goes with the queue when it's stopped or the window dies. It measures the delay until it's heard from `Tone.immediate()`: `Tone.now()` runs ahead by the look-ahead.
- `onEnded` runs at Tone's stop, and doesn't run when a queue is stopped. Tone emits stop up to its look-ahead before the end is heard, so a finished item's nodes are disposed `lookAhead + CUT_FADE` later.
- `maxQueueLength` counts playing and waiting items, and decodes in flight, so a full queue never decodes, or fetches.
- Sounds with a `cacheKey` are decoded once for every queue, kept in an LRU of decoded audio (`DECODED_CACHE_BYTES`).
- A loader (`() => Promise<bytes>`, a library alert sound's `soundData`) runs only on a cache miss, and its entry is set first, so copies and concurrent items share one fetch and one decode.
- Eviction never drops the sound just decoded or ones still decoding, and keeps evicted buffers weakly (`WeakRef`) for reuse while a player holds them.
- `forgetDecoded(cacheKey)` drops one that won't come again soon, such as an alert message; players that have it play on.
- `start` and `end` play a part of the sound, see Cuts in `.claude/rules/alerts.md`.
