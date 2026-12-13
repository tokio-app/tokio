---
paths:
  - "src/main/services/server/**"
  - "src/common/games/overlay.css"
  - "src/common/studio/**"
  - "src/common/polls/**"
---

# Served pages

The pages the overlay server serves itself (`src/main/services/server/*.html`): the alerts', the timer's, the polls', the games', Overlay Studio's and the phone remote's. Each area's rule has its page's own behavior.

- They run in OBS 30's Chromium 103: no `:has()`, CSS nesting, subgrid, container queries or `color-mix()`, and no JS newer than Chrome 103 (`toSorted`, `Object.groupBy`).
- Main imports them with `?raw` and serves them from memory. A package file imported with `?inline`, like the Archivo font, needs its package in main's `externalizeDeps.exclude` (`electron.vite.config.ts`; `packaging.test.ts` skips query imports). A `?script` import (`inlineScript`, Overlay Studio's `stage.ts`) compiles one file alone to a classic script's text, so that file may import only types. Vitest's main project runs the same plugin, and `src/main/env.d.ts` types the import.
- A stylesheet a window's preview shares (`src/common/games/overlay.css`, `src/common/studio/overlay.css`, `src/common/polls/overlay.css`) loads there globally, so every class takes its prefix (`games-`, `studio-`, `polls-`).
- Text goes in with `textContent`, a font as one `style.fontFamily = JSON.stringify(name)`, and colors as CSS variables the schema keeps hex, so a name or a setting can't add markup or styles. A studio text's underlay copies its words with `content: attr(data-text)`, which renders plain text too: still never markup.
- They reconnect after 2 s and ignore the live events every client gets. The phone remote has no socket: it asks the API over HTTP, and gets its text in the user's language injected when it's served (`remoteLabels`), since it runs on a phone, not in OBS.
- A path Tokio serves itself has its first segment in `RESERVED_IDS` (`src/common/schemas/catalog.ts`), so an official overlay's id can't take it (`.claude/rules/overlays.md`).
