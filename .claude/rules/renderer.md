---
paths:
  - "src/renderer/**"
  - "src/ui/**"
---

# Renderer

Profile sections save through `useEditableSettings`, single fields through `useAutosave`, and sound plays through `AudioQueue`: see `.claude/rules/renderer-state.md`.

## Pages and components

- Each page is a folder `src/renderer/src/pages/<Page>/` with `index.tsx`, `<page>.module.css`, an optional `helper.ts` and `sections/*Section.tsx`, built from `components/Page` (`Page`, `Section`, `Field`, `FormGrid`, `EmptyState`). The `new-page` skill has the steps.
- Home is the one page without `Page`: its grid cancels Layout's `.content` padding, so change both together (`.claude/rules/live-session.md`).
- A page opened from another page (Official overlays, the tools) gets a path under its parent's (`/overlays/official`, `/tools/fans`), which keeps the parent's sidebar item active, and a `BackButton` before its first heading (`Section`'s `icon`).
- Tools lists its tools one row each, with no icons, chevrons or cards (the user's call). A new tool gets a page under `/tools/` and a row there.
- Leave room for Spanish and Portuguese, which run about 25% longer.
- A secret the window shows (a key, the remote's link and QR, Twitch's sign-in code) stays hidden until **Show**: streamers show their screen.
- Components are folders re-exported from `components/index.tsx`. Use the primitives in `components/Elements` before creating new ones; they take colors from the tokens, not props.
- `Modal` is the only modal shell. A search in a header is a `SearchToggle`, a media library to pick from a `LibraryPicker`, a value to copy a `CopyField` (its `title` says what it copies) or a row's `CopyButton`.
- A list of thousands of people (fans, a LIVE's gifters) is a `VirtualList`, which draws only the rows in view.
- A search or a filter scrolls its list to the top, since a list keeps its scroll when its rows change. A `VirtualList` takes them as its `key`.
- An overlay's font is a `FontSelect`: its rows use `content-visibility`, so opening it doesn't load every font.
- Fonts, cameras and the microphone need `framePermitted` (`src/main/helper/network.ts`): Tokio's own pages and overlays get every permission, a page an overlay frames none. Overlay Studio's web pages have a session of their own, which grants nothing (`hostWebPages`).
- Deleting or removing something asks with its modal in `components/DeleteModals`, which sends the request itself. Not `DeleteAlertModal` and `DeleteActionModal`: their `onDelete` takes the row out, and the page's autosave deletes it.
- A viewer's picture is an `Avatar`: their initial when there's none or the link fails, as TikTok's do after a couple of days.
- Loaders use `Spinner`, announced as a `status` named "Loading". A button showing it is named by it, so one named only by its `title` also needs an `aria-label`, as `PlayButton` has.

## Media elements

- Every video player loads its own URL: `useVideoURL(file)` (`components/MediaPicker`) adds a `?player=` query from `useId`, which `mediaFile` ignores, and Overlay Studio's stage keys it by element id. Chromium fails every player that loads one `tokio-media:` URL at once (error 4), and the URL stays failed.
- `SoundLength` and `MediaThumbnail` mount their player only while in view (`useNearView`), so a long list doesn't load every file at once. A sound's `<audio>` leaves once its length is read. A video's comes and goes with its tile, each mount with its own `useVideoURL`, since its last URL was just released. Tests call `intersect()` (`@test/dom`) before looking for them.
- Every `<audio>` and `<video>` takes `releaseOnUnmount` (`src/renderer/src/helper/media.ts`) as its ref, or calls it from its own: Chromium keeps a detached player that has a source alive, with the page section it was in. It waits a microtask and leaves an element still in the document, since StrictMode attaches refs again at once in development.

## CSP

- The CSP is `config.CSP` (`src/main/config/csp.ts`, which has no imports so `electron.vite.config.ts` can read it).
- In dev, pages get it as a header from `initSession`, on the app's own main-frame documents only, so overlays run as on stream. Built pages load from `file://`, which headers don't reach, so the `tokio:csp` build plugin adds the production policy as a meta tag.
- That policy loads scripts only from `'self'` and has no `connect-src`: pages can't fetch, and audio reaches `AudioQueue` as bytes over IPC. Media loads from `tokio-media:`, which main serves (see `.claude/rules/alerts.md`). Anything new the renderer loads must fit it.
- Both builds set `assetsInlineLimit: 0`, because the CSP blocks fonts inlined as `data:` URLs.

## Styling

- Style with CSS Modules and the tokens in `src/ui/styles/tokens.css`, not raw values.
- To reuse another module's class, import that module in the TSX and add its class, as `GiftSelect` does with `select_display`. Not `composes: … from` another file: Vite bundles that file again for every `composes`, and the later copy overrides page styles before it, such as a field's fixed width. Text only for screen readers takes Elements' `sr_only`.

## The look

The look follows the `frontend-design` skill. The palette's values and the logos are the user's: change neither without asking.

- One Ink surface (`--background-primary`). Panels (`--background-tertiary`) only for grouped content such as lists and cards. Controls on Field (`--background-secondary`), with `--border` for hairlines and Iron (`--background-secondary-hover`) for hover.
- Rose (`--accent-primary`) means LIVE or "do this": the tally, primary actions, selection and focus, never decoration.
- Text on rose is Paper (`--font-primary`), and checkboxes and radios keep the browser's light look (the user's call: they rejected dark text and gray dark-mode boxes).
- Rose behind text or an icon, like an accent button's, is the darker `--accent-strong`, which Paper reads on at 4.5:1, and `--accent-strong-hover` on hover, darker again (the user's call). `--accent-primary` stays for the LIVE dot, links, focus rings, toggles and lines.
- Radii: `--radius-md` for controls, `--radius-lg` for panels, `--radius-xl` for dialogs.
- No shadows on cards, pills, or uppercase labels.
- An endless animation keeps the whole window drawing at the screen's rate: Home's three small bars took half a core at 120 Hz. Its element takes `useSlowMotion`'s ref, which moves it a few times a second. A loader's spinner, gone in a moment, doesn't need it.
- Type is Archivo, at 400 for text, 500 for labels and controls, 600 for titles. Live numbers use the readout: `font-stretch: var(--stretch-readout)`, 700, `tabular-nums`.
- A page of settings uses `<Page width="wide" layout="aside">`, with each section's header beside its content. An editor whose canvas is the page uses `width="full"`.
- Section descriptions are a few words, not explanations, and a section's actions go on the title's row as icon buttons with a `title` (the user's call).
- `TitleBar`'s `live` prop draws the tally on every page: a rose line at the top's center, fading out to both sides. Its "LIVE" label is only for screen readers (the user's call).
- The sidebar shows icons only, each page's name shown on hover and focus. Opacity hides the name, not `visibility`, so it still names the link. Escape hides it until the pointer or focus moves to another link (WCAG 1.4.13).

## Keyboard

- Don't remove focus outlines: anything without its own focus style gets `base.css`'s rose `:focus-visible` ring.
- `Modal` takes the focus while open and gives it back (to the dialog under it, or the page's `main`, when its opener left), and keeps Tab inside it, `video[controls]` and `audio[controls]` included. A media element's controls live in its shadow DOM, so Tab from a video skips them (a known limit).
- While a `Modal` is open, everything behind the top one is `inert`, lower dialogs too. What carries `data-over-dialogs` stays live: the title bar's window controls, so the window never looks stuck, and the toasts. So do popovers portaled to `<body>`, which mount after the dialog. Not native `<dialog>`: its top layer would cover those portaled popovers.
- Escape closes the innermost `Modal`; popovers inside it (`Select`, `Color`) handle Escape first and stop it.
- A focused control that moves in the DOM, or leaves it, drops the focus on `<body>` in Chromium. A `Modal` still takes Escape and Tab from there, and takes the focus back after a click on its backdrop. Put it back on a control that moves, after a `flushSync`, as `TableField`, the games overlay editor's rows and Overlay Studio's Elements list do. jsdom keeps the focus on a moved element, so only the real app shows it.
- `Color`'s picker is portaled: its text field takes the focus when it opens, and Tab out of it goes back to its swatch.
- Overlay previews (`Iframe`) are out of the Tab order.
- `Select`'s `OPTION_HEIGHT` is the item's `--control-height` plus the row's 2px padding on each side, so change them together.
- Number fields use `NumberInput`. It compares values with `Object.is`, so NaN (an overlay number setting saved as text) shows an empty field.
- A field a LIVE reads as it's typed (a goal, a minimum, a keyword, a chat command, a counter's name) reports once it's left or on Enter: `NumberInput`'s `settle`, `SettledInput`, or `ListTextarea`, which always does (Enter only starts a line there). A goal of 1000 was reached at its 1, and an emptied keyword matches every chat.
- Something hidden only by CSS also needs `tabIndex={-1}` and `aria-hidden`.
- A row deleted from a list takes its focused trash button with it: `useFocusAfterDelete` (`components/DeleteModals`) moves the focus to the row now in its place, else the last row, else a fallback such as the add button. Its layout effect must run between `Modal`'s two cleanups: after the layout one that lifts `inert`, which would refuse the focus, and before the passive one, which would move a lost focus to `<main>`. Rows kept by place and deleted without asking use `useListFocus`, beside it.
- A menu under a toggle button (`ProfileDropdown`, `NotificationBell`) uses `useMenu`, which closes it on a click outside and on Escape, giving the focus back to its toggle.
