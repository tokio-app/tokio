---
paths:
  - "src/main/services/polls/**"
  - "src/main/events/pages/polls.ts"
  - "src/main/mcp/tools/polls.ts"
  - "src/common/schemas/polls.ts"
  - "src/common/types/polls.ts"
  - "src/renderer/src/pages/Polls/**"
---

# Polls and giveaways

**Tools → Polls and giveaways** (`pages/Polls`) runs polls, giveaways and a wheel. `PollsService` (`src/main/services/polls`) holds the active profile's settings (`Profile.polls`) and what runs, in memory only; past giveaways' winners are kept in `winners/<profile file>`. Its overlay is one browser source at `/polls/` (`POLLS_PATH`, `NOTE: DO NOT CHANGE`), its own page, which Overlay Studio embeds like the countdown; no Studio element kinds (the user's call). The board that draws it is in `.claude/rules/polls-board.md`.

- Tokio can't write in chat on any platform, so every answer to a command shows on the overlay (the user's call).
- Still to come (the user's calls): predictions, `!gamble`, `!slots` and `!duel`, with points kept per profile across LIVEs and a reset for everyone.
- Every activity shares `registerPolls`' one listener per event: CHAT and GIFT are close to the 10 where Node warns (an init test checks).

## Settings

- `SET_POLLS_SETTINGS` calls `setSettings` before the write, as the timer's handler does: the page sends Start (or Open, or Show) right after its save without waiting, and MCP's flush ends while the page's save still writes, so a later read must see it. A failed write puts back the settings from before, unless a newer save or a load replaced them meanwhile (by identity).
- Startup loads the settings only when the profile reads, so `ready(store)` loads them later: GET_POLLS, the control handlers and MCP's `polls` read call it. Until it's true SET_POLLS_SETTINGS refuses and MCP's read fails, since the page and MCP would show the defaults and a save would write them over the profile's setup.
- What runs keeps the setup it started with. A profile switch (`load`) and a restart drop it, and Home's Pause doesn't stop it.

## Polls

- Each platform has its own way to vote, its `mode` (the user's call): `chat`, a message that's only an option's number, one per viewer and their last counting (keyed by `userId`, else platform and handle); `both`, that plus what its viewers send adding votes for the option they typed; and TikTok's alone, `gifts` (**Sending only**): each option's gifts add their votes to it, and typing counts nothing on TikTok.
- Votes, payments' messages, the giveaway's keyword and the wheel's command are read after NFKC, as Japanese and Chinese keyboards type "２" and "！join".
- What's sent counts at its platform's `rate` (the user's call, "100 Bits will be 1 vote"): a payment adds sent / `every` × `votes`. Counts keep their fractions, each sent rounded to 6 decimals (`_pollRun`) so float noise (0.1 × 3 is 0.30000000000000004) can't turn a tie into a win, and only the view rounds the total. A Super Chat without `usd` adds nothing.
- A cheer, Super Chat or Kicks votes for the first whole number in its message that names an option, else the viewer's last typed option. A typed number moves only later payments, and payers are keyed as voters, so a Twitch cheer doesn't follow a number typed on TikTok.
- TikTok on `both` adds by `tiktok.counts` (the user's call), for the last typed option: `coins`, any gift's coins at its rate; `chosen`, only the gifts in `tiktok.chosen`, each adding its own `votes`. Every gift starts at 1 vote (the user's call).
- Every gift goes through `GiftStreaks`, even while no poll is open, so a streak begun before Start counts only what follows; a gift without a currency (YouTube's) adds nothing. The streaks key by handle and the voters by `userId`: keep the two apart.
- Start refuses fewer than two options and, only on a profile with TikTok, gifts that couldn't vote: `chosen` with none, or on `gifts` an option without gifts or a gift on two options. The page's Start is never disabled: the refusal is a warning that says why.
- End keeps the result `result_seconds`, or until it's hidden with 0. Cancel, which the page calls Hide once it ended, clears it at once.

## Giveaways

- Joining stays free, by chat, and gifts count only as poll votes and wheel spins (the user's call): a paid chance at a prize is a lottery, which TikTok's LIVE rules ban.
- A giveaway has who can join (`roles`), an entry time, 1–10 winners with Redraw and a winners list per profile, and picks its draw: names rolling, a wheel of the entrants, or eliminations, entrants knocked out until the winners are left (the user's call).
- An entry is the keyword alone, in any case, once per viewer (keyed as voters).
- Draw works while entries are open: it closes them first. Draws use `node:crypto`'s `randomInt`, never `Math.random`. A redraw picks only entrants who never won this giveaway, the replaced winners included.
- A draw's `shown` is its winners plus others from its `pool` (every entrant for a draw, the ones who never won it for a redraw), so a redraw shows no current or replaced winner. `picks` finds the winners in it by identity, since nicknames repeat, and `out` is every other index in knockout order. They and `winners` are set before the phase turns "drawing", since the board settles on them.
- One timer runs at a time: the entries' time, then the draw, then `result_seconds`, which a redraw restarts once its own draw ends. With `auto_draw`, entries that close on time draw at once, or only close with nobody in; a timer can't notify, so a failed winners save there only logs.
- `skip_winners` takes the past winners when it opens, by platform and lowercased handle (empty handles left out).
- GIVEAWAY_CONTROL's `winner` is a 0-based place; MCP's `place` counts from 1.

### The winners list

- `WinnersList` keeps the newest 500 per profile. A winner is added when the draw starts, so a cancel during the draw keeps it, and a redraw replaces the replaced winner's entry.
- It saves on every change. A failed save throws `saveFailure()` and the draw stands. It's tried again before a profile switch (`saveWinners`), which is refused when it fails again: the switch would lose the winner, and `skip_winners` would let them win again.
- With nothing to save, or no file loaded, `saveWinners` gives how the last save went, so a winners file that didn't load never blocks a switch. A file that doesn't load saves nothing until another load (`WINNERS_LOAD_FAILED`).
- `loadWinners` pushes only when the list changes: a push on every load at startup broke an init test.

## The wheel

- It spins from the Spin button, a command (`!spin`), what viewers send and a Twitch reward (its title trimmed, in any case), and each segment has a chance, 1 by default (the user's call).
- Spins count only while it's shown, and Hide drops the waiting ones; up to 50 wait. A viewer's command cooldown starts only when their spin got in, so a dropped one can be tried again. A result is recorded when its spin stops, so the page never shows it early.
- With `remove`, the segment it landed on leaves when its result's time ends, never the last one; results keep the text they recorded, and Show restores the setup's list. With `only_spinning` the run is `away` between spins and `pollsView` leaves its card out; `BoardPreview` passes `away: false`, so the tab still shows it. Results clear on Show and on a profile switch, and stay after Hide.
- Payments keep a carry per platform and viewer and spin `floor(carry + 1e-9)` times, since sums like 0.1 × 3 can land just under a whole number. Chances are scaled to millionths for `randomInt`, so one set outside the page's 0.01 (MCP, a hand-edited file) still wins as often as its wedge shows.

## The page

- A rate's sentence ("Every [100] Bits are worth [1] vote") is `rich()` around two `NumberInput`s. Every form of a `polls.setup.rate.*` text keeps `{every}` before `{votes}`, and of a `polls.wheel.rate.*` one before `{spins}`: `rich()` keys its pieces by position, so a swapped translation would remount the field being typed in.
- Each tab's preview shows its own card (`BoardPreview`'s `card`), live else a sample. Look's has tabs of its own to pick one, so the page holds two tab panels there.
- **Who can join** and **Who can spin** offer the roles a Chat row offers on the profile's platforms (`rowRoles`, `.claude/rules/triggers.md`).
- Every POLLS push carries the past winners, up to 4 times a second while votes come in, so `WinnersSection` is memoized on each entry's `at`: a redraw replaces an entry in place with a new `at`, which the length and the newest entry would miss.
- **How viewers vote** has a tab per platform of the profile's on top, each with that platform's ways to vote and what its sending adds (the user's call), and no tab row for one platform (`PlatformTabs`, shared with `PermissionsSection` and the wheel). TikTok's tab holds the chosen gifts and each option's gifts, so the options list stays text only.

## MCP

- The `polls` tool checks `state()` first and fails an action that would do nothing (a redraw during the draw, a spin with no wheel): the handlers take those quietly, since the page offers them only when they apply. `cancel` of an ended poll is the page's Hide and passes.
- The `polls` section saves through `SET_POLLS_SETTINGS`. It refuses gift ids in neither TikTok's list nor the custom gifts (saved ones pass) and a gift twice in one list (on two options it's Start's to refuse), the wheel's `tiktok` gifts included, and since that check awaits, it takes its own `guardProfile` first. It doesn't `pushProfile`: the page follows the POLLS push.
