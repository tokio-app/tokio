---
paths:
  - "src/main/index.ts"
  - "src/main/handler/**"
  - "src/main/services/tray/**"
  - "src/main/helper/quit.ts"
  - "src/main/helper/network.ts"
  - "src/main/helper/window.ts"
  - "src/renderer/src/hooks/useWindowRest.ts"
  - "src/renderer/src/pages/Settings/sections/TraySection.tsx"
---

# App lifecycle

## One instance

- Only one Tokio runs per userData folder: `requestSingleInstanceLock` in `src/main/index.ts`, after `TOKIO_HOME` sets it.
- A second launch quits and brings the running one to the front, out of the tray too.
- `yarn dev` and the installed app share that folder on Windows and macOS.

## Tray and closing

- While **Settings → Tray** is on (the default, `settings.tray`), closing the main window only hides it: `AppHandler` (`src/main/handler/app.ts`) hides it on `close` until a quit.
- `TrayService` shows the icon once `LOAD_APP` has run.
- Turning the tray off (`SET_TRAY`, MCP included) while the window is hidden in it shows the window, which would have no way back.
- On Linux, the first time each run that closing hides it, a system notification says Tokio is still running, and clicking it shows the window: desktops without a tray host (vanilla GNOME) show no icon.

## Quitting

- Every quit (the tray's menu, Cmd+Q, an update, Playwright's `close()`) goes through `app.quit()`, whose `before-quit` lets the window close.
- The first `will-quit` with work pending (IPC handlers and file writes, `track` in `src/main/helper/quit.ts`) is held up to 3 s, and the app quits again once it settles. Not `before-quit`: on Cmd+Q it comes before the windows send their last saves on `pagehide`.
- An update settles before it installs (`.claude/rules/updates.md`).

## Windows

- The main window plays every sound, so it has `backgroundThrottling: false` like the music windows: Chromium never treats it as a background page. The music windows keep it so music plays without affecting the user (the user's call), though Electron then draws the whole window and a minimized player keeps its drawing memory.
- So main tells the page when nobody sees it, in the tray or minimized (`windowShown`, `src/main/helper/window.ts`; `WINDOW_SHOWN`), and the page rests (`useWindowRest`): its CSS animations pause at once, and overlay previews (`Iframe`) unload after 30 s.
  - Never hide the page itself: `display: none` drops the focus, commits half-typed fields and gives pages that measure themselves a size of 0.
  - Main holds only Home's four live pushes meanwhile (`.claude/rules/live-session.md`). Sounds, clears, cameras and notices always go.
  - A window that hasn't been shown yet counts as shown: it loads behind the splash and must draw.
- The main window also captures the cameras Overlay Studio's pages show (`.claude/rules/studio-camera.md`), so that keeps going while it's in the tray.
- A page whose renderer process dies for any reason but a clean exit is reloaded (`reloadWhenGone`, `src/main/helper/network.ts`): the main window's, and the views of the music and report windows.
- Main pushes each window's state when it changes (`RESIZE_WINDOW`, `RESIZE_MUSIC_WINDOW`), and each `TitleBar` asks for it when it mounts (`GET_WINDOW_STATE`, `GET_MUSIC_WINDOW_STATE`), so a page reloaded while its window is maximized shows Restore.
- The app keeps Electron's default menu, with its zoom off, and in a packaged app its reload and DevTools too (`lockMenu`, `src/main/helper/menu.ts`). Their keys still reach every page: Overlay Studio zooms and shows its rulers with them.
  - Don't block shortcuts in `before-input-event` instead: electron-toolkit's `watchWindowShortcuts` did, by where the key sits on a US keyboard, so Ctrl+- never reached the editor on a US layout, and zoomed the window on a Spanish one.
