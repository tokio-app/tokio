---
paths:
  - "src/main/logger/**"
  - "src/main/helper/feedback.ts"
  - "src/main/helper/network.ts"
  - "src/main/services/path/**"
  - "src/renderer/src/pages/Settings/sections/LogsSection.tsx"
---

# Logs

- Each area writes its own file in `logs/` (`Files.logs`). Lines read as VS Code's and electron-log's do (`2026-11-11 12:56:39.655 [error] <Music> …`). The levels are error, warn, info and debug (the user's call).
- Log only what's needed (the user's call): failures, and the few changes that frame them, like a LIVE connecting, an update installing, or a store or LIVE recovered. Overlays connecting, update checks, Minecraft's statuses and the server starting and stopping are debug.
- A warning without a `cause` is what the user did, which the page shows, or what a service already logged, so `report()` doesn't log it. An `AppFailure` at error level logs one line, since `formatError` carries the cause chain; anything else thrown keeps its stack.
- `startApp` writes a run header to every file (`Logger.run`). It says installed or dev, since `yarn dev` and the installed app share the folder, and the time zone, since the times are local.
- A log over `MAX_LOG_SIZE` moves to `<name>.old.log` before its next line, inside the file's write chain. The header is each run's first write, which is what moves a big log left from the last run at startup.
- **Settings → Logs → Detailed logs** (`settings.logs.debug`, off by default) turns the `debug` lines on, at startup and on `SET_LOGS`. Turning it on asks first (the user's call). It adds the connector library's debug lines and one per LIVE event (`ConnectorProvider.emit`): the sender's tag and a gift's name and count, never a chat's text, and nothing for Room Users. TikTok's message types (`.claude/rules/connector.md`) are read only when it was on at connect, so turning it on mid-LIVE logs them from the next connect.
- `logPageErrors` logs the error-level console messages of Tokio's own pages, the main window and the music window's title bar, from the top frame only: overlay previews are iframes, and the players are YouTube's and Spotify's sites. Each line repeats at most every `PAGE_ERROR_REPEAT_MS`. React 19 reports caught errors with `console.error` in production too, so the router's error page lands there.
- **No line says who the streamer or a viewer is** (the user's call: logs go in public issues instead of private storage). No channel, handle, account, room or video id, home folder or time zone city, nor a profile's name or file, a camera's name or what a viewer typed.
  - A line leaves a name out itself: the platform instead of the channel, `viewerTag` instead of a viewer (one tag per viewer until Tokio restarts), a mod's `detail` without who sent the step, and Minecraft's reply only up to where it quotes the command (`unquoted`).
  - `redact` (`src/main/logger/redact.ts`) runs on every line, for the names inside errors and libraries' messages. A new kind of personal data needs its rule there, with a test. `hideName` takes a name known only while running, and `hidePath` a file the user picked for a profile.
  - `redactOld` cleans older versions' lines, in the export only. A line that loses a name goes there too, as it was written before.
  - The export's `report.txt` is what the website's report page (`../tokio-web`, `/report/`) posts in the issue, and the report window gives it the same text (`Logger.report`). Older versions' exports hold names and don't have it, so the page refuses them: keep the name. Up to half of it are the newest errors, warnings and infos, or Detailed logs' line per LIVE event would push out the error.
- **Export** (`EXPORT_LOGS`) zips every log and backup (`Logger.zip`, after the writes still running) into a file the user picks. It and the report window (`.claude/rules/report.md`) are the app's only ways to the logs (the user's call: no open-folder button). So failure notices send the user to the report window (`reportPlace()` in `src/main/helper/feedback.ts` fills `{report}` with its button's name), never to a "logs folder". The startup failure (`app.startFailed`) shows without Settings, so it names the `.tokio` folder instead.
