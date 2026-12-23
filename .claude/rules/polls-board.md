---
paths:
  - "src/common/polls/**"
  - "src/main/services/server/polls.html"
  - "src/renderer/src/pages/Polls/BoardPreview.tsx"
---

# The polls board

Builds on `.claude/rules/polls.md` (what runs). `createPollsBoard` (`src/common/polls/board.ts`, type imports only) draws the cards on stream (`polls.html`), in the page's previews and in Overlay Studio's editor, so they can't drift. Main writes every text (`pollsView`, `src/common/polls/view.ts`, which the previews run too); the board only draws.

## What the cards say

- The instructions are the streamer's own (`help`), the automatic ones while it's empty, or none with `show_help` off (the user's call); who won shows once it ends either way. A poll's automatic ones name platforms only when TikTok is on `gifts` and others type (`voteGiftsOrType`, `voteGiftsOrBoth`), since TikTok's viewers can't type then. The wheel's offer only what the profile's platforms can send: gifts need TikTok, the reward Twitch.
- With `option_colors`, an option without its own `color` takes its place's (`pollOptionColor`), resolved at Start before blank options leave, so skipping a blank one doesn't recolor the rest. With `sort`, the view lists the rows by votes, a tie in the options' order; each row keeps its option's number, so typing still picks the same option (the user's call).
- Gifts take turns, one at a time, every `TURN_MS` (the user's call: a list of every gift filled the card): the chosen gifts after the instructions, and each option's gifts after its label, or in its chip in place of its number while nobody types (`giftChips`). Every turn on the board moves in step. Each `.polls-turn` stacks all its pictures and fades one in, so a turn never reloads a picture.
- What the look hides is left out in the view (`pollCardView`), and its titles, time left and totals reach every card. A wheel's waiting count isn't a total and always shows.

## Drawing

- The root's size is `--polls-base × --polls-size`. The host sets `--polls-base` as the size at 100%, 4.6% of its width (the page, `BoardPreview` and Studio's editor: change them together); the board sets `--polls-size` from the look. The page's preview is a vertical stream's width over a wash, since a Panel card vanishes on a Panel; its rule needs two classes, as the board's own `.polls-board` loads later.
- Pages count `remaining` down on their own clock: OBS may run on another PC. Main pushes only on changes.
- The board follows the served pages' Chromium 103 rules (`.claude/rules/served-pages.md`), in the app's previews too. There's no `@starting-style`, so the enter fade is a keyframe animation and the exit a timer (`animationend` never fires with reduced motion). A span needs `display: block` before `height` or `transform` apply. An author `display` beats `[hidden]`, so `overlay.css` declares it again.
- The view makes the colors 103 can't: the muted one is the text color's hex with an alpha (no `color-mix()`), and a segment's ink is picked by luminance (`inkOn`, no `contrast-color()`).
- Rows are kept by `key`, their option's place, so a leader moving up keeps its node: the board moves it with `insertBefore` and slides it from its old `offsetTop` (FLIP), as 103 has neither `moveBefore` nor view transitions.
- The joins row only ever inserts new nodes ahead of the old ones: moving a node with `insertBefore` restarts its CSS animation.

## Draws and spins

- A giveaway's draw and a wheel's spin play once per id (`drawId`, `spin.id`). A page that opens mid-draw starts at `now - elapsed` (the wheel with a negative `transition-delay`), and a draw already "drawn" for a new id shows still; only a place that settles while watched gets the sweep. Without motion (`matchMedia`'s reduced) the draw settles and the wheel lands at once.
- The roll's steps and the giveaway wheel's turns scale with `drawMs`, so a longer draw keeps the pace it had at 5 s.
- An elimination's timeline (`out` and `left`, ms into the draw) is made in the view, so main writes its counts and every page agrees. A knocked-out tile stays in its place as a ghost, so viewers find their struck name; one out before the page got the draw gets `.polls-still` and doesn't animate. The knocked-out class is `.polls-gone`, as `polls-out` names a keyframe.
- A spin lands at `landingAngle`: inside the target wedge, at a spot hashed from the spin id, so every page agrees where it stops. It turns from where it rests (mod 360).
- A wheel label on the left half gets `.polls-flip`, so none reads upside down at rest. A disc of one segment rests at any angle, so its name goes in `.polls-whole`, outside the disc.
