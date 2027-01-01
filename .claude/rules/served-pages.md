---
paths:
  - "src/main/services/server/**"
  - "src/common/games/board.ts"
  - "src/common/games/overlay.css"
  - "src/common/studio/**"
  - "src/common/polls/**"
---

# Served pages

The pages the overlay server serves itself (`src/main/services/server/*.html`): the alerts', the timer's, the polls', the games', Overlay Studio's and the phone remote's. Each area's rule has its page's own behavior.

- They run in OBS 30's Chromium 103: no `:has()`, CSS nesting, subgrid, container queries or `color-mix()`, and no JS newer than Chrome 103 (`toSorted`, `Object.groupBy`).
- Main imports them with `?raw` and serves them from memory. A package file imported with `?inline`, like the Archivo font, needs its package in main's `externalizeDeps.exclude` (`electron.vite.config.ts`; `packaging.test.ts` skips query imports). A `?script` import (`inlineScript`, for `stage.ts`, the games' and the polls' `board.ts` and the overlay previews' `previewHold.ts` and `previewSound.ts`) compiles one file alone to a classic script's text, so that file may import only types. Vitest's main project runs the same plugin, and `src/main/env.d.ts` types the import.
- A stylesheet a window's preview shares (`src/common/games/overlay.css`, `src/common/studio/overlay.css`, `src/common/polls/overlay.css`) loads there globally, so every class takes its prefix (`games-`, `studio-`, `polls-`).
- Text goes in with `textContent`, a font as one `style.fontFamily = JSON.stringify(name)`, and colors as CSS variables the schema keeps hex, so a name or a setting can't add markup or styles. A studio text's underlay (`content: attr(data-text)`) renders plain text too.
- `page.js` is inlined before each one's own script, but for the phone remote's:
  - It runs their timers in a worker too, the first to end ringing. Chromium holds a hidden page's to one a second, then one a minute, so pop-ups stayed and videos ran past their cut. TikTok LIVE Studio doesn't hide its page: 6.5 minutes behind a full-screen game it stayed visible with its timers on time, and it stayed visible minimized (its Chromium 142, measured while not LIVE). A timer's id is an object there, not a number.
  - `TokioPage.connect` opens the socket, again 2 s after it closes, and sends the page's version, a hash of all of it. A page open since before an update gets `tokio:reload`, which each path takes at most once a minute: embedded pages share `sessionStorage`.
- No overlay follows the setting for less motion (`prefers-reduced-motion`), nor does Studio's canvas; the phone remote does. A browser source reports the streamer's, and with Windows' **Animation effects** off every pop-up only faded in on stream.
- Archivo goes in at `/* __FONTS__ */`, its Latin Extended file too, for viewers' names in Polish, Turkish or Czech.
- Their sockets get only what's sent to their id (`sendToClient`) and `tokio:reload`: `ServerService` keeps the live events and `sendToAll` from any socket with `page=`, so a page that needs one of those needs it sent to its id. The phone remote has no socket: it asks the API over HTTP, and gets its text in the user's language injected when it's served (`remoteLabels`), since it runs on a phone, not in OBS.
- A path Tokio serves itself has its first segment in `RESERVED_IDS` (`src/common/schemas/catalog.ts`), so an official overlay's id can't take it (`.claude/rules/overlays.md`).
