---
paths:
  - "src/main/services/polls/**"
  - "src/main/events/pages/polls.ts"
  - "src/main/services/server/polls.html"
  - "src/main/mcp/tools/polls.ts"
  - "src/common/polls/**"
  - "src/common/schemas/polls.ts"
  - "src/common/types/polls.ts"
  - "src/renderer/src/pages/Polls/**"
---

# Polls and giveaways

**Tools → Polls and giveaways** (`pages/Polls`) runs polls viewers vote in; giveaways, a wheel, predictions and points come in later PRs. `PollsService` (`src/main/services/polls`) holds the active profile's settings (`Profile.polls`) and what runs, in memory only. Its overlay is served at `/polls/` (`POLLS_PATH`, `NOTE: DO NOT CHANGE`), one browser source.

## The user's calls

- Gifts count only as poll votes and wheel spins. Joining a giveaway for a prize stays free, by chat: a paid chance at a prize is a lottery, which TikTok's LIVE rules ban.
- Its own page at its own URL, which Overlay Studio embeds like the countdown; no Studio element kinds.
- Points are kept per profile across LIVEs, with a reset for everyone, and come with predictions, `!gamble`, `!slots` and `!duel`.
- Tokio can't write in chat on any platform, so every answer to a command shows on the overlay.

## Polls

- How viewers vote (the user's call): `chat`, a message that's only an option's number, on any platform, one per viewer and their last counting (keyed by `userId`, else platform and handle); `both`, that plus what viewers send; `paid`, only what they send, a typed number still choosing where it goes. Votes count only while it's open.
- What viewers send is about a cent a vote, with nothing to set (the user's call): a TikTok coin, a Twitch Bit and a Kick are 1, a Super Chat dollar 100 (`usd`, rounded; none without it).
- A cheer, Super Chat or Kicks votes for the first whole number in its message that names an option, else the viewer's last typed option. A TikTok gift votes for the option whose own gift it is, else the last typed option; with neither, nothing. A typed number moves only later payments.
- Every gift goes through `GiftStreaks`, even while no poll is open, so a streak begun before Start counts only what follows; a gift without a currency (YouTube's) adds nothing. The streaks key by handle and the voters by `userId`: keep the two apart.
- Start runs the saved setup, trimmed, blank options left out. It refuses fewer than two options, or, while sending counts, a gift on two options (`AppFailure`, a warning), so the page's Start is never disabled. A gift is optional, and the page clears one with its own button, since `GiftSelect` can't unpick. The overlay shows an option's gift only while the profile has TikTok. Starting replaces what runs.
- End keeps the result `POLL_RESULT_MS` (20 s). Cancel, which the page calls Hide once it ended, clears it at once. A profile switch (`load`) and a restart drop it, and Home's Pause doesn't stop it.
- `SET_POLLS_SETTINGS` takes the profile file before the write and calls `setSettings` only if that profile is still active, so a switch during the save can't put the old profile's settings in memory. A running poll keeps the setup it started with.
- On the connector, ServerService's included, CHAT and GIFT have 9 listeners, CHEER and KICKS 7, SUPER_CHAT 8, and Node warns past 10 (an init test checks all five). Later activities share `registerPolls`' one listener per event.

## The board

- `createPollsBoard` (`src/common/polls/board.ts`, type imports only) draws the cards on stream (`polls.html` inlines it as `TokioBoard` through `?script`, with `overlay.css` and Archivo), in the page's previews and in Overlay Studio's editor, so they can't drift. Main writes every text (`pollsView`, `src/common/polls/view.ts`, which the preview runs too); the board only draws.
- The root's size is `--polls-base × --polls-size`. The host sets `--polls-base` as the size at 100% (the page `4.6vw`, the preview 4.6% of its box, Studio's editor `4.6cqw`); the board sets `--polls-size` from the look. The page's preview is a vertical stream's width (420 px) over a wash, since a Panel card vanishes on a Panel; its rule needs two classes, as the board's own `.polls-board` loads later.
- Pages count `remaining` down on their own clock: OBS may run on another PC. Main pushes only on changes.
- The board follows the served pages' Chromium 103 rules, in the app's previews too. There's no `@starting-style`, so the enter fade is a keyframe animation and the exit a timer (`animationend` never fires with reduced motion). A span needs `display: block` before `height` or `transform` apply. An author `display` beats `[hidden]`, so `overlay.css` declares it again.
- The quieter colors (muted, fill, track) are the text color's hex with an alpha (`pollsLookView`), since 103 has no `color-mix()`.

## MCP

- The `polls` tool's `activity` (only `poll` now) is where giveaways, the wheel and predictions join.
- The `polls` section saves through `SET_POLLS_SETTINGS`. It refuses gift ids in neither TikTok's list nor the custom gifts (saved ones pass), and since that check awaits, it takes its own `guardProfile` first. It doesn't `pushProfile`: the page follows the POLLS push.
