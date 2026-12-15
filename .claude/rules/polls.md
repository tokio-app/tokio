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

**Tools → Polls and giveaways** (`pages/Polls`) runs polls, giveaways and a wheel; predictions and points come in later PRs. `PollsService` (`src/main/services/polls`, with `giveaway.ts`, `wheel.ts` and `winners.ts`) holds the active profile's settings (`Profile.polls`) and what runs, in memory only; past giveaways' winners are kept in `winners/<profile file>`. Its overlay is served at `/polls/` (`POLLS_PATH`, `NOTE: DO NOT CHANGE`), one browser source.

## The user's calls

- Gifts count only as poll votes and wheel spins. Joining a giveaway for a prize stays free, by chat: a paid chance at a prize is a lottery, which TikTok's LIVE rules ban.
- Its own page at its own URL, which Overlay Studio embeds like the countdown; no Studio element kinds.
- Points are kept per profile across LIVEs, with a reset for everyone, and come with predictions, `!gamble`, `!slots` and `!duel`.
- Tokio can't write in chat on any platform, so every answer to a command shows on the overlay.
- Giveaways have who can join (roles), an entry time, 1–10 winners with Redraw and a winners list per profile; each picks its draw: names rolling, a wheel of the entrants, or eliminations, entrants knocked out until the winners are left (the user asked for "animation of people getting out of it"). The wheel spins from the Spin button, a command (`!spin`), what viewers send and a Twitch reward, and each segment has a chance, 1 by default.

## Polls

- Each platform has its own way to vote, its `mode` (the user's call): `chat`, a message that's only an option's number (full-width digits too: votes, payments' messages, the giveaway's keyword and the wheel's command are read after NFKC, as Japanese and Chinese keyboards type "２" and "！join"), one per viewer and their last counting (keyed by `userId`, else platform and handle); `both`, that plus what its viewers send adding votes for the option they typed; and TikTok's alone, `gifts` (**Sending only**): each option's gifts add their votes to it, and typing counts nothing on TikTok. Votes count only while it's open.
- What's sent counts at its platform's `rate` (the user's call, "100 Bits will be 1 vote"): every `every` coins, Bits, Kicks or Super Chat dollars are worth `votes`, so a payment adds sent / every × votes. Counts keep their fractions, each sent rounded to 6 decimals (`_pollRun`) so float noise (0.1 × 3 is 0.30000000000000004) can't turn a tie into a win, and only the view rounds the total. A payment worth no votes is dropped, and a Super Chat without `usd` adds nothing.
- A cheer, Super Chat or Kicks votes for the first whole number in its message that names an option, else the viewer's last typed option. TikTok on `both` adds by `tiktok.counts` (the user's call): `coins`, any gift's coins at its rate; `chosen`, only the gifts in `tiktok.chosen`, each adding its own `votes`; either for the last typed option. On `gifts`, an option's `gifts` add to it, whatever was typed. Other gifts count nothing, and every gift starts at 1 vote (the user's call). The page's `GiftMultiSelect` can't list a gift twice and MCP refuses it; the service takes the first. A typed number moves only later payments, and payers are keyed as voters, so a Twitch cheer doesn't follow a number typed on TikTok.
- Every gift goes through `GiftStreaks`, even while no poll is open, so a streak begun before Start counts only what follows; a gift without a currency (YouTube's) adds nothing. The streaks key by handle and the voters by `userId`: keep the two apart.
- Start runs the saved setup, trimmed, blank options left out. It refuses fewer than two options, or, on a profile with TikTok, TikTok on `both` with `chosen` and none chosen, or on `gifts` an option without gifts or a gift on two options (`AppFailure`, a warning); otherwise gifts don't matter. `startPoll` takes the platforms, which the handler reads, and the page's Start is never disabled. Starting replaces what runs.
- End keeps the result the setup's `result_seconds` (20 by default), or until it's hidden with 0. Cancel, which the page calls Hide once it ended, clears it at once. A profile switch (`load`) and a restart drop it, and Home's Pause doesn't stop it.
- `SET_POLLS_SETTINGS` calls `setSettings` before the write, as the timer's handler does: the page sends Start (or Open, or Show) right after its save without waiting, and MCP's flush ends while the page's save still writes, so a later read must see it. A switch waits for that write, then its `load` wins. A failed write puts back the settings from before, unless a newer save or a load replaced them meanwhile (by identity). A running poll keeps the setup it started with.
- Startup loads the settings only when the profile reads, so `ready(store)` loads them later: GET_POLLS, the control handlers and MCP's `polls` read call it, and until it's true SET_POLLS_SETTINGS refuses (`saveFailure()`) and MCP's read fails, since the page and MCP would show the defaults and a save would write them over the profile's setup. `getProfileData` tries a failed file again at most every `LOAD_RETRY_MS`.
- On the connector, ServerService's included, CHAT and GIFT have 9 listeners, CHEER and KICKS 7, SUPER_CHAT 8, REDEEM 5, and Node warns past 10 (an init test checks all six). Every activity shares `registerPolls`' one listener per event.

## Giveaways

- Open copies the setup, prize and keyword trimmed, and refuses a blank keyword. An entry is the keyword alone, in any case, once per viewer (keyed as voters), only with one of `roles` when set, only while open.
- Draw works while entries are open (the page offers it): it closes them first. Draws use `node:crypto`'s `randomInt`, never `Math.random`. A redraw picks only entrants who never won this giveaway, the replaced winners included.
- A draw's `shown` is the places it drew's winners plus others from its `pool` (every entrant for a draw, the ones who never won it for a redraw), so a redraw shows no current or replaced winner. `picks` finds the winners in it by identity, since nicknames repeat, and `out` is every other index in knockout order. They and `winners` are set before the phase turns "drawing", since the board settles on them.
- One timer runs at a time: the entries' time, then the draw (`draw_seconds`), then `result_seconds`, which a redraw restarts once its own draw ends. With `auto_draw`, entries that close on time draw at once, or only close with nobody in; a timer can't notify, so a failed winners save there only logs.
- `skip_winners` takes the past winners when it opens, by platform and lowercased handle (empty handles left out). `joins` go out only while open.
- GIVEAWAY_CONTROL's `winner` is a 0-based place; MCP's `place` counts from 1.
- The winners list (`WinnersList`) keeps the newest 500 per profile. A winner is added when the draw starts, so a cancel during the draw keeps it, and a redraw replaces the replaced winner's entry. It saves on every change, the file taken before the await; a failed save throws `saveFailure()` and the draw stands, and is tried again before a profile switch (`saveWinners`), which refuses like the fans' when it fails. With nothing to save, or no file loaded, that gives how the last save went, so a winners file that didn't load never blocks a switch. A file that doesn't load saves nothing until another load (`WINNERS_LOAD_FAILED`). `deleteProfile` deletes it, and `loadWinners` pushes only when the list changes: a push on every load at startup broke an init test.

## The wheel

- Spins count only while it's shown, and Hide drops the waiting ones; up to 50 wait. A viewer's command cooldown starts only when their spin got in, so a dropped one can be tried again. A result is recorded when its spin stops, after the run's `spinMs`, so the page never shows it early. The times come from the setup copied at Show.
- With `remove`, the segment it landed on leaves when its result's time ends, never the last one; results keep the text they recorded, and Show restores the setup's list. With `only_spinning` the run is `away` between spins and `pollsView` leaves its card out; `BoardPreview` passes `away: false`, so the tab still shows it. Results clear on Show and on a profile switch, and stay after Hide.
- Payments keep a carry per platform and viewer and spin `floor(carry + 1e-9)` times, since sums like 0.1 × 3 land just under a whole number. Command cooldowns are on `performance.now()`'s clock, and chances are scaled to millionths for `randomInt`, so one set outside the page's 0.01 (MCP, a hand-edited file) still wins as often as its wedge shows.
- A redeem spins it when its title matches the setup's reward, trimmed and in any case.

## The page

- A rate's sentence ("Every [100] Bits are worth [1] vote") is `rich()` around two `NumberInput`s, its plural form following the saved numbers. Every form of a `polls.setup.rate.*` text keeps `{every}` before `{votes}`: `rich()` keys its pieces by position, so a swapped translation would remount the field being typed in.
- The tabs are Poll, Giveaway, Wheel and Look; each but Look gets the Rose dot while it runs (a giveaway until drawn, the wheel while shown). Each tab's preview shows its own card (`BoardPreview`'s `card`), live else a sample; Look's has tabs of its own to pick one (page state), so the page holds two tab panels there.
- `sections/shared.tsx` holds what the tabs share: `GiftRows`, `SecondsField` (seconds, or "Until …" saved as 0), `WholeSeconds`, `InstructionsField` (every card's `help` and `show_help`), `RolesField` and `useListFocus`. Who can join and Who can spin offer the roles the profile's platforms' chat says (`rowRoles` and `roleName` on a CHAT row), plus one saved before so it can be cleared; none checked is any viewer.
- Every POLLS push carries the past winners (up to 500), up to 4 times a second while votes come in, so the Giveaway tab's `WinnersSection` is memoized on each entry's `at`: a redraw replaces an entry in place with a new `at`, which the length and the newest entry would miss.
- The wheel's rate sentence follows the poll's: every form of `polls.wheel.rate.*` keeps `{every}` before `{spins}`.
- **How viewers vote** has a tab per platform of the profile's on top, each with that platform's ways to vote and what its sending adds (the user's call), and no tab row for one platform: `PlatformTabs` (`components`), which `PermissionsSection` and the wheel's sending use too. TikTok's tab holds the chosen gifts and each option's gifts, so the options list stays text only.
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

- The look's titles, time left and totals reach every card: `giveawayCardView` and `wheelCardView` take it too. A wheel's waiting count isn't a total and always shows.
- An elimination's timeline (`out` and `left`, ms into the draw) is made in the view, so main writes its counts and every page agrees; the board plays it from `now - elapsed`. A knocked-out tile stays in its place as a ghost, so viewers find their struck name; one out before the page got the draw gets `.polls-still` and doesn't animate. Tiles are made anew per `drawId`. The knocked-out class is `.polls-gone`, as `polls-out` names a keyframe.
- The joins row only ever inserts new nodes ahead of the old ones: moving a node with `insertBefore` restarts its CSS animation. The roll's steps and the giveaway wheel's turns scale with `drawMs`, so a longer draw keeps the pace it had at 5 s.
- A giveaway's draw and a wheel's spin play once per id (`drawId`, `spin.id`). A page that opens mid-draw starts at `now - elapsed` (the wheel with a negative `transition-delay`), and a draw already "drawn" for a new id shows still; only a place that settles while watched gets the sweep.
- A spin lands at `landingAngle`: inside the target wedge, at a spot hashed from the spin id, so every page agrees where it stops. It turns from where it rests (mod 360). The turn is a CSS transition (`.polls-turning`), the roll a 50 ms interval that runs only while a place rolls, and leaving or `destroy` clears their timers. Without motion (`matchMedia`'s reduced) the draw settles and the wheel lands at once.
- A wheel label on the left half gets `.polls-flip`, so none reads upside down at rest. A disc of one segment rests at any angle, so its name goes in `.polls-whole`, outside the disc. A segment's ink is picked in the view by luminance (`inkOn`), since 103 has no `contrast-color()`. The wheel's help names only the profile's platforms: gifts need TikTok, the reward Twitch.

## MCP

- The `polls` tool's `activity` is poll, giveaway or wheel, and refuses another activity's action; its state adds the giveaway, the wheel and the last results. Predictions join it later.
- It checks `state()` first and fails an action that would do nothing (an end or a close with nothing running, a draw once drawn, a redraw during the draw or past the winners, a spin or a hide with no wheel): the handlers take those quietly, since the page offers them only when they apply. `cancel` of an ended poll is the page's Hide and passes.
- The past winners are the `giveaway_winners` kind's `list`. `clear_history` with `of: "winners"` invokes `CLEAR_WINNERS`: clearing can't be undone, so it goes under that destructive tool, not the polls tool (which isn't marked so, and a client may always allow it), and not a tool of its own (the count).
- The `polls` section saves through `SET_POLLS_SETTINGS`. It refuses gift ids in neither TikTok's list nor the custom gifts (saved ones pass) and a gift twice in one list (on two options it's Start's to refuse), the wheel's `tiktok` gifts included, and since that check awaits, it takes its own `guardProfile` first. It doesn't `pushProfile`: the page follows the POLLS push.
