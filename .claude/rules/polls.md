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

- Each platform has its own way to vote, its `mode` (the user's call): `chat`, a message that's only an option's number, one per viewer and their last counting (keyed by `userId`, else platform and handle); `both`, that plus what its viewers send adding votes for the option they typed; and TikTok's alone, `gifts` (**Sending only**): each option's gifts add their votes to it, and typing counts nothing on TikTok. Votes count only while it's open.
- What's sent counts at its platform's `rate` (the user's call, "100 Bits will be 1 vote"): every `every` coins, Bits, Kicks or Super Chat dollars are worth `votes`, so a payment adds sent / every × votes. Counts keep their fractions and only the view rounds the total. A payment worth no votes is dropped, and a Super Chat without `usd` adds nothing.
- A cheer, Super Chat or Kicks votes for the first whole number in its message that names an option, else the viewer's last typed option. TikTok on `both` adds by `tiktok.counts` (the user's call): `coins`, any gift's coins at its rate; `chosen`, only the gifts in `tiktok.chosen`, each adding its own `votes`; either for the last typed option. On `gifts`, an option's `gifts` add to it, whatever was typed. Other gifts count nothing, and every gift starts at 1 vote (the user's call). The page's `GiftMultiSelect` can't list a gift twice and MCP refuses it; the service takes the first. A typed number moves only later payments, and payers are keyed as voters, so a Twitch cheer doesn't follow a number typed on TikTok.
- Every gift goes through `GiftStreaks`, even while no poll is open, so a streak begun before Start counts only what follows; a gift without a currency (YouTube's) adds nothing. The streaks key by handle and the voters by `userId`: keep the two apart.
- Start runs the saved setup, trimmed, blank options left out. It refuses fewer than two options, or, on a profile with TikTok, TikTok on `both` with `chosen` and none chosen, or on `gifts` an option without gifts or a gift on two options (`AppFailure`, a warning); otherwise gifts don't matter. `startPoll` takes the platforms, which the handler reads, and the page's Start is never disabled. Starting replaces what runs.
- End keeps the result the setup's `result_seconds` (20 by default), or until it's hidden with 0. Cancel, which the page calls Hide once it ended, clears it at once. A profile switch (`load`) and a restart drop it, and Home's Pause doesn't stop it.
- `SET_POLLS_SETTINGS` takes the profile file before the write and calls `setSettings` only if that profile is still active, so a switch during the save can't put the old profile's settings in memory. A running poll keeps the setup it started with.
- On the connector, ServerService's included, CHAT and GIFT have 9 listeners, CHEER and KICKS 7, SUPER_CHAT 8, and Node warns past 10 (an init test checks all five). Later activities share `registerPolls`' one listener per event.

## The page

- A rate's sentence ("Every [100] Bits are worth [1] vote") is `rich()` around two `NumberInput`s, its plural form following the saved numbers. Every form of a `polls.setup.rate.*` text keeps `{every}` before `{votes}`: `rich()` keys its pieces by position, so a swapped translation would remount the field being typed in.
- **How viewers vote** has a tab per platform of the profile's on top, each with that platform's ways to vote and what its sending adds (the user's call), and no tab row for one platform, as `PermissionsSection` does. TikTok's tab holds the chosen gifts and each option's gifts, so the options list stays text only.
- The overlay's instructions are the streamer's own (`help`), the automatic ones while it's empty, or none with `show_help` off (the user's call); who won shows once it ends either way. The automatic ones name platforms only when TikTok is on `gifts` and others type (`voteGiftsOrType`, `voteGiftsOrBoth`), since TikTok's viewers can't type then.
- With `option_colors`, an option without its own `color` takes its place's (`pollOptionColor`), resolved at Start before blank options leave, so skipping a blank one doesn't recolor the rest. With `sort`, the view lists the rows by votes, a tie in the options' order; each row keeps its option's number, so typing still picks the same option (the user's call).
- Gifts take turns, one at a time, every `TURN_MS` (the user's call: a list of every gift filled the card): the chosen gifts after the instructions, and each option's gifts after its label, or in its chip in place of its number while nobody types (`giftChips`, TikTok on `gifts` alone). Every turn on the board moves in step. Each `.polls-turn` stacks all its pictures and fades one in, so a turn never reloads a picture.

## The board

- `createPollsBoard` (`src/common/polls/board.ts`, type imports only) draws the cards on stream (`polls.html` inlines it as `TokioBoard` through `?script`, with `overlay.css` and Archivo), in the page's previews and in Overlay Studio's editor, so they can't drift. Main writes every text (`pollsView`, `src/common/polls/view.ts`, which the preview runs too); the board only draws.
- The root's size is `--polls-base × --polls-size`. The host sets `--polls-base` as the size at 100% (the page `4.6vw`, the preview 4.6% of its box, Studio's editor `4.6cqw`); the board sets `--polls-size` from the look. The page's preview is a vertical stream's width (420 px) over a wash, since a Panel card vanishes on a Panel; its rule needs two classes, as the board's own `.polls-board` loads later.
- Pages count `remaining` down on their own clock: OBS may run on another PC. Main pushes only on changes.
- The board follows the served pages' Chromium 103 rules, in the app's previews too. There's no `@starting-style`, so the enter fade is a keyframe animation and the exit a timer (`animationend` never fires with reduced motion). A span needs `display: block` before `height` or `transform` apply. An author `display` beats `[hidden]`, so `overlay.css` declares it again.
- The muted color is the text color's hex with an alpha (`pollsLookView`), since 103 has no `color-mix()`; the bars' colors are their own settings. `pollsLookView` turns the shape's settings into factors and em (`radius`, `bar`, `borderWidth`), which the board sets as CSS variables; what the card shows (`show_*`, `numbers`) is decided in `pollCardView`, which leaves out the texts the look hides.
- Rows are kept by `key`, their option's place, so a leader moving up keeps its node: the board moves it with `insertBefore` and slides it from its old `offsetTop` (FLIP), as 103 has neither `moveBefore` nor view transitions.
- The Look tab's preview sticks above its sections, so every change shows while the settings scroll under it.

## MCP

- The `polls` tool's `activity` (only `poll` now) is where giveaways, the wheel and predictions join.
- The `polls` section saves through `SET_POLLS_SETTINGS`. It refuses gift ids in neither TikTok's list nor the custom gifts (saved ones pass) and a gift twice in one list (on two options it's Start's to refuse), and since that check awaits, it takes its own `guardProfile` first. It doesn't `pushProfile`: the page follows the POLLS push.
